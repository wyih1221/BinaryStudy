package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

func TestAssistantTurnBoundaries(t *testing.T) {
	db := isolatedDB(t)
	owner := fixtureUser(t, db)
	ctx := t.Context()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	res, e := db.Exec("INSERT INTO assistant_conversation(owner_id,title,updated_at) VALUES(?,'test',UTC_TIMESTAMP(3))", owner)
	must(e)
	id, e := res.LastInsertId()
	must(e)
	save := func(msg, raw string, through int64) (assistantMessage, error) {
		c, rev, err := readAssistantConversation(ctx, db, owner, id)
		must(err)
		prep := &assistantPreparedRun{owner: owner, conversation: c, revision: rev, autoExecute: true, message: msg, through: through}
		prep.activity.Date = "2026-12-28"
		var reply assistantReply
		must(json.Unmarshal([]byte(raw), &reply))
		reply.Message = "test"
		data, p, err := validateAndSaveAssistantReply(ctx, db, prep, reply)
		if p != "" {
			t.Fatal(p)
		}
		if err != nil {
			return assistantMessage{}, err
		}
		return data["messages"].([]assistantMessage)[1], nil
	}
	count := func(sql string) int { var n int; must(db.QueryRow(sql, owner).Scan(&n)); return n }
	q := "SELECT COUNT(*) FROM practice_paper WHERE user_id=?"
	a, e := save("只生成一套试卷预览，不要保存", `{"paperWrites":[{"operation":"create","title":"T","questionIds":["exam-2009-01"]}]}`, 0)
	must(e)
	if a.ScheduleChanges.Status != "pending" || count(q) != 0 {
		t.Fatal("preview executed")
	}
	tx, e := db.BeginTx(ctx, nil)
	must(e)
	defer tx.Rollback()
	_, e = advanceScheduleChanges(ctx, tx, owner, "confirm", &a)
	must(e)
	must(tx.Commit())
	if count(q) != 1 {
		t.Fatal("expected one confirmed paper")
	}
	for _, title := range []string{"示例", "其他"} {
		_, e = db.Exec("INSERT INTO diary_entry(owner_id,title,body,entry_date,tags,photos,deleted_at) VALUES(?,?, 'body',CURRENT_DATE(),JSON_ARRAY(),JSON_ARRAY(),UTC_TIMESTAMP(3))", owner, title)
		must(e)
	}
	if _, e := parseAssistantNoteWrite(json.RawMessage(`{"scope":"deleted","action":"purge","query":"","ids":[]}`)); e == nil {
		t.Fatal("empty purge accepted")
	}
	_, e = save("正常追问", `{"summary":"先前约束"}`, 1)
	must(e)
	_, e = save("复评复练结果", `{"summarySkipped":true}`, 2)
	must(e)
	if count("SELECT COUNT(*) FROM assistant_conversation WHERE owner_id=? AND summary_through=1 AND context_summary='先前约束'") != 1 {
		t.Fatal("summary changed")
	}
	start := time.Now().UTC().Add(-72 * time.Hour).Format(time.RFC3339)
	for i := 0; i < 2; i++ {
		raw := fmt.Sprintf(`{"action":"create","label":"past","plannedMinutes":25,"actualSeconds":1500,"startedAt":"%s"}`, start)
		_, e = handleAssistantFocus(ctx, db, &assistantNoteGrant{owner: owner}, strings.NewReader(raw))
		must(e)
	}
	if count("SELECT COUNT(*) FROM focus_session WHERE owner_id=? AND TIMESTAMPDIFF(SECOND,started_at,finished_at)=1500") != 1 || count("SELECT COUNT(*) FROM focus_session WHERE owner_id=?") != 1 {
		t.Fatal("focus timestamp or replay")
	}
	c, rev, e := readAssistantConversation(ctx, db, owner, id)
	must(e)
	tools := &assistantNoteTools{}
	token, grant, revoke := tools.grant(owner, 0, id)
	handler := tools.handler(db)
	yesterday := studyDay(time.Now()).AddDate(0, 0, -1)
	raw := fmt.Sprintf(`{"action":"create","label":"pause","plannedMinutes":25,"actualSeconds":1500,"startedAt":"%s","finishedAt":"%s"}`, yesterday.Add(-10*time.Minute).Format(time.RFC3339), yesterday.Add(25*time.Minute).Format(time.RFC3339))
	for _, expected := range []int{200, 409} {
		req := httptest.NewRequest("POST", "/focus", strings.NewReader(raw))
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("X-Assistant-Write", "focus-id")
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, req)
		if w.Code != expected {
			t.Fatal(w.Code)
		}
	}
	stats, e := readFocusStats(ctx, db, owner, time.Now().UTC(), -8*time.Hour)
	must(e)
	if stats.Daily[5].Seconds != 1500 || stats.TodaySeconds != 0 || stats.RecordCount != 2 {
		t.Fatal(stats)
	}
	if count("SELECT COUNT(*) FROM focus_session WHERE owner_id=? AND TIMESTAMPDIFF(SECOND,started_at,finished_at)=2100") != 1 {
		t.Fatal("paused duration lost")
	}
	prep := &assistantPreparedRun{owner: owner, conversation: c, revision: rev, message: "补记", grant: grant, revoke: revoke}
	_, e = db.Exec("UPDATE assistant_conversation SET revision=revision+1 WHERE id=?", id)
	must(e)
	if _, err := saveAssistantTurn(ctx, db, prep, assistantReply{Message: "超时"}); err != errAssistantConversationChanged {
		t.Fatal(err)
	}
	prep.finish(db)
	prep.finish(db)
	if count("SELECT COUNT(*) FROM assistant_message m JOIN assistant_conversation c ON c.id=m.conversation_id WHERE c.owner_id=? AND m.content LIKE '%已保存：专注记录%'") != 1 {
		t.Fatal("missing durable receipt")
	}
	tx2, e := db.BeginTx(ctx, nil)
	must(e)
	defer tx2.Rollback()
	p, e := previewLearningCreation(ctx, tx2, owner, &assistantLearningCreation{Notes: []assistantLearningNote{{diaryInput: diaryInput{Title: "cancel", Paper: "cream", Body: "a"}}, {diaryInput: diaryInput{Title: "keep", Paper: "cream", Body: "b"}}}}, "2026-12-28")
	must(e)
	m := &assistantMessage{ScheduleChanges: p}
	_, e = advanceScheduleChanges(ctx, tx2, owner, "skip:0", m)
	must(e)
	_, e = advanceScheduleChanges(ctx, tx2, owner, "confirm", m)
	must(e)
	if p.Items[0].Status != "skipped" || p.Items[1].Status != "succeeded" {
		t.Fatalf("unexpected results %+v", p.Items)
	}

}

func TestAssistantProfileAndMapVersions(t *testing.T) {
	db := isolatedDB(t)
	owner := fixtureUser(t, db)
	ctx := t.Context()
	must := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	today := studyDay(time.Now())
	for i, days := range []int{8, 2} {
		_, err := db.Exec("INSERT INTO answer_record(user_id,question_id,submission_id,chosen,is_correct,created_at) VALUES (?,?,UUID(),'A',0,?)", owner, fmt.Sprintf("exam-2009-%02d", i+1), today.AddDate(0, 0, -days).UTC())
		must(err)
	}
	tx, e := db.BeginTx(ctx, nil)
	must(e)
	defer tx.Rollback()
	profile, e := paperProfile(ctx, tx, owner, learningQuery{From: today.AddDate(0, 0, -6).Format(time.DateOnly), To: today.Format(time.DateOnly)})
	must(e)
	if len(profile.History) != 1 || profile.History["exam-2009-02"] == nil {
		t.Fatal(profile.History)
	}
	all, e := paperProfile(ctx, tx, owner, learningQuery{})
	must(e)
	if len(all.History) != 2 {
		t.Fatal(all.History)
	}
	must(tx.Rollback())
	id, e := insertPersonalMindMap(ctx, db, owner, "原图", "测试", "", nil, defaultMindMapData("原图"))
	must(e)
	original, e := readMindMapDetail(ctx, db, owner, id)
	must(e)
	update := func(user int64, title string) error {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		c.Params = gin.Params{{Key: "id", Value: fmt.Sprint(id)}}
		raw, err := json.Marshal(mindMapInput{Title: title, Data: defaultMindMapData(title), ExpectedUpdatedAt: &original.UpdatedAt})
		must(err)
		c.Request = httptest.NewRequest("PUT", "/", strings.NewReader(string(raw)))
		_, err = mindMapUpdate(c, ctx, db, user)
		return err
	}
	if update(fixtureUser(t, db), "他人") == nil {
		t.Fatal("wrong owner")
	}
	must(update(owner, "新分支"))
	if update(owner, "旧图") == nil {
		t.Fatal("stale update")
	}
	current, e := readMindMapDetail(ctx, db, owner, id)
	must(e)
	_, e = db.Exec("UPDATE mind_map SET is_official=1 WHERE id=?", id)
	must(e)
	if update(owner, "官方") == nil {
		t.Fatal("official map modified")
	}
	_, e = db.Exec("UPDATE mind_map SET is_official=0 WHERE id=?", id)
	must(e)
	remove := func(user int64, version time.Time) error {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		c.Params = gin.Params{{Key: "id", Value: fmt.Sprint(id)}}
		c.Request = httptest.NewRequest("DELETE", "/?expectedUpdatedAt="+version.UTC().Format(time.RFC3339Nano), nil)
		_, err := mindMapDelete(c, ctx, db, user)
		return err
	}
	if remove(owner, original.UpdatedAt) == nil || remove(fixtureUser(t, db), current.UpdatedAt) == nil {
		t.Fatal("stale or foreign deletion")
	}
	current, e = readMindMapDetail(ctx, db, owner, id)
	must(e)
	must(remove(owner, current.UpdatedAt))
	if current.Title != "新分支" {
		t.Fatal(current.Title)
	}
}
func TestAssistantReadCoverageAndCancellation(t *testing.T) {
	db := isolatedDB(t)
	owner := fixtureUser(t, db)
	ctx := t.Context()
	must := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	var version int64
	must(db.QueryRow("SELECT session_version FROM "+userTable+" WHERE id=?", owner).Scan(&version))
	result, e := db.Exec("INSERT INTO diary_entry(owner_id,title,body,entry_date,tags,photos) VALUES(?,'long',?,CURRENT_DATE(),JSON_ARRAY('tag'),JSON_ARRAY())", owner, strings.Repeat("文", 8000)+"![尾图](photo:last01)")
	must(e)
	id, e := result.LastInsertId()
	must(e)
	tools := &assistantNoteTools{}
	token, grant, revoke := tools.grant(owner, version, 0)
	defer revoke()
	read := func(offset int, fields ...string) noteCoverage {
		_, err := grant.read(ctx, db, assistantNoteQuery{Operation: "read", ID: id, Fields: fields, Offset: offset})
		must(err)
		value, _ := grant.coverage.Load(id)
		return value.(noteCoverage)
	}
	if read(0).complete || read(0, "body").complete || read(8001, "body").complete {
		t.Fatal("partial read marked complete")
	}
	prep := &assistantPreparedRun{owner: owner, grant: grant}
	text := "仅第一页"
	tags := []string{"其他"}
	for _, edit := range []*assistantNoteEditInput{{ID: id, Body: &text}, {ID: id, Tags: &tags}} {
		if _, problem, err := validateAndSaveAssistantReply(ctx, db, prep, assistantReply{EditNote: edit}); err != nil || problem == "" {
			t.Fatal("partial edit permitted", err)
		}
	}
	if c := read(8000, "body"); !c.complete || c.tags {
		t.Fatal(c)
	}
	if !dropsNotePhoto("![尾图](photo:last01)", text) || dropsNotePhoto("![尾图](photo:last01)", text+"![尾图](photo:last01)") {
		t.Fatal("photo guard")
	}
	if !read(0, "tags").tags {
		t.Fatal("missing tags")
	}
	row, e := db.Exec("INSERT INTO assistant_conversation(owner_id,title,updated_at) VALUES(?,'long',UTC_TIMESTAMP(3))", owner)
	must(e)
	conversationID, e := row.LastInsertId()
	must(e)
	prep.conversation, prep.revision, e = readAssistantConversation(ctx, db, owner, conversationID)
	must(e)
	prep.autoExecute = true
	prep.message = "替换全文，保留图片"
	text = strings.Repeat("改", 8000) + "![尾图](photo:last01)"
	_, problem, e := validateAndSaveAssistantReply(ctx, db, prep, assistantReply{Message: "modified", EditNote: &assistantNoteEditInput{ID: id, Body: &text}})
	must(e)
	if problem != "" {
		t.Fatal(problem)
	}
	var updated string
	must(db.QueryRow("SELECT body FROM diary_entry WHERE id=?", id).Scan(&updated))
	if text != updated {
		t.Fatal("tail not kept")
	}
	grant.readOnly = true
	if _, err := handleAssistantFocus(ctx, db, grant, strings.NewReader(`{"action":"create","label":"retry","plannedMinutes":25,"actualSeconds":1500}`)); err == nil {
		t.Fatal("read-only replay")
	}
	if _, problem, err := validateAndSaveAssistantReply(ctx, db, prep, assistantReply{Note: &diaryInput{Title: "again"}}); err != nil || problem == "" {
		t.Fatal("recreated note")
	}
	grant.readOnly = false
	turn, cancel := context.WithCancel(ctx)
	grant.turn = turn
	cancel()
	req := httptest.NewRequest("POST", "/focus", strings.NewReader("{}"))
	req.Header.Set("Authorization", "Bearer "+token)
	w := httptest.NewRecorder()
	tools.handler(db).ServeHTTP(w, req)
	if w.Code != 410 {
		t.Fatal(w.Code)
	}
}
func TestAssistantWriteScopeMatrix(t *testing.T) {
	db := isolatedDB(t)
	ctx := t.Context()
	must := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	for _, auto := range []bool{false, true} {
		owner := fixtureUser(t, db)
		row, e := db.Exec("INSERT INTO assistant_conversation(owner_id,title,updated_at) VALUES(?,'matrix',UTC_TIMESTAMP(3))", owner)
		must(e)
		id, e := row.LastInsertId()
		must(e)
		run := func(msg, raw string, invalid bool) assistantMessage {
			c, rev, err := readAssistantConversation(ctx, db, owner, id)
			must(err)
			prep := &assistantPreparedRun{owner: owner, conversation: c, revision: rev, autoExecute: auto, message: msg}
			var reply assistantReply
			must(json.Unmarshal([]byte(raw), &reply))
			reply.Message = "test"
			data, problem, err := validateAndSaveAssistantReply(ctx, db, prep, reply)
			must(err)
			if invalid {
				if problem == "" {
					t.Fatal("missing target accepted")
				}
				return assistantMessage{}
			}
			if problem != "" {
				t.Fatal(problem)
			}
			return data["messages"].([]assistantMessage)[1]
		}
		confirm := func(msg assistantMessage) {
			tx, e := db.BeginTx(ctx, nil)
			must(e)
			defer tx.Rollback()
			for i := 0; i < 2; i++ {
				_, e = advanceScheduleChanges(ctx, tx, owner, "confirm", &msg)
				must(e)
			}
			must(tx.Commit())
		}
		count := func(sql string) int { var n int; must(db.QueryRow(sql, owner).Scan(&n)); return n }
		papers := "SELECT COUNT(*) FROM practice_paper WHERE user_id=?"
		run("生成一套试卷，一共10题", `{"paperWrites":[{"operation":"create","title":"T","questionIds":["exam-2009-01"]},{"operation":"delete","key":"old"}]}`, true)
		for i, msg := range []string{"仅预览", "不要保存", "先别存", "暂时不要自动保存", "等我确认后再保存", "不用预览，直接保存"} {
			a := run(msg, fmt.Sprintf(`{"paperScope":"原题范围为实际答错","paperWrites":[{"operation":"create","title":"T%d","questionIds":["exam-2009-0%d"]}]}`, i, i+1), false)
			if !strings.Contains(a.Content, "原题范围为实际答错") || a.ScheduleChanges.StudyAnswer != "原题范围为实际答错" {
				t.Fatalf("paper scope missing: %s", a.Content)
			}
			expected := i
			if i == 5 && auto {
				expected++
			}
			if count(papers) != expected {
				t.Fatalf("%s auto=%t", msg, auto)
			}
			confirm(a)
			if count(papers) != i+1 {
				t.Fatal("paper repeated")
			}
		}
		var ids []int64
		for _, title := range []string{"示例", "示例", "其他"} {
			r, e := db.Exec("INSERT INTO diary_entry(owner_id,title,body,entry_date,tags,photos,deleted_at) VALUES(?,?, 'body',CURRENT_DATE(),JSON_ARRAY(),JSON_ARRAY(),UTC_TIMESTAMP(3))", owner, title)
			must(e)
			n, e := r.LastInsertId()
			must(e)
			ids = append(ids, n)
		}
		notes := "SELECT COUNT(*) FROM diary_entry WHERE owner_id=?"
		run("删除示例", `{"notePlan":{"scope":"deleted","action":"purge"}}`, true)
		a := run("删除示例", `{"notePlan":{"scope":"deleted","action":"purge","query":"示例"}}`, false)
		if a.ScheduleChanges.Status != "pending" || count(notes) != 3 {
			t.Fatal("ambiguous auto purge")
		}
		purge := func(selected []int64) {
			raw, e := json.Marshal(selected)
			must(e)
			confirm(run("删除选中", fmt.Sprintf(`{"notePlan":{"scope":"deleted","action":"purge","ids":%s}}`, raw), false))
		}
		if got := run("永久删除《示例》", fmt.Sprintf(`{"notePlan":{"scope":"deleted","action":"purge","ids":[%d,%d]}}`, ids[0], ids[2]), false); got.ScheduleChanges.Status != "pending" || count(notes) != 3 {
			t.Fatal("expanded purge")
		}
		purge(ids[:1])
		if count(notes) != 2 {
			t.Fatal("purge expanded")
		}
		purge(ids[1:])
		if count(notes) != 0 {
			t.Fatal("explicit purge incomplete")
		}
		combined := run("生成一套试卷并创建笔记", `{"keepStudyAnswer":true,"paperWrites":[{"operation":"create","title":"复习","questionIds":["exam-2009-01"]}],"learningCreation":{"notes":[{"date":"2026-01-01","paper":"cream","title":"笔记","body":"正文"}]}}`, false)
		if combined.ScheduleChanges.Status != "pending" || len(combined.ScheduleChanges.Items) != 2 {
			t.Fatal("combined preview missing")
		}
		confirm(combined)
		if count(notes) != 1 || count(papers) != 7 {
			t.Fatal("combined writes missing or repeated")
		}
	}
}

func TestAssistantCoursesByID(t *testing.T) {
	db := isolatedDB(t)
	ctx := t.Context()
	owner := fixtureUser(t, db)
	must := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	tx, e := db.BeginTx(ctx, nil)
	must(e)
	defer tx.Rollback()
	base, _, e := mutateScheduleDocument(schedulePayload{}, assistantScheduleRequest{Operation: "create_table", TableName: "课表", StartDate: "2026-09-07"}, "2026-12-15")
	must(e)
	teacher := "王老师"
	for i, name := range []string{"网络", "网络", "算法"} {
		base, _, e = mutateScheduleDocument(base, assistantScheduleRequest{Operation: "add_course", CourseName: name, Teacher: &teacher, Meetings: []courseMeeting{{Day: i + 1, Start: 1, End: 2, Weeks: []int{1}}}}, "2026-12-15")
		must(e)
	}
	saved, e := saveAssistantSchedule(ctx, tx, owner, base)
	must(e)
	if _, e = previewScheduleChanges(ctx, tx, owner, []assistantScheduleRequest{{Operation: "delete_course", Query: teacher}}); e == nil {
		t.Fatal("unbound course deletion")
	}
	courses := saved.Document.Tables[0].Courses
	req := []assistantScheduleRequest{{Operation: "delete_course", CourseID: courses[0].ID}, {Operation: "delete_course", CourseID: courses[1].ID}}
	p, e := previewScheduleChanges(ctx, tx, owner, req)
	must(e)
	changed, e := cloneSchedule(saved)
	must(e)
	changed.Document.Tables[0].Courses[0].Name = "变更"
	item := p.Items[0]
	_, e = applyScheduleItem(ctx, tx, owner, changed, &item)
	must(e)
	if item.Status != "failed" {
		t.Fatal(item.Status)
	}
	_, e = advanceScheduleChanges(ctx, tx, owner, "confirm", &assistantMessage{ScheduleChanges: p})
	must(e)
	current, e := readAssistantSchedule(ctx, tx, owner, false)
	must(e)
	left := current.Document.Tables[0].Courses
	if len(left) != 1 || left[0].ID != courses[2].ID {
		t.Fatal(left)
	}
}

// Simulate a stop arriving before the POST and a network disconnect after a POST.
// A deterministic local command exercises the real stream route without a model.
func TestAssistantStopAndReplay(t *testing.T) {
	db := isolatedDB(t)
	owner := fixtureUser(t, db)
	secret := []byte("local-turn-test")
	router := gin.New()
	must := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	must(assistantRoutes(router, db, secret, "", false))
	row, e := db.Exec("INSERT INTO assistant_conversation(owner_id,title,updated_at) VALUES(?,'test',UTC_TIMESTAMP(3))", owner)
	must(e)
	id, e := row.LastInsertId()
	must(e)
	path := fmt.Sprintf("/api/assistant/conversations/%d/", id)
	token, e := issueToken(owner, time.Now(), secret, 0)
	must(e)
	send := func(action, key string, disconnect bool, want int) {
		t.Helper()
		req := httptest.NewRequest("POST", path+action, strings.NewReader(`{"message":"将课表「秋季」里的课程「网络」改名为「网络原理」"}`))
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Assistant-Turn", key)
		if disconnect {
			ctx, cancel := context.WithCancel(req.Context())
			cancel()
			req = req.WithContext(ctx)
		}
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("%s response %d %s", action, w.Code, w.Body.String())
		}
	}
	send("stop/first", "first", false, 200)
	router = gin.New()
	must(assistantRoutes(router, db, secret, "", false))
	send("messages/stream", "first", false, 400)
	send("messages", "first", false, 400)
	_, e = db.Exec("INSERT INTO assistant_turn(conversation_id,turn_id,state) VALUES(?,'interrupted','running')", id)
	must(e)
	grant := &assistantNoteGrant{owner: owner, conversation: id, turnID: "interrupted"}
	record := func(hours int) error {
		start := time.Now().UTC().Add(-time.Duration(hours) * time.Hour).Format(time.RFC3339)
		raw := fmt.Sprintf(`{"action":"create","label":"receipt","plannedMinutes":25,"actualSeconds":1500,"startedAt":"%s"}`, start)
		_, err := handleAssistantFocus(t.Context(), db, grant, strings.NewReader(raw))
		return err
	}
	must(record(72))
	send("stop/interrupted", "interrupted", false, 200)
	if record(48) == nil {
		t.Fatal("stopped turn committed a write")
	}
	var sessions int
	must(db.QueryRow("SELECT COUNT(*) FROM focus_session WHERE owner_id=?", owner).Scan(&sessions))
	if sessions != 1 {
		t.Fatal("expected rollback after stop", sessions)
	}
	conversation, revision, e := readAssistantConversation(t.Context(), db, owner, id)
	must(e)
	prep := &assistantPreparedRun{owner: owner, conversation: conversation, revision: revision, turnID: "interrupted", message: "停止"}
	if _, err := saveAssistantTurn(t.Context(), db, prep, assistantReply{Message: "done"}); err != errAssistantConversationChanged {
		t.Fatal("stopped reply committed", err)
	}
	send("messages", "third", false, 200)
	router = gin.New()
	must(assistantRoutes(router, db, secret, "", false))
	req := httptest.NewRequest("GET", strings.TrimSuffix(path, "/"), nil)
	req.Header.Set("Authorization", "Bearer "+token)
	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)
	if w.Code != 200 || !strings.Contains(w.Body.String(), "unpairedReceipts") || !strings.Contains(w.Body.String(), "专注记录 #") {
		t.Fatal("missing interrupted receipt", w.Body.String())
	}
	send("messages/stream", "third", false, 400)
	send("messages", "third", false, 400)
	send("messages/stream", "second", true, 200)
	send("messages/stream", "second", false, 400)
	send("stop/second", "second", false, 200)
	var n int
	must(db.QueryRow("SELECT COUNT(*) FROM assistant_message WHERE conversation_id=?", id).Scan(&n))
	if n != 4 {
		t.Fatal("expected two committed pairs", n)
	}
}
