package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"io"
	"net/http"
)

func queryAssistantClass(ctx context.Context, db *sql.DB, owner int64, body io.ReadCloser) (any, error) {
	var input struct {
		Operation string `json:"operation"`
		ClassID   int64  `json:"class_id"`
		Keyword   string `json:"keyword"`
		Page      *int   `json:"page"`
	}
	decoder := json.NewDecoder(http.MaxBytesReader(nil, body, 4096))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&input) != nil || decoder.Decode(new(any)) != io.EOF {
		return nil, invalidStudy("请检查班级查询参数")
	}
	auditAssistantOperation(ctx, input.Operation, "mine", "detail", "pending_requests")
	if event := assistantAuditFromContext(ctx); event != nil && input.Operation != "mine" {
		event.targetID("class", input.ClassID, "")
	}
	if (input.Operation == "detail" || input.Operation == "pending_requests") && input.ClassID < 1 {
		return nil, invalidStudy("请选择有效班级")
	}
	tx, err := db.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted, ReadOnly: true})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	switch input.Operation {
	case "mine":
		page := 1
		if input.Page != nil {
			page = *input.Page
		}
		return searchStudyClasses(ctx, tx, owner, input.Keyword, page, true)
	case "detail":
		return studyClassDetail(ctx, tx, input.ClassID, owner)
	case "pending_requests":
		return pendingStudyRequests(ctx, tx, input.ClassID, owner)
	default:
		return nil, invalidStudy("未知班级查询操作")
	}
}
