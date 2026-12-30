package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"log"
	"time"
)

// One dispatcher across replicas. Connection loss releases the lock after a restart.
func scheduleAnalyses(db *sql.DB, key []byte) {
	ctx := context.Background()
	for {
		err := dispatchAnalysis(ctx, db, key)
		if err != nil && err.Error() == "sql: database is closed" {
			return
		}
		if err != nil {
			if !errors.Is(err, sql.ErrNoRows) {
				log.Printf("note analysis: %v", err)
			}
			time.Sleep(time.Second)
		}
	}
}
func dispatchAnalysis(ctx context.Context, db *sql.DB, key []byte) error {
	conn, err := db.Conn(ctx)
	if err != nil {
		return err
	}
	defer conn.Close()
	var acquired int
	if err = conn.QueryRowContext(ctx, "SELECT GET_LOCK(CONCAT(DATABASE(),':analysis'),0)").Scan(&acquired); err != nil {
		return err
	}
	if acquired != 1 {
		return sql.ErrNoRows
	}
	defer conn.ExecContext(ctx, "SELECT RELEASE_LOCK(CONCAT(DATABASE(),':analysis'))")
	var id int64
	err = conn.QueryRowContext(ctx, "SELECT id FROM assistant_analysis WHERE state IN ('running','summarizing') AND next_run<=UTC_TIMESTAMP(3) ORDER BY next_run,id LIMIT 1").Scan(&id)
	if err != nil {
		return err
	}
	return runAnalysisBatch(ctx, db, key, id, requestNoteAnalysis)
}

type analysisChunk struct {
	id                            int64
	version, live, title, text    string
	spans                         [][2]int
	done, retries, in, out, start int
}
type analyzeChunk func(context.Context, *resolvedAIModel, string, string, string, int) analysisResult

func runAnalysisBatch(ctx context.Context, db *sql.DB, key []byte, id int64, analyze analyzeChunk) error {
	tx, err := db.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var owner int64
	if err = tx.QueryRowContext(ctx, "SELECT owner_id FROM assistant_analysis WHERE id=?", id).Scan(&owner); err != nil {
		return err
	}
	j, err := getAnalysis(ctx, tx, id, owner, true)
	if err != nil {
		return err
	}
	if j.Status != "running" && j.Status != "summarizing" {
		return nil
	}
	finish := func(state, reason string) error {
		_, e := tx.ExecContext(ctx, `UPDATE assistant_analysis SET state=?,reason=?,next_run=GREATEST(UTC_TIMESTAMP(3),
 COALESCE((SELECT MIN(ready_at) FROM assistant_analysis_note WHERE job_id=? AND state='pending'),UTC_TIMESTAMP(3))) WHERE id=?`, state, reason, id, id)
		if e != nil {
			return e
		}
		return tx.Commit()
	}
	// An interrupted request may have been billed. Retain a conservative estimate before replaying.
	var orphanIn, orphanOut int64
	if err = tx.QueryRowContext(ctx, "SELECT COALESCE(SUM(reserved_in),0),COALESCE(SUM(reserved_out),0) FROM assistant_analysis_note WHERE job_id=?", id).Scan(&orphanIn, &orphanOut); err != nil {
		return err
	}
	if orphanIn > 0 {
		if _, err = tx.ExecContext(ctx, "UPDATE assistant_analysis SET input_tokens=input_tokens+?,output_tokens=output_tokens+?,estimated=1 WHERE id=?", orphanIn, orphanOut, id); err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, "UPDATE assistant_analysis_note SET reserved_in=0,reserved_out=0 WHERE job_id=? AND reserved_in>0", id); err != nil {
			return err
		}
		j.InputTokens += orphanIn
		j.OutputTokens += orphanOut
	}

	rows, err := tx.QueryContext(ctx, `SELECT n.note_id,n.version,n.spans,n.done,n.retries,COALESCE(d.title,''),COALESCE(d.body,''),COALESCE(`+analysisVersion+`,'')
 FROM assistant_analysis_note n JOIN assistant_analysis j ON j.id=n.job_id `+analysisSource+` WHERE n.job_id=? AND n.state='pending' AND n.ready_at<=UTC_TIMESTAMP(3) ORDER BY n.ready_at,n.note_id LIMIT ?`, id, j.parallelism)
	if err != nil {
		return err
	}
	defer rows.Close()
	var pending []analysisChunk
	for rows.Next() {
		var c analysisChunk
		var spans []byte
		if err = rows.Scan(&c.id, &c.version, &spans, &c.done, &c.retries, &c.title, &c.text, &c.live); err != nil {
			return err
		}
		if err = json.Unmarshal(spans, &c.spans); err != nil {
			return err
		}
		pending = append(pending, c)
	}
	if err = rows.Err(); err != nil {
		return err
	}
	if len(pending) == 0 {
		// Revisit changed sources, including previous cache hits, before sealing a report.
		_, err = tx.ExecContext(ctx, `UPDATE assistant_analysis_note n JOIN assistant_analysis j ON j.id=n.job_id `+analysisSource+
			`SET n.state='pending',n.ready_at=UTC_TIMESTAMP(3) WHERE n.job_id=? AND n.state IN ('processed','cached') AND (d.id IS NULL OR n.version<>`+analysisVersion+")", id)
		if err != nil {
			return err
		}
		var count int
		if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM assistant_analysis_note WHERE job_id=? AND state='pending'", id).Scan(&count); err != nil {
			return err
		}
		if count > 0 {
			return finish("running", "")
		}
		if j.Status != "summarizing" {
			return finish("summarizing", "")
		}
		r, e := readAnalysisReport(ctx, tx, id, owner, true)
		if e != nil {
			return e
		}
		if e = r.summarize(ctx, tx, true); e != nil {
			return e
		}
		if r.Job.Failed > 0 {
			return finish("partial", "部分笔记未能完成，请查看缺口")
		}
		return finish("completed", "")
	}

	m := resolvedAIModel{aiModelConfig: aiModelConfig{ID: j.Model}}
	modelID, _ := parseCustomAIModelID(j.Model)
	var enc []byte
	err = tx.QueryRowContext(ctx, `SELECT m.model_id,m.base_url,m.context_window,m.max_output_tokens,m.api_key_enc FROM user_ai_model m JOIN `+userTable+` u ON u.id=m.user_id AND u.deleted_at IS NULL WHERE m.user_id=? AND m.id=? AND m.enabled=1`, owner, modelID).Scan(&m.ModelID, &m.BaseURL, &m.ContextWindow, &m.MaxOutputTokens, &enc)
	if errors.Is(err, sql.ErrNoRows) {
		return finish("paused", "账号或模型不可用")
	}
	if err != nil {
		return err
	}
	m.MaxOutputTokens = normalizeAIOutput(m.MaxOutputTokens)
	m.apiKey, err = decryptAIKey(key, enc)
	if err != nil || analysisKey(j.Goal, &m) != j.cacheKey {
		return finish("paused", "模型配置已变化，请恢复原配置或新建任务")
	}
	var batch []analysisChunk
	for _, c := range pending {
		text := analysisText(c.title, c.text)
		if c.live != "" && c.version != c.live {
			c.spans = analysisRanges(text, m.ContextWindow, m.MaxOutputTokens)
			c.version, c.done, c.retries = c.live, 0, 0
			raw, e := json.Marshal(c.spans)
			if e != nil {
				return e
			}
			_, err = tx.ExecContext(ctx, "UPDATE assistant_analysis_note SET version=?,done=0,retries=0,spans=?,findings=JSON_ARRAY(),failure='' WHERE job_id=? AND note_id=?", c.live, string(raw), id, c.id)
			if err != nil {
				return err
			}
		}
		if c.live == "" || c.done >= len(c.spans) {
			reason := "笔记为空或模型上下文不足"
			if c.live == "" {
				reason = "原文已删除或无权限"
			}
			_, err = tx.ExecContext(ctx, "UPDATE assistant_analysis_note SET state='failed',failure=?,findings=JSON_ARRAY(),done=0 WHERE job_id=? AND note_id=?", reason, id, c.id)
			if err != nil {
				return err
			}
			continue
		}
		span := c.spans[c.done]
		c.start = span[0]
		c.text = string([]rune(text)[span[0]:span[1]])
		c.in, c.out = analysisReserve(j.Goal, c.title, c.text, m.MaxOutputTokens)
		j.InputTokens += int64(c.in)
		j.OutputTokens += int64(c.out)
		if j.TokenBudget > 0 && j.InputTokens+j.OutputTokens > j.TokenBudget || j.CostBudget > 0 && j.cost(j.InputTokens, j.OutputTokens) > j.CostBudget {
			if len(batch) == 0 {
				return finish("paused", "剩余预算不足以执行下一分块，请调整预算")
			}
			break
		}
		_, err = tx.ExecContext(ctx, "UPDATE assistant_analysis_note SET reserved_in=?,reserved_out=? WHERE job_id=? AND note_id=?", c.in, c.out, id, c.id)
		if err != nil {
			return err
		}
		batch = append(batch, c)
	}
	if err = finish("running", ""); err != nil {
		return err
	}
	results := make(chan error, len(batch))
	for _, c := range batch {
		go func() {
			var allowed bool
			e := db.QueryRowContext(ctx, `SELECT j.state='running' AND n.state='pending' AND d.id IS NOT NULL AND n.version=`+analysisVersion+
				` FROM assistant_analysis_note n JOIN assistant_analysis j ON j.id=n.job_id `+analysisSource+" WHERE n.job_id=? AND n.note_id=?", id, c.id).Scan(&allowed)
			if e != nil {
				results <- e
				return
			}
			start := time.Now()
			var result analysisResult
			if allowed {
				result = analyze(ctx, &m, j.Goal, c.title, c.text, c.start)
			}
			results <- saveAnalysisChunk(ctx, db, id, c, result, allowed, time.Since(start))
		}()
	}
	for range batch {
		err = errors.Join(err, <-results)
	}
	return err
}

func saveAnalysisChunk(ctx context.Context, db *sql.DB, id int64, c analysisChunk, r analysisResult, sent bool, elapsed time.Duration) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var state string
	if err = tx.QueryRowContext(ctx, "SELECT state FROM assistant_analysis WHERE id=? FOR UPDATE", id).Scan(&state); err != nil {
		return err
	}
	res, err := tx.ExecContext(ctx, `UPDATE assistant_analysis_note SET reserved_in=0,reserved_out=0
		WHERE job_id=? AND note_id=? AND version=? AND reserved_in>0 AND ((done=? AND retries=?) OR state='failed')`, id, c.id, c.version, c.done, c.retries)
	if err != nil {
		return err
	}
	affected, err := res.RowsAffected()
	if err != nil || affected == 0 {
		return err
	}
	if !sent {
		return tx.Commit()
	}
	if r.InputTokens == 0 && r.OutputTokens == 0 && r.Retryable && !r.Estimated {
		r.InputTokens = c.in
		r.OutputTokens = c.out
		r.Estimated = true
	}
	_, err = tx.ExecContext(ctx, `UPDATE assistant_analysis SET input_tokens=input_tokens+?,output_tokens=output_tokens+?,reasoning_tokens=reasoning_tokens+?,estimated=estimated OR ?,elapsed_ms=elapsed_ms+?,calls=calls+1,parallelism=GREATEST(1,parallelism-?) WHERE id=?`, r.InputTokens, r.OutputTokens, r.ReasoningTokens, r.Estimated, elapsed.Milliseconds(), r.Retryable, id)
	if err != nil {
		return err
	}
	if state == "cancelled" {
		return tx.Commit()
	}
	if r.Error != "" {
		next := "failed"
		if r.Retryable && c.retries < 3 {
			next = "pending"
		}
		_, err = tx.ExecContext(ctx, `UPDATE assistant_analysis_note SET state=?,failure=?,retries=retries+1,ready_at=TIMESTAMPADD(SECOND,?,UTC_TIMESTAMP(3)) WHERE job_id=? AND note_id=? AND state='pending' AND done=?`, next, r.Error, 1<<c.retries, id, c.id, c.done)
	} else {
		raw, e := json.Marshal(r.Findings)
		if e != nil {
			return e
		}
		_, err = tx.ExecContext(ctx, `UPDATE assistant_analysis_note SET state=IF(done+1=JSON_LENGTH(spans),'processed','pending'),done=done+1,findings=JSON_MERGE_PRESERVE(findings,?),failure='',retries=0,ready_at=UTC_TIMESTAMP(3) WHERE job_id=? AND note_id=? AND state='pending' AND done=?`, string(raw), id, c.id, c.done)
	}
	if err != nil {
		return err
	}
	return tx.Commit()
}
