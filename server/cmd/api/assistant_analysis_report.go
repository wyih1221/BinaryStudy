package main

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
)

type analysisNote struct {
	ID        int64             `json:"id"`
	Title     string            `json:"title"`
	Version   string            `json:"version"`
	Changed   bool              `json:"changed"`
	Available bool              `json:"available"`
	Status    string            `json:"status"`
	Error     string            `json:"error"`
	Chunks    int               `json:"chunks"`
	Done      int               `json:"done"`
	Findings  []analysisFinding `json:"findings"`
}
type analysisGroup struct {
	Subject string  `json:"subject"`
	Summary string  `json:"summary"`
	NoteIDs []int64 `json:"noteIds"`
}
type analysisReport struct {
	Job     analysisJob     `json:"job"`
	Summary string          `json:"summary"`
	Groups  []analysisGroup `json:"groups"`
	Notes   []analysisNote  `json:"notes"`
}

func readAnalysisReport(ctx context.Context, tx *sql.Tx, id, owner int64, detail bool) (analysisReport, error) {
	j, err := getAnalysis(ctx, tx, id, owner, false)
	r := analysisReport{Groups: []analysisGroup{}, Notes: []analysisNote{}}
	if err != nil {
		return r, err
	}
	columns := "NULL,NULL"
	if detail {
		columns = "d.title,n.findings"
	}
	rows, err := tx.QueryContext(ctx, `SELECT n.note_id,n.version,n.original_version,n.state,n.failure,JSON_LENGTH(n.spans),n.done,`+analysisVersion+","+columns+
		` FROM assistant_analysis_note n JOIN assistant_analysis j ON j.id=n.job_id `+analysisSource+" WHERE n.job_id=? ORDER BY n.note_id", id)
	if err != nil {
		return r, err
	}
	defer rows.Close()
	var left int64
	for rows.Next() {
		var n analysisNote
		var original string
		var live, title sql.NullString
		var raw []byte
		if err = rows.Scan(&n.ID, &n.Version, &original, &n.Status, &n.Error, &n.Chunks, &n.Done, &live, &title, &raw); err != nil {
			return r, err
		}
		n.Title = title.String
		n.Available = live.Valid
		n.Changed = original != n.Version || n.Version != live.String
		n.Findings = []analysisFinding{}
		if !live.Valid {
			n.Status = "failed"
			n.Error = "原文已删除或无权限"
		} else if live.String != n.Version {
			n.Error = "原文版本已更新"
			n.Status = "failed"
			if j.Status == "running" || j.Status == "paused" {
				n.Status = "pending"
			}
		}
		j.Total++
		switch n.Status {
		case "processed", "cached":
			if n.Status == "processed" {
				j.Processed++
			} else {
				j.Cached++
			}
			if detail {
				if err = json.Unmarshal(raw, &n.Findings); err != nil {
					return r, err
				}
			}
		case "failed":
			j.Failed++
		case "pending":
			left += int64(max(1, n.Chunks-n.Done))
		}
		if detail {
			r.Notes = append(r.Notes, n)
		}
	}
	if err = rows.Err(); err != nil {
		return r, err
	}
	j.ETASeconds = -1
	if left == 0 {
		j.ETASeconds = 0
	} else if j.calls > 0 {
		j.ETASeconds = max(1, j.elapsed*left/(1000*j.calls*int64(j.parallelism)))
	}
	if j.Status == "completed" && j.Failed > 0 {
		j.Status = "partial"
	}
	r.Job = j
	return r, nil
}

// Cache only counts. Representative conclusions are drawn from live, version-checked evidence.
func (r *analysisReport) summarize(ctx context.Context, tx *sql.Tx, save bool) error {
	type source struct {
		ID      int64
		Version string
		Finding analysisFinding
	}
	bySubject := map[string][]source{}
	var subjects []string
	totals := map[string]int{}
	for _, n := range r.Notes {
		seen := map[analysisFinding]bool{}
		for _, f := range n.Findings {
			if seen[f] {
				continue
			}
			seen[f] = true
			if bySubject[f.Subject] == nil {
				subjects = append(subjects, f.Subject)
			}
			bySubject[f.Subject] = append(bySubject[f.Subject], source{n.ID, n.Version, f})
			totals[f.Kind]++
		}
	}
	j := r.Job
	r.Groups = []analysisGroup{}
	for _, s := range subjects {
		items := bySubject[s]
		g := analysisGroup{Subject: s}
		data, err := json.Marshal(items)
		if err != nil {
			return err
		}
		digest := fmt.Sprintf("%x", sha256.Sum256(append([]byte(j.cacheKey), data...)))
		for _, item := range items {
			if len(g.NoteIDs) == 0 || g.NoteIDs[len(g.NoteIDs)-1] != item.ID {
				g.NoteIDs = append(g.NoteIDs, item.ID)
			}
		}
		err = sql.ErrNoRows
		if !save || !j.Force {
			err = tx.QueryRowContext(ctx, "SELECT summary FROM assistant_analysis_group WHERE owner_id=? AND digest=?", j.owner, digest).Scan(&g.Summary)
		}
		if errors.Is(err, sql.ErrNoRows) {
			counts := map[string]int{}
			for _, item := range items {
				counts[item.Finding.Kind]++
			}
			g.Summary = fmt.Sprintf("%d 篇，知识点 %d，疑问 %d，错误 %d，已解决 %d，推断 %d", len(g.NoteIDs), counts["knowledge"], counts["question"], counts["error"], counts["resolved"], counts["inference"])
			if save {
				_, err = tx.ExecContext(ctx, "INSERT INTO assistant_analysis_group(owner_id,digest,summary) VALUES(?,?,?) ON DUPLICATE KEY UPDATE summary=?", j.owner, digest, g.Summary, g.Summary)
				if err != nil {
					return err
				}
			}
		} else if err != nil {
			return err
		}
		labels := map[string]string{"question": "疑问", "error": "错误", "resolved": "已解决", "inference": "模型推断", "knowledge": "知识点"}
		for _, item := range items {
			if label, ok := labels[item.Finding.Kind]; ok {
				g.Summary += fmt.Sprintf("\n%s示例（#%d）%s", label, item.ID, item.Finding.Summary)
				delete(labels, item.Finding.Kind)
			}
		}
		r.Groups = append(r.Groups, g)
	}
	if len(subjects) == 0 {
		r.Summary = "暂无可核对的完整笔记。"
		return nil
	}
	r.Summary = fmt.Sprintf("已覆盖 %d/%d 篇，涉及%s。共提取 %d 条知识点、%d 条疑问、%d 条错误记录、%d 条已解决记录，另有 %d 条模型推断。", j.Processed+j.Cached, j.Total, strings.Join(subjects, "、"), totals["knowledge"], totals["question"], totals["error"], totals["resolved"], totals["inference"])
	return nil
}
