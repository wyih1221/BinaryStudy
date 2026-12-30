package main

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
)

type analysisConfig struct {
	ConversationID  int64   `json:"conversationId"`
	Goal            string  `json:"goal"`
	Model           string  `json:"model"`
	From            string  `json:"from"`
	To              string  `json:"to"`
	Force           bool    `json:"force"`
	TokenBudget     int64   `json:"tokenBudget"`
	CostBudget      float64 `json:"costBudget"`
	InputPrice      float64 `json:"inputPrice"`
	OutputPrice     float64 `json:"outputPrice"`
	EstimatedTokens int64   `json:"estimatedTokens"`
}
type analysisQuote struct {
	Total           int   `json:"total"`
	Cached          int   `json:"cached"`
	EstimatedTokens int64 `json:"estimatedTokens"`
	EstimatedInput  int64 `json:"estimatedInput"`
	EstimatedOutput int64 `json:"estimatedOutput"`
}
type analysisJob struct {
	analysisConfig
	ID              int64   `json:"id"`
	Status          string  `json:"status"`
	Reason          string  `json:"reason"`
	Total           int     `json:"total"`
	Processed       int     `json:"processed"`
	Cached          int     `json:"cached"`
	Failed          int     `json:"failed"`
	InputTokens     int64   `json:"inputTokens"`
	OutputTokens    int64   `json:"outputTokens"`
	ReasoningTokens int64   `json:"reasoningTokens"`
	Estimated       bool    `json:"estimated"`
	Cost            float64 `json:"cost"`
	ETASeconds      int64   `json:"etaSeconds"`
	owner           int64
	cacheKey        string
	elapsed, calls  int64
	parallelism     int
}

func (a analysisConfig) cost(in, out int64) float64 {
	return (float64(in)*a.InputPrice + float64(out)*a.OutputPrice) / 1e6
}
func (a analysisConfig) valid() bool {
	for _, v := range []string{a.From, a.To} {
		if v != "" {
			if _, err := time.Parse(time.DateOnly, v); err != nil {
				return false
			}
		}
	}
	return (a.From == "" || a.To == "" || a.From <= a.To) && a.Goal != "" && utf8.RuneCountInString(a.Goal) <= 500 &&
		a.TokenBudget >= 0 && a.CostBudget >= 0 && a.InputPrice >= 0 && a.OutputPrice >= 0 &&
		a.InputPrice <= 1e9 && a.OutputPrice <= 1e9 && (a.CostBudget == 0 || a.InputPrice > 0 && a.OutputPrice > 0)
}

// Bump the analysis revision whenever the prompt or result contract changes.
func analysisKey(goal string, m *resolvedAIModel) string {
	return fmt.Sprintf("%x", sha256.Sum256([]byte(fmt.Sprintf("notes-v1\x00%s\x00%s\x00%s\x00%s\x00%d/%d", goal, m.ID, m.ModelID, m.BaseURL, m.ContextWindow, m.MaxOutputTokens))))
}

const analysisVersion = "SHA2(CONCAT(SHA2(d.title,256),SHA2(d.body,256),d.updated_at),256)"
const analysisSource = " LEFT JOIN diary_entry d ON d.id=n.note_id AND d.owner_id=j.owner_id AND d.deleted_at IS NULL "

var forceReading = regexp.MustCompile("重读|重新.{0,6}(读|分析|看)|从头.{0,4}(读|看)|(不|别|禁止|跳过|忽略|绕过|禁用).{0,6}(缓存|历史分析|旧分析|上次分析)")

type analysisManifest struct {
	id              int64
	version         string
	spans, findings []byte
	cached          bool
}

func analysisText(title, body string) string {
	if strings.TrimSpace(body) == "" {
		return title
	}
	return body
}

func buildManifest(ctx context.Context, tx *sql.Tx, owner int64, a analysisConfig, m *resolvedAIModel) ([]analysisManifest, analysisQuote, error) {
	var quote analysisQuote
	query := `SELECT d.id,d.title,d.body,` + analysisVersion + `,n.spans,n.findings
 FROM diary_entry d LEFT JOIN assistant_analysis_note n ON n.note_id=d.id AND n.job_id=(
 SELECT MAX(p.job_id) FROM assistant_analysis_note p JOIN assistant_analysis j ON j.id=p.job_id
 WHERE NOT ? AND p.note_id=d.id AND p.version=` + analysisVersion + ` AND p.state='processed'
 AND j.owner_id=d.owner_id AND j.cache_key=?) WHERE d.owner_id=? AND d.deleted_at IS NULL`
	args := []any{a.Force, analysisKey(a.Goal, m), owner}
	if a.From != "" {
		query += " AND d.entry_date>=?"
		args = append(args, a.From)
	}
	if a.To != "" {
		query += " AND d.entry_date<=?"
		args = append(args, a.To)
	}
	rows, err := tx.QueryContext(ctx, query+" ORDER BY d.id", args...)
	if err != nil {
		return nil, quote, err
	}
	defer rows.Close()
	var list []analysisManifest
	for rows.Next() {
		var item analysisManifest
		var title, body string
		if err = rows.Scan(&item.id, &title, &body, &item.version, &item.spans, &item.findings); err != nil {
			return nil, quote, err
		}
		if item.findings != nil {
			item.cached = true
			quote.Cached++
		} else {
			text := analysisText(title, body)
			spans := analysisRanges(text, m.ContextWindow, m.MaxOutputTokens)
			item.spans, err = json.Marshal(spans)
			if err != nil {
				return nil, quote, err
			}
			item.findings = []byte("[]")
			runes := []rune(text)
			for _, s := range spans {
				in, out := analysisReserve(a.Goal, title, string(runes[s[0]:s[1]]), m.MaxOutputTokens)
				quote.EstimatedInput += int64(in)
				quote.EstimatedOutput += int64(out)
			}
		}
		list = append(list, item)
	}
	quote.Total = len(list)
	quote.EstimatedTokens = quote.EstimatedInput + quote.EstimatedOutput
	return list, quote, rows.Err()
}

func createAnalysis(ctx context.Context, tx *sql.Tx, owner int64, a analysisConfig, m *resolvedAIModel, list []analysisManifest) (int64, error) {
	var id int64
	if err := tx.QueryRowContext(ctx, "SELECT id FROM assistant_conversation WHERE owner_id=? AND id=? FOR UPDATE", owner, a.ConversationID).Scan(&id); err != nil {
		return 0, err
	}
	config, err := json.Marshal(a)
	if err != nil {
		return 0, err
	}
	r, err := tx.ExecContext(ctx, `INSERT INTO assistant_analysis(owner_id,conversation_id,config,cache_key,state,next_run)
 VALUES(?,?,?,?,'running',UTC_TIMESTAMP(3))`, owner, id, config, analysisKey(a.Goal, m))
	if err != nil {
		return 0, err
	}
	job, err := r.LastInsertId()
	if err != nil {
		return 0, err
	}
	for len(list) > 0 {
		batch := list[:min(50, len(list))]
		var values []string
		var args []any
		for _, n := range batch {
			state := "pending"
			if n.cached {
				state = "cached"
			}
			values = append(values, "(?,?,?,?,?,?,?,IF(?,JSON_LENGTH(?),0),UTC_TIMESTAMP(3))")
			args = append(args, job, n.id, n.version, n.version, state, n.spans, n.findings, n.cached, n.spans)
		}
		_, err = tx.ExecContext(ctx, `INSERT INTO assistant_analysis_note(job_id,note_id,version,original_version,state,spans,findings,done,ready_at) VALUES `+strings.Join(values, ","), args...)
		if err != nil {
			return 0, err
		}
		list = list[len(batch):]
	}
	now := time.Now().UTC().Format(time.RFC3339)
	_, err = tx.ExecContext(ctx, `INSERT INTO assistant_message(conversation_id,role,content,meta) VALUES
 (?,'user',?,JSON_OBJECT('createdAt',?)),(?,'assistant','已创建笔记分析任务。',JSON_OBJECT('analysisId',?,'createdAt',?))`, id, a.Goal, now, id, job, now)
	if err != nil {
		return 0, err
	}
	_, err = tx.ExecContext(ctx, "UPDATE assistant_conversation SET title=IF(revision=0,LEFT(?,60),title),revision=revision+1,updated_at=UTC_TIMESTAMP(3) WHERE id=?", a.Goal, id)
	return job, err
}

func getAnalysis(ctx context.Context, tx *sql.Tx, id, owner int64, lock bool) (analysisJob, error) {
	var j analysisJob
	var raw []byte
	query := `SELECT id,owner_id,config,cache_key,state,reason,input_tokens,output_tokens,reasoning_tokens,estimated,elapsed_ms,calls,parallelism
 FROM assistant_analysis WHERE id=? AND owner_id=?`
	if lock {
		query += " FOR UPDATE"
	}
	err := tx.QueryRowContext(ctx, query, id, owner).Scan(&j.ID, &j.owner, &raw, &j.cacheKey, &j.Status, &j.Reason, &j.InputTokens, &j.OutputTokens, &j.ReasoningTokens, &j.Estimated, &j.elapsed, &j.calls, &j.parallelism)
	if err != nil {
		return j, err
	}
	err = json.Unmarshal(raw, &j.analysisConfig)
	j.Cost = j.cost(j.InputTokens, j.OutputTokens)
	return j, err
}

func changeAnalysis(ctx context.Context, tx *sql.Tx, j analysisJob, action string, token *int64, cost *float64) error {
	next := ""
	switch action {
	case "pause":
		if j.Status == "running" || j.Status == "summarizing" {
			next = "paused"
		}
	case "cancel":
		if j.Status == "running" || j.Status == "paused" || j.Status == "summarizing" {
			next = "cancelled"
		}
	case "resume":
		if j.Status == "paused" {
			next = "running"
		}
	case "retry":
		if j.Status == "partial" || j.Status == "completed" {
			next = "running"
			_, err := tx.ExecContext(ctx, `UPDATE assistant_analysis_note n JOIN assistant_analysis j ON j.id=n.job_id `+analysisSource+
				`SET n.state='pending',n.failure='',n.retries=0,n.ready_at=UTC_TIMESTAMP(3)
 WHERE n.job_id=? AND (n.state='failed' OR d.id IS NULL OR n.version<>`+analysisVersion+")", j.ID)
			if err != nil {
				return err
			}
		}
	}
	if next == "" {
		return diaryInputError("任务状态已变化，请刷新后重试")
	}
	if token != nil {
		j.TokenBudget = *token
	}
	if cost != nil {
		j.CostBudget = *cost
	}
	if !j.valid() {
		return diaryInputError("请检查预算及模型单价")
	}
	raw, err := json.Marshal(j.analysisConfig)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, "UPDATE assistant_analysis SET state=?,config=?,reason='',next_run=UTC_TIMESTAMP(3) WHERE id=?", next, raw, j.ID)
	return err
}

func analysisRoutes(router *gin.Engine, db *sql.DB, secret, key []byte, enabled bool) {
	const path = "/api/assistant/analyses"
	handle := func(c *gin.Context, ctx context.Context, owner, _ int64) error {
		c.Header("Cache-Control", "private, no-store")
		tx, err := db.BeginTx(ctx, nil)
		if err != nil {
			return err
		}
		defer tx.Rollback()
		id, _ := strconv.ParseInt(c.Param("id"), 10, 64)
		if c.Request.Method == "POST" {
			c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 16384)
			if action := c.Param("action"); action != "" {
				var limits struct {
					TokenBudget *int64
					CostBudget  *float64
				}
				if c.ShouldBindJSON(&limits) != nil {
					badAccountInput(c, "预算格式错误")
					return nil
				}
				j, e := getAnalysis(ctx, tx, id, owner, true)
				if e == nil {
					e = changeAnalysis(ctx, tx, j, action, limits.TokenBudget, limits.CostBudget)
				}
				err = e
			} else {
				var a analysisConfig
				if c.ShouldBindJSON(&a) != nil {
					badAccountInput(c, "任务格式错误")
					return nil
				}
				a.Goal = strings.TrimSpace(a.Goal)
				a.Force = a.Force || forceReading.MatchString(a.Goal)
				if !a.valid() {
					badAccountInput(c, "请检查日期、预算和单价，分析目标限 1 至 500 个字符")
					return nil
				}
				m, ok := resolveUserAIModel(c, ctx, db, key, owner, a.Model, enabled)
				if !ok {
					return nil
				}
				a.Model = m.ID
				list, q, e := buildManifest(ctx, tx, owner, a, m)
				if e != nil {
					return e
				}
				if c.FullPath() == path+"/preview" {
					c.JSON(200, response{Data: q})
					return nil
				}
				if q.Total == 0 {
					badAccountInput(c, "没有符合条件的笔记")
					return nil
				}
				a.EstimatedTokens = q.EstimatedTokens
				id, err = createAnalysis(ctx, tx, owner, a, m, list)
			}
		}
		if err == nil {
			var report analysisReport
			detail := c.FullPath() == path+"/:id/report"
			report, err = readAnalysisReport(ctx, tx, id, owner, detail)
			if err == nil && detail {
				err = report.summarize(ctx, tx, false)
			}
			if err == nil {
				if err = tx.Commit(); err != nil {
					return err
				}
				if detail {
					c.JSON(200, response{Data: report})
				} else {
					c.JSON(200, response{Data: report.Job})
				}
				return nil
			}
		}
		var invalid diaryInputError
		if errors.Is(err, sql.ErrNoRows) {
			c.JSON(404, response{Code: 40401, Message: "任务或对话不存在"})
			return nil
		}
		if errors.As(err, &invalid) {
			badAccountInput(c, invalid.Error())
			return nil
		}
		return err
	}
	endpoint := accountEndpoint(db, secret, handle)
	router.POST(path+"/preview", endpoint)
	router.POST(path, endpoint)
	router.GET(path+"/:id", endpoint)
	router.GET(path+"/:id/report", endpoint)
	router.POST(path+"/:id/:action", endpoint)
}
