package main

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

type assistantNoteTools struct {
	port   int
	grants sync.Map
}

type noteCoverage struct {
	next           int
	complete, tags bool
}

type assistantNoteGrant struct {
	attachments                   map[string]assistantReference
	gate                          sync.RWMutex
	closed, readOnly, previewOnly bool
	turn                          context.Context
	operations                    sync.Map
	coverage                      sync.Map
	owner, version, conversation  int64
	draftEntryIDs                 []int64
	traceID                       string
	turnID                        string
	reads                         sync.Map
	writeReceipts                 sync.Map
	receiptDetails                sync.Map
	mapReads                      sync.Map
	calendarNoteIDs               sync.Map // Ordered IDs per date range for this conversation turn.
}

// Couple the write to the running turn. A concurrent stop either wins and
// rolls back the mutation, or observes its committed receipt on reload.
func (g *assistantNoteGrant) recordWrite(ctx context.Context, tx *sql.Tx, kind string, id int64) error {
	if g == nil || g.turnID == "" {
		return nil
	}
	detail := fmt.Sprintf("%s #%d（%s）", kind, id, time.Now().In(statsLocation).Format("2006-01-02 15:04:05"))
	res, err := tx.ExecContext(ctx, `UPDATE assistant_turn SET receipts=CONCAT_WS('、',receipts,?)
        WHERE conversation_id=? AND turn_id=? AND state='running'`, detail, g.conversation, g.turnID)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n != 1 {
		return conflictStudy("本轮已停止或完成，未提交改动")
	}
	return nil
}

func (g *assistantNoteGrant) receiptSummary() string {
	var names []string
	g.operations.Range(func(id, path any) bool {
		detail, _ := g.receiptDetails.Load(id)
		suffix, _ := detail.(string)
		switch path {
		case "/focus":
			names = append(names, "专注记录"+suffix)
		case "/fortune":
			names = append(names, "抽签记录"+suffix)
		case "/mindmaps":
			names = append(names, "导图改动"+suffix)
		}
		return true
	})
	if len(names) == 0 {
		return ""
	}
	return "已保存：" + strings.Join(names, "、") + "。"
}

type assistantNoteQuery struct {
	Operation string   `json:"operation"`
	Scope     string   `json:"scope"`
	Query     string   `json:"query"`
	From      string   `json:"from"`
	To        string   `json:"to"`
	BeforeID  int64    `json:"before_id"`
	ID        int64    `json:"id"`
	Fields    []string `json:"fields"`
	Offset    int      `json:"offset"`
}

func startAssistantNoteTools(db *sql.DB) (*assistantNoteTools, error) {
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return nil, err
	}
	tools := &assistantNoteTools{port: listener.Addr().(*net.TCPAddr).Port}
	server := &http.Server{Handler: tools.handler(db), ReadHeaderTimeout: 3 * time.Second, ReadTimeout: 5 * time.Second, WriteTimeout: 8 * time.Second}
	go server.Serve(listener)
	return tools, nil
}

func (tools *assistantNoteTools) handler(db *sql.DB) http.Handler {
	mux := http.NewServeMux()
	handle := func(path string, fn func(context.Context, *assistantNoteGrant, *http.Request) (any, error)) {
		mux.HandleFunc(path, func(w http.ResponseWriter, r *http.Request) {
			event := &assistantAuditEvent{Source: "tool", Resource: strings.TrimPrefix(path, "POST /")}
			started, status := time.Now(), http.StatusInternalServerError
			defer func() { event.finish(status, started) }()
			token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
			value, granted := tools.grants.Load(token)
			if !ok || !granted {
				status = http.StatusUnauthorized
				w.WriteHeader(status)
				return
			}
			ctx, cancel := context.WithTimeout(context.WithValue(r.Context(), assistantAuditContextKey{}, event), 5*time.Second)
			defer cancel()
			grant := value.(*assistantNoteGrant)
			grant.gate.RLock()
			defer grant.gate.RUnlock()
			if grant.closed {
				status = http.StatusGone
				w.WriteHeader(status)
				return
			}
			if grant.turn != nil {
				stop := context.AfterFunc(grant.turn, cancel)
				defer stop()
				if grant.turn.Err() != nil {
					status = http.StatusGone
					w.WriteHeader(status)
					return
				}
			}
			event.ActorID, event.ConversationID, event.TraceID = grant.owner, grant.conversation, grant.traceID
			if err := checkAccountSession(ctx, db, grant.owner, grant.version); err != nil {
				if errors.Is(err, sql.ErrNoRows) {
					status = http.StatusUnauthorized
				}
				w.WriteHeader(status)
				return
			}
			var conversationID int64
			if err := db.QueryRowContext(ctx, "SELECT id FROM assistant_conversation WHERE id=? AND owner_id=?", grant.conversation, grant.owner).Scan(&conversationID); err != nil {
				if errors.Is(err, sql.ErrNoRows) {
					status = http.StatusNotFound
				}
				w.WriteHeader(status)
				return
			}
			writeID := r.Header.Get("X-Assistant-Write")
			if writeID != "" && (r.URL.Path == "/mindmaps" || r.URL.Path == "/focus" || r.URL.Path == "/fortune") {
				if grant.readOnly || grant.previewOnly {
					status = http.StatusForbidden
					w.WriteHeader(status)
					return
				}
				if _, loaded := grant.writeReceipts.LoadOrStore(writeID, nil); loaded {
					status = http.StatusConflict
					w.WriteHeader(status)
					return
				}
			} else {
				writeID = ""
			}
			data, err := fn(ctx, grant, r)
			var invalid diaryInputError
			var mmInvalid mindMapInputError
			var mmForbidden mindMapForbiddenError
			var fortInvalid fortuneInputError
			var focusInvalid focusInputError
			var studyProblem studyError
			var customInvalid customInputError
			switch {
			case errors.As(err, &studyProblem):
				status = studyProblem.status
			case errors.Is(err, errScheduleConflict):
				status = http.StatusConflict
			case errors.As(err, &mmForbidden):
				status = http.StatusForbidden
			case errors.Is(err, sql.ErrNoRows):
				status = http.StatusNotFound
			case errors.As(err, &invalid) || errors.As(err, &mmInvalid) || errors.As(err, &fortInvalid) || errors.As(err, &focusInvalid) || errors.As(err, &customInvalid):
				status = http.StatusBadRequest
			case err == nil:
				if writeID != "" {
					grant.writeReceipts.Store(writeID, data)
					if event.Result != "no_change" {
						detail := " · " + time.Now().In(statsLocation).Format("01-02 15:04:05")
						for _, target := range event.Targets {
							detail += " #" + target.ID
						}
						grant.receiptDetails.Store(writeID, detail)
						grant.operations.Store(writeID, r.URL.Path)
					}
				}
				status = http.StatusOK
				w.Header().Set("Content-Type", "application/json")
				if err := json.NewEncoder(w).Encode(data); err != nil {
					event.Result = "response_error"
				}
				return
			}
			w.WriteHeader(status)
		})
	}
	handle("POST /write-receipt", func(ctx context.Context, grant *assistantNoteGrant, r *http.Request) (any, error) {
		data, ok := grant.writeReceipts.Load(r.Header.Get("X-Assistant-Write"))
		if !ok || data == nil {
			return nil, sql.ErrNoRows
		}
		return data, nil
	})
	handle("POST /attachments", attachmentReader(db))
	handle("POST /notes", func(ctx context.Context, grant *assistantNoteGrant, r *http.Request) (any, error) {
		var query assistantNoteQuery
		decoder := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 4096))
		decoder.DisallowUnknownFields()
		if err := decoder.Decode(&query); err != nil {
			return nil, diaryInputError("请求格式无效")
		}
		auditAssistantOperation(ctx, query.Operation, "search", "read", "recent")
		if query.Operation == "read" {
			assistantAuditFromContext(ctx).targetID("note", query.ID, "")
		}
		switch query.Operation {
		case "search":
			return grant.search(ctx, db, query)
		case "read", "recent":
			return grant.read(ctx, db, query)
		default:
			return nil, diaryInputError("未知笔记操作")
		}
	})
	handle("POST /schedule", func(ctx context.Context, grant *assistantNoteGrant, r *http.Request) (any, error) {
		return handleAssistantSchedule(ctx, db, grant, r.Body)
	})
	handle("POST /calendar", func(ctx context.Context, grant *assistantNoteGrant, r *http.Request) (any, error) {
		return handleAssistantCalendar(ctx, db, grant, r.Body)
	})
	handle("POST /mindmaps", func(ctx context.Context, grant *assistantNoteGrant, r *http.Request) (any, error) {
		return handleAssistantMindMap(ctx, db, grant, r.Body)
	})
	handle("POST /fortune", func(ctx context.Context, grant *assistantNoteGrant, r *http.Request) (any, error) {
		return handleAssistantFortune(ctx, db, grant, r.Body)
	})
	handle("POST /focus", func(ctx context.Context, grant *assistantNoteGrant, r *http.Request) (any, error) {
		return handleAssistantFocus(ctx, db, grant, r.Body)
	})
	handle("POST /practice-mistakes", func(ctx context.Context, grant *assistantNoteGrant, r *http.Request) (any, error) {
		return handleAssistantPracticeMistakes(ctx, db, grant, r.Body, time.Now())
	})
	handle("POST /practice-coach", func(ctx context.Context, grant *assistantNoteGrant, r *http.Request) (any, error) {
		return handleAssistantPracticeCoach(ctx, db, grant, r.Body)
	})
	handle("POST /classes", func(ctx context.Context, grant *assistantNoteGrant, r *http.Request) (any, error) {
		return queryAssistantClass(ctx, db, grant.owner, r.Body)
	})
	for _, dataset := range []string{"questions", "practice", "note-list", "stats"} {
		handle("POST /"+dataset, func(ctx context.Context, grant *assistantNoteGrant, r *http.Request) (any, error) {
			return queryAssistantLearning(ctx, db, grant, dataset, r.Body)
		})
	}
	return mux
}

func (tools *assistantNoteTools) grant(owner, version, conversation int64, draftEntryIDs ...int64) (string, *assistantNoteGrant, func()) {
	var random [32]byte
	rand.Read(random[:])
	token := hex.EncodeToString(random[:])
	grant := &assistantNoteGrant{owner: owner, version: version, conversation: conversation, draftEntryIDs: draftEntryIDs, traceID: rand.Text()}
	tools.grants.Store(token, grant)
	return token, grant, func() { tools.grants.Delete(token) }
}

const assistantNoteSession = ` AND EXISTS (
	SELECT 1 FROM ` + userTable + ` WHERE id=diary_entry.owner_id AND session_version=? AND deleted_at IS NULL)`
const assistantNoteOwner = " WHERE owner_id=? AND deleted_at IS NULL" + assistantNoteSession

type assistantNoteMatch struct {
	ID    int64  `json:"id"`
	Title string `json:"title"`
	Date  string `json:"date"`
	*noteSearchSnippet
}

type noteSearchSnippet struct {
	Field      string `json:"field"`
	TagIndex   *int   `json:"tagIndex,omitempty"`
	Snippet    string `json:"snippet"`
	Start      int    `json:"start"`
	End        int    `json:"end"`
	MatchStart int    `json:"matchStart"`
	MatchEnd   int    `json:"matchEnd"`
}

func noteSnippet(field, text, term string) *noteSearchSnippet {
	i := strings.Index(text, term)
	if i < 0 {
		return nil
	}
	at := utf8.RuneCountInString(text[:i])
	end := at + utf8.RuneCountInString(term)
	runes := []rune(text)
	left, right := max(0, at-48), min(len(runes), end+48)
	return &noteSearchSnippet{Field: field, Snippet: string(runes[left:right]), Start: left, End: right, MatchStart: at, MatchEnd: end}
}

func (grant *assistantNoteGrant) search(ctx context.Context, db *sql.DB, query assistantNoteQuery) (any, error) {
	where := assistantNoteOwner
	args := []any{grant.owner, grant.version}
	for _, filter := range []struct{ value, clause string }{
		{query.From, " AND entry_date>=?"},
		{query.To, " AND entry_date<=?"},
	} {
		if filter.value == "" {
			continue
		}
		if _, err := time.Parse(time.DateOnly, filter.value); err != nil {
			return nil, diaryInputError("日期格式不对")
		}
		where += filter.clause
		args = append(args, filter.value)
	}
	keyword := query.Query
	if utf8.RuneCountInString(keyword) > 128 {
		return nil, diaryInputError("检索词最多 128 个字符")
	}
	columns := "id,title,entry_date"
	searching := strings.TrimSpace(keyword) != ""
	if searching {
		columns += ",body,tags"
		where += ` AND (LOCATE(?,title COLLATE utf8mb4_bin)>0 OR LOCATE(?,body COLLATE utf8mb4_bin)>0
		 OR EXISTS (SELECT 1 FROM JSON_TABLE(tags, '$[*]' COLUMNS(tag TEXT CHARACTER SET utf8mb4 PATH '$')) AS jt
		 WHERE LOCATE(?,jt.tag COLLATE utf8mb4_bin)>0))`
		args = append(args, keyword, keyword, keyword)
	}
	if query.BeforeID > 0 {
		where += " AND id<?"
		args = append(args, query.BeforeID)
	}
	const pageSize = 8
	rows, err := db.QueryContext(ctx, "SELECT "+columns+" FROM diary_entry"+where+" ORDER BY id DESC LIMIT ?", append(args, pageSize+1)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	matches := []assistantNoteMatch{}
	for rows.Next() {
		var match assistantNoteMatch
		var date time.Time
		var body string
		var tags []byte
		dest := []any{&match.ID, &match.Title, &date}
		if searching {
			dest = append(dest, &body, &tags)
		}
		if err := rows.Scan(dest...); err != nil {
			return nil, err
		}
		if searching {
			match.noteSearchSnippet = noteSnippet("body", body, keyword)
			if match.noteSearchSnippet == nil {
				match.noteSearchSnippet = noteSnippet("title", match.Title, keyword)
			}
			if match.noteSearchSnippet == nil {
				var values []string
				if err := json.Unmarshal(tags, &values); err != nil {
					return nil, err
				}
				for i, value := range values {
					if hit := noteSnippet("tag", value, keyword); hit != nil {
						hit.TagIndex = &i
						match.noteSearchSnippet = hit
						break
					}
				}
			}
		}
		match.Date = date.Format(time.DateOnly)
		matches = append(matches, match)
	}
	result := map[string]any{"notes": matches}
	if len(matches) > pageSize {
		result["notes"] = matches[:pageSize]
		result["before_id"] = matches[pageSize-1].ID
	}
	return result, rows.Err()
}

func (grant *assistantNoteGrant) read(ctx context.Context, db *sql.DB, query assistantNoteQuery) (any, error) {
	fields := map[string]bool{}
	for _, field := range query.Fields {
		switch field {
		case "body", "tags", "mood", "paper":
			fields[field] = true
		default:
			return nil, diaryInputError("未知笔记字段")
		}
	}
	if query.Offset < 0 {
		return nil, diaryInputError("正文位置不对")
	}
	// Only send requested fields. SUBSTRING uses character offsets in MySQL.
	const chunkSize = 8000
	var id int64
	var title, body, mood, paper, entryTime string
	var date, updated time.Time
	var tags []byte
	ownerFilter := assistantNoteOwner
	switch query.Scope {
	case "", "active":
	case "deleted":
		if query.Operation != "read" {
			return nil, diaryInputError("最近引用仅支持正式笔记")
		}
		ownerFilter = " WHERE owner_id=? AND deleted_at IS NOT NULL" + assistantNoteSession
	default:
		return nil, diaryInputError("范围不对")
	}
	where := ownerFilter + " AND id=?"
	args := []any{fields["body"], query.Offset + 1, chunkSize + 1, fields["tags"], fields["mood"], fields["paper"], grant.owner, grant.version}
	if query.Operation == "recent" {
		where = assistantNoteOwner + ` AND id IN (
			SELECT note_id FROM assistant_message WHERE conversation_id=? AND note_id IS NOT NULL
		) ORDER BY (SELECT MAX(id) FROM assistant_message WHERE conversation_id=? AND note_id=diary_entry.id) DESC LIMIT 1`
		args = append(args, grant.conversation, grant.conversation)
	} else {
		args = append(args, query.ID)
	}
	err := db.QueryRowContext(ctx, `SELECT id,title,entry_date,COALESCE(entry_time,''),updated_at,
		IF(?,SUBSTRING(body,?,?),''),IF(?,tags,'[]'),IF(?,mood,''),IF(?,COALESCE(paper_color,paper),'')
		FROM diary_entry`+where, args...).Scan(&id, &title, &date, &entryTime, &updated, &body, &tags, &mood, &paper)
	if err != nil {
		return nil, err
	}
	if event := assistantAuditFromContext(ctx); event != nil && query.Operation == "recent" {
		event.targetID("note", id, "")
	}
	if query.Scope != "deleted" {
		first, _ := grant.reads.LoadOrStore(id, utcWall(updated))
		if first.(time.Time).Equal(utcWall(updated)) {
			var progress noteCoverage
			if prev, ok := grant.coverage.Load(id); ok {
				progress = prev.(noteCoverage)
			}
			progress.tags = progress.tags || fields["tags"]
			if fields["body"] && query.Offset == progress.next && !progress.complete {
				progress.complete = len([]rune(body)) <= chunkSize
				progress.next += chunkSize
			}
			grant.coverage.Store(id, progress)
		}
	}
	result := map[string]any{"id": id, "title": title, "date": date.Format(time.DateOnly), "time": entryTime}
	if fields["body"] {
		runes := []rune(body)
		result["body"] = string(runes[:min(len(runes), chunkSize)])
		if len(runes) > chunkSize {
			result["offset"] = query.Offset + chunkSize
		}
	}
	if fields["tags"] {
		var values []string
		if err := json.Unmarshal(tags, &values); err != nil {
			return nil, err
		}
		if values == nil {
			values = []string{}
		}
		result["tags"] = values
	}
	if fields["mood"] {
		result["mood"] = mood
	}
	if fields["paper"] {
		result["paper"] = paper
	}
	return result, nil
}
