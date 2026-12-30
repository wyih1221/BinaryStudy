package main

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
)

var attachmentID = regexp.MustCompile("^[0-9a-f]{32}$")
var attachmentAction = regexp.MustCompile("创建|新建|生成|组卷|出题|保存|写入|存为|记下|新增|添加|更新|修改|编辑|删除|移除|导入|导出|安排|加入|启动|开始|暂停|结束|抽签")

func assistantAttachmentRoutes(router *gin.Engine, db *sql.DB, secret []byte) {
	const path = "/api/assistant/attachments"
	router.POST(path, accountEndpoint(db, secret, func(c *gin.Context, ctx context.Context, owner, _ int64) error {
		name := strings.TrimSpace(c.Query("name"))
		if name == "" || !utf8.ValidString(name) || utf8.RuneCountInString(name) > 200 || strings.ContainsAny(name, "/\\\x00\r\n") {
			badAccountInput(c, "请使用 1 至 200 个字符的文件名，不要包含路径")
			return nil
		}
		controller := http.NewResponseController(c.Writer)
		if deadline, ok := ctx.Deadline(); ok {
			if err := controller.SetReadDeadline(deadline); err != nil && !errors.Is(err, http.ErrNotSupported) {
				return err
			}
		}
		// Read through the boundary so proxies can deliver the validation response
		// even when the last bytes of the upload are still in flight.
		data, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, assistantFileMaxBytes))
		if err == nil {
			_ = controller.SetReadDeadline(time.Time{})
		} else {
			// Do not wait for a timed-out client to finish sending its body.
			c.Header("Connection", "close")
		}
		if c.Request.ContentLength > assistantFileMaxBytes {
			badAccountInput(c, fmt.Sprintf("文件为 %d 字节，超过 5 MiB 上限，请拆分后上传", c.Request.ContentLength))
			return nil
		}
		if err != nil {
			badAccountInput(c, "文件读取失败、超时或超过 5 MiB，请检查后重试或拆分上传")
			return nil
		}
		body, err := parseAssistantFile(ctx, name, data)
		if err != nil {
			badAccountInput(c, err.Error())
			return nil
		}
		var id [16]byte
		rand.Read(id[:])
		ref := assistantReference{Kind: "file", ID: hex.EncodeToString(id[:]), Title: name, Chars: utf8.RuneCountInString(body), Status: "ready"}
		// A draft has a day to be sent. Saved messages pin their immutable uploads.
		if _, err = db.ExecContext(ctx, `DELETE FROM assistant_attachment WHERE owner_id=? AND created_at<UTC_TIMESTAMP(3)-INTERVAL 1 DAY
 AND NOT EXISTS (SELECT 1 FROM assistant_message_attachment WHERE attachment_id=assistant_attachment.id) LIMIT 100`, owner); err != nil {
			return err
		}
		if _, err = db.ExecContext(ctx, `INSERT INTO assistant_attachment(id,owner_id,title,body,chars,status,created_at)
 VALUES(?,?,?,?,?,?,UTC_TIMESTAMP(3))`, ref.ID, owner, name, body, ref.Chars, ref.Status); err != nil {
			return err
		}
		c.JSON(http.StatusOK, response{Data: ref})
		return nil
	}))
	router.GET(path+"/:id", accountEndpoint(db, secret, func(c *gin.Context, ctx context.Context, owner, _ int64) error {
		ref, err := loadAttachment(ctx, db, owner, c.Param("id"), true)
		if errors.Is(err, sql.ErrNoRows) {
			c.JSON(http.StatusNotFound, response{Code: 40401, Message: "附件不存在或无权访问"})
			return nil
		}
		if err != nil {
			return err
		}
		c.Header("Cache-Control", "private, no-store")
		c.JSON(http.StatusOK, response{Data: ref})
		return nil
	}))
}

func loadAttachment(ctx context.Context, db *sql.DB, owner int64, id string, preview bool) (assistantReference, error) {
	ref := assistantReference{Kind: "file", ID: id}
	if !attachmentID.MatchString(id) {
		return ref, sql.ErrNoRows
	}
	err := db.QueryRowContext(ctx, `SELECT title,chars,status,IF(?,body,'') FROM assistant_attachment
 WHERE owner_id=? AND id=? AND status='ready'`, preview, owner, id).Scan(&ref.Title, &ref.Chars, &ref.Status, &ref.Content)
	return ref, err
}

type attachmentQuery struct {
	ID     string `json:"id"`
	Offset int    `json:"offset"`
	Limit  int    `json:"limit"`
	Query  string `json:"query"`
}

type attachmentPart struct {
	ID    string `json:"id"`
	Start int    `json:"start"`
	End   int    `json:"end"`
	Total int    `json:"total"`
	Text  string `json:"text"`
	*attachmentHit
}

type attachmentHit struct {
	Found      bool `json:"found"`
	MatchStart int  `json:"matchStart"`
	MatchEnd   int  `json:"matchEnd"`
}

func (g *assistantNoteGrant) readAttachment(ctx context.Context, db *sql.DB, q attachmentQuery) (attachmentPart, error) {
	ref, ok := g.attachments[q.ID]
	var part attachmentPart
	if !ok {
		return part, sql.ErrNoRows
	}
	termSize := utf8.RuneCountInString(q.Query)
	if q.Offset < 0 || q.Offset >= ref.Chars || q.Limit < 1 || q.Limit > 8000 || termSize > min(q.Limit, 128) {
		return part, diaryInputError("附件位置或读取长度无效")
	}
	start := q.Offset
	part.ID, part.Total = q.ID, ref.Chars
	if q.Query != "" {
		var pos int
		err := db.QueryRowContext(ctx, "SELECT LOCATE(?,body COLLATE utf8mb4_bin,?) FROM assistant_attachment WHERE owner_id=? AND id=?", q.Query, start+1, g.owner, q.ID).Scan(&pos)
		if err != nil {
			return part, err
		}
		if pos == 0 {
			return part, nil
		}
		start = pos - 1
		part.attachmentHit = &attachmentHit{Found: true, MatchStart: start, MatchEnd: start + termSize}
	}
	var text string
	err := db.QueryRowContext(ctx, "SELECT SUBSTRING(body,?,?) FROM assistant_attachment WHERE owner_id=? AND id=?", start+1, q.Limit, g.owner, q.ID).Scan(&text)
	if err != nil {
		return part, err
	}
	// Keep complete paragraphs/rows where possible. The next range starts at end.
	if start+q.Limit < ref.Chars {
		if i := strings.LastIndexByte(text, '\n'); i >= 0 && i >= len(text)/2 && i+1 >= len(q.Query) {
			text = text[:i+1]
		}
	}
	part.Start, part.End, part.Text = start, start+utf8.RuneCountInString(text), text
	return part, nil
}

func attachmentReader(db *sql.DB) func(context.Context, *assistantNoteGrant, *http.Request) (any, error) {
	return func(ctx context.Context, g *assistantNoteGrant, r *http.Request) (any, error) {
		var q attachmentQuery
		d := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 4096))
		d.DisallowUnknownFields()
		if d.Decode(&q) != nil || d.Decode(new(any)) != io.EOF {
			return nil, diaryInputError("附件参数无效")
		}
		operation := "read"
		if q.Query != "" {
			operation = "search"
		}
		auditAssistantOperation(ctx, operation, "read", "search")
		part, err := g.readAttachment(ctx, db, q)
		if err == nil && q.Query != "" && part.attachmentHit == nil {
			return map[string]any{"id": part.ID, "total": part.Total, "found": false}, nil
		}
		return part, err
	}
}
