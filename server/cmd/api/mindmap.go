package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
)

type mindMapSummary struct {
	ID         int64     `json:"id"`
	IsOfficial bool      `json:"isOfficial"`
	Subject    string    `json:"subject"`
	Chapter    string    `json:"chapter"`
	Title      string    `json:"title"`
	Tags       []string  `json:"tags"`
	NodeCount  int       `json:"nodeCount"`
	UpdatedAt  time.Time `json:"updatedAt"`
}

type mindMapDetail struct {
	ID         int64     `json:"id"`
	IsOfficial bool      `json:"isOfficial"`
	Subject    string    `json:"subject"`
	Chapter    string    `json:"chapter"`
	Title      string    `json:"title"`
	Tags       []string  `json:"tags"`
	Data       string    `json:"data"`
	CreatedAt  time.Time `json:"createdAt"`
	UpdatedAt  time.Time `json:"updatedAt"`
}

type mindMapInput struct {
	ExpectedUpdatedAt *time.Time `json:"expectedUpdatedAt"`
	Title             string     `json:"title"`
	Subject           string     `json:"subject"`
	Chapter           string     `json:"chapter"`
	Tags              []string   `json:"tags"`
	Data              string     `json:"data"`
	SourceID          int64      `json:"sourceId"`
}

type mindMapInputError string

func (err mindMapInputError) Error() string { return string(err) }

type mindMapForbiddenError string

func (err mindMapForbiddenError) Error() string { return string(err) }

var (
	mindMapSeedMu   sync.Mutex
	mindMapSeedDone bool
)

func mindMapRoutes(router *gin.Engine, db *sql.DB, secret []byte) {
	router.GET("/api/mind-maps", mindMapEndpoint(db, secret, http.StatusOK, mindMapList))
	router.GET("/api/mind-maps/:id", mindMapEndpoint(db, secret, http.StatusOK, mindMapGet))
	router.POST("/api/mind-maps", auditAssistantBusinessWrite("mindmap", "create", mindMapEndpoint(db, secret, http.StatusCreated, mindMapCreate)))
	router.PUT("/api/mind-maps/:id", auditAssistantBusinessWrite("mindmap", "update", mindMapEndpoint(db, secret, http.StatusOK, mindMapUpdate)))
	router.DELETE("/api/mind-maps/:id", auditAssistantBusinessWrite("mindmap", "delete", mindMapEndpoint(db, secret, http.StatusOK, mindMapDelete)))
}

func mindMapEndpoint(db *sql.DB, secret []byte, status int, action diaryAction) gin.HandlerFunc {
	return func(c *gin.Context) {
		owner, version, ok := authenticate(c, secret)
		if !ok {
			unauthorized(c)
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 8*time.Second)
		defer cancel()
		var active int
		err := db.QueryRowContext(ctx, "SELECT 1 FROM "+userTable+" WHERE id=? AND session_version=? AND deleted_at IS NULL", owner, version).Scan(&active)
		if err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				unauthorized(c)
			} else {
				mindMapFailure(c, err)
			}
			return
		}
		data, err := action(c, ctx, db, owner)
		if err != nil {
			mindMapFailure(c, err)
			return
		}
		if c.Writer.Written() {
			return
		}
		c.JSON(status, response{Data: data})
	}
}

func mindMapFailure(c *gin.Context, err error) {
	var inputErr mindMapInputError
	var forbiddenErr mindMapForbiddenError
	switch {
	case errors.As(err, &inputErr):
		c.JSON(http.StatusBadRequest, response{Code: 40001, Message: inputErr.Error()})
	case errors.As(err, &forbiddenErr):
		c.JSON(http.StatusForbidden, response{Code: 40301, Message: forbiddenErr.Error()})
	case errors.Is(err, sql.ErrNoRows):
		c.JSON(http.StatusNotFound, response{Code: 40401, Message: "思维导图不存在"})
	default:
		log.Printf("mindmap error: %v", err)
		c.JSON(http.StatusInternalServerError, response{Code: 50001, Message: "思维导图操作失败，请稍后重试"})
	}
}

func ensureOfficialMindMaps(ctx context.Context, db *sql.DB) error {
	mindMapSeedMu.Lock()
	defer mindMapSeedMu.Unlock()
	if mindMapSeedDone {
		return nil
	}

	const stmt = `INSERT INTO mind_map (owner_id,is_official,official_key,subject,chapter,title,tags,sort_order,data,created_at,updated_at)
VALUES (NULL,1,?,?,?,?,?,?,?,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))
ON DUPLICATE KEY UPDATE subject=VALUES(subject),chapter=VALUES(chapter),title=VALUES(title),tags=VALUES(tags),sort_order=VALUES(sort_order),data=VALUES(data)`

	for _, item := range officialMindMaps {
		tagsJSON, err := json.Marshal(item.Tags)
		if err != nil {
			return err
		}
		if _, err := db.ExecContext(ctx, stmt, item.Key, item.Subject, item.Chapter, item.Title, tagsJSON, item.SortOrder, item.Data); err != nil {
			return err
		}
	}
	mindMapSeedDone = true
	return nil
}

func validateMindMapData(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", mindMapInputError("导图内容不能为空")
	}
	if len(trimmed) > 2<<20 {
		return "", mindMapInputError("导图内容过大")
	}
	var doc mindElixirDoc
	if err := json.Unmarshal([]byte(trimmed), &doc); err != nil || strings.TrimSpace(doc.NodeData.ID) == "" || strings.TrimSpace(doc.NodeData.Topic) == "" {
		return "", mindMapInputError("导图数据格式不正确")
	}
	return trimmed, nil
}

func validateMindMapMeta(title, subject, chapter string) (string, string, string, error) {
	t := strings.TrimSpace(title)
	if t == "" {
		return "", "", "", mindMapInputError("请填写导图标题")
	}
	if utf8.RuneCountInString(t) > 100 {
		return "", "", "", mindMapInputError("导图标题最多 100 个字")
	}
	s := strings.TrimSpace(subject)
	if s == "" {
		s = "自定义"
	}
	if utf8.RuneCountInString(s) > 40 {
		return "", "", "", mindMapInputError("科目名称最多 40 个字")
	}
	ch := strings.TrimSpace(chapter)
	if utf8.RuneCountInString(ch) > 64 {
		return "", "", "", mindMapInputError("章节名称最多 64 个字")
	}
	return t, s, ch, nil
}

func validateMindMapTags(raw []string) ([]string, error) {
	tags := make([]string, 0, len(raw))
	seen := make(map[string]bool, len(raw))
	for _, tag := range raw {
		tag = strings.TrimSpace(strings.TrimPrefix(tag, "#"))
		if tag == "" {
			continue
		}
		if utf8.RuneCountInString(tag) > 30 {
			return nil, mindMapInputError("单个标签最多 30 个字")
		}
		if !seen[tag] {
			seen[tag] = true
			tags = append(tags, tag)
		}
	}
	if len(tags) > 20 {
		return nil, mindMapInputError("标签最多 20 个")
	}
	return tags, nil
}

func unmarshalMindMapTags(raw []byte) []string {
	if len(raw) == 0 {
		return []string{}
	}
	var tags []string
	if err := json.Unmarshal(raw, &tags); err != nil || tags == nil {
		return []string{}
	}
	return tags
}

func defaultMindMapData(title string) string {
	return mmBuild("root", title)
}

func parseMindMapID(c *gin.Context) (int64, error) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		return 0, sql.ErrNoRows
	}
	return id, nil
}

func readMindMapDetail(ctx context.Context, db *sql.DB, owner, id int64) (mindMapDetail, error) {
	var item mindMapDetail
	var tagsRaw []byte
	err := db.QueryRowContext(ctx,
		"SELECT id,is_official,subject,chapter,title,tags,data,created_at,updated_at FROM mind_map WHERE id=? AND (is_official=1 OR owner_id=?)",
		id, owner,
	).Scan(&item.ID, &item.IsOfficial, &item.Subject, &item.Chapter, &item.Title, &tagsRaw, &item.Data, &item.CreatedAt, &item.UpdatedAt)
	if err != nil {
		return mindMapDetail{}, err
	}
	item.Tags = unmarshalMindMapTags(tagsRaw)
	item.CreatedAt = item.CreatedAt.UTC()
	item.UpdatedAt = item.UpdatedAt.UTC()
	return item, nil
}

func mindMapList(c *gin.Context, ctx context.Context, db *sql.DB, owner int64) (any, error) {
	if err := ensureOfficialMindMaps(ctx, db); err != nil {
		return nil, err
	}
	scope := strings.TrimSpace(c.DefaultQuery("scope", "all"))
	where := " WHERE "
	args := []any{}
	switch scope {
	case "all":
		where += "(is_official=1 OR owner_id=?)"
		args = append(args, owner)
	case "official":
		where += "is_official=1"
	case "mine":
		where += "is_official=0 AND owner_id=?"
		args = append(args, owner)
	default:
		return nil, mindMapInputError("筛选范围不对")
	}

	if subject := strings.TrimSpace(c.Query("subject")); subject != "" {
		where += " AND subject=?"
		args = append(args, subject)
	}
	if keyword := strings.TrimSpace(strings.TrimPrefix(c.Query("keyword"), "#")); keyword != "" {
		where += " AND (INSTR(title, ?)>0 OR INSTR(chapter, ?)>0 OR INSTR(subject, ?)>0 OR INSTR(CAST(tags AS CHAR), ?)>0)"
		args = append(args, keyword, keyword, keyword, keyword)
	}

	rows, err := db.QueryContext(ctx,
		"SELECT id,is_official,subject,chapter,title,tags,data,updated_at FROM mind_map"+where+" ORDER BY is_official ASC, sort_order ASC, updated_at DESC, id DESC LIMIT 200",
		args...,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]mindMapSummary, 0, 32)
	for rows.Next() {
		var item mindMapSummary
		var tagsRaw []byte
		var rawData string
		if err := rows.Scan(&item.ID, &item.IsOfficial, &item.Subject, &item.Chapter, &item.Title, &tagsRaw, &rawData, &item.UpdatedAt); err != nil {
			return nil, err
		}
		item.Tags = unmarshalMindMapTags(tagsRaw)
		item.NodeCount = countMindMapNodes(rawData)
		item.UpdatedAt = item.UpdatedAt.UTC()
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	return gin.H{"items": items}, nil
}

func mindMapGet(c *gin.Context, ctx context.Context, db *sql.DB, owner int64) (any, error) {
	if err := ensureOfficialMindMaps(ctx, db); err != nil {
		return nil, err
	}
	id, err := parseMindMapID(c)
	if err != nil {
		return nil, err
	}
	item, err := readMindMapDetail(ctx, db, owner, id)
	if err != nil {
		return nil, err
	}
	return gin.H{"item": item}, nil
}

func mindMapCreate(c *gin.Context, ctx context.Context, db *sql.DB, owner int64) (any, error) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 2<<20)
	var input mindMapInput
	if err := c.ShouldBindJSON(&input); err != nil {
		return nil, mindMapInputError("请检查提交内容")
	}

	title, subject, chapter, err := validateMindMapMeta(input.Title, input.Subject, input.Chapter)
	if err != nil {
		return nil, err
	}

	tags, err := validateMindMapTags(input.Tags)
	if err != nil {
		return nil, err
	}

	data := strings.TrimSpace(input.Data)
	if data == "" && input.SourceID > 0 {
		src, err := readMindMapDetail(ctx, db, owner, input.SourceID)
		if err != nil {
			return nil, err
		}
		data = src.Data
		if input.Tags == nil {
			tags = src.Tags
		}
	}
	if data == "" {
		data = defaultMindMapData(title)
	} else {
		data, err = validateMindMapData(data)
		if err != nil {
			return nil, err
		}
	}

	id, err := insertPersonalMindMap(ctx, db, owner, title, subject, chapter, tags, data)
	if err != nil {
		return nil, err
	}
	if event := assistantAuditFromContext(ctx); event != nil {
		event.targetID("mindmap", id, "applied")
	}
	item, err := readMindMapDetail(ctx, db, owner, id)
	if err != nil {
		return nil, err
	}
	return gin.H{"item": item}, nil
}

func insertPersonalMindMap(ctx context.Context, db diaryWriter, owner int64, title, subject, chapter string, tags []string, data string) (int64, error) {
	tagsJSON, err := json.Marshal(tags)
	if err != nil {
		return 0, err
	}
	result, err := db.ExecContext(ctx,
		"INSERT INTO mind_map (owner_id,is_official,official_key,subject,chapter,title,tags,sort_order,data,created_at,updated_at) VALUES (?,0,NULL,?,?,?,?,0,?,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))",
		owner, subject, chapter, title, tagsJSON, data,
	)
	if err != nil {
		return 0, err
	}
	return result.LastInsertId()
}

func mindMapUpdate(c *gin.Context, ctx context.Context, db *sql.DB, owner int64) (any, error) {
	id, err := parseMindMapID(c)
	if err != nil {
		return nil, err
	}

	var isOfficial bool
	var mapOwner sql.NullInt64
	err = db.QueryRowContext(ctx, "SELECT is_official,owner_id FROM mind_map WHERE id=?", id).Scan(&isOfficial, &mapOwner)
	if err != nil {
		return nil, err
	}
	if isOfficial {
		return nil, mindMapForbiddenError("官方 408 导图不可修改，可复制为我的导图后编辑")
	}
	if !mapOwner.Valid || mapOwner.Int64 != owner {
		return nil, sql.ErrNoRows
	}

	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 2<<20)
	var input mindMapInput
	if err := c.ShouldBindJSON(&input); err != nil {
		return nil, mindMapInputError("请检查提交内容")
	}
	title, subject, chapter, err := validateMindMapMeta(input.Title, input.Subject, input.Chapter)
	if err != nil {
		return nil, err
	}
	tags, err := validateMindMapTags(input.Tags)
	if err != nil {
		return nil, err
	}
	data, err := validateMindMapData(input.Data)
	if err != nil {
		return nil, err
	}

	tagsJSON, err := json.Marshal(tags)
	if err != nil {
		return nil, err
	}
	query := "UPDATE mind_map SET title=?,subject=?,chapter=?,tags=?,data=?,updated_at=GREATEST(UTC_TIMESTAMP(3),TIMESTAMPADD(MICROSECOND,1000,updated_at)) WHERE id=? AND owner_id=? AND is_official=0"
	args := []any{title, subject, chapter, tagsJSON, data, id, owner}
	if input.ExpectedUpdatedAt != nil {
		query += " AND updated_at=?"
		args = append(args, input.ExpectedUpdatedAt.UTC())
	}
	res, err := db.ExecContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return nil, err
	}
	if n != 1 {
		return nil, mindMapInputError("导图已变化，请刷新后重新选择节点")
	}

	item, err := readMindMapDetail(ctx, db, owner, id)
	if err != nil {
		return nil, err
	}
	return gin.H{"item": item}, nil
}

func mindMapDelete(c *gin.Context, ctx context.Context, db *sql.DB, owner int64) (any, error) {
	id, err := parseMindMapID(c)
	if err != nil {
		return nil, err
	}

	var isOfficial bool
	var mapOwner sql.NullInt64
	err = db.QueryRowContext(ctx, "SELECT is_official,owner_id FROM mind_map WHERE id=?", id).Scan(&isOfficial, &mapOwner)
	if err != nil {
		return nil, err
	}
	if isOfficial {
		return nil, mindMapForbiddenError("官方 408 导图不可删除")
	}
	if !mapOwner.Valid || mapOwner.Int64 != owner {
		return nil, sql.ErrNoRows
	}

	query := "DELETE FROM mind_map WHERE id=? AND owner_id=? AND is_official=0"
	args := []any{id, owner}
	expected, provided := c.GetQuery("expectedUpdatedAt")
	if provided {
		stamp, err := time.Parse(time.RFC3339Nano, expected)
		if err != nil {
			return nil, mindMapInputError("无法确认导图版本")
		}
		query += " AND updated_at=?"
		args = append(args, stamp.UTC())
	}
	result, err := db.ExecContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	if changed, _ := result.RowsAffected(); changed == 0 {
		if provided {
			return nil, mindMapInputError("导图已变化，请重新预览后删除")
		}
		return nil, sql.ErrNoRows
	}
	return gin.H{"id": id}, nil
}
