package main

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
)

type diaryPhoto struct {
	ID     string           `json:"id"`
	Name   string           `json:"name"`
	Width  int              `json:"width,omitempty"`
	Ratio  float64          `json:"ratio,omitempty"`
	Inline bool             `json:"inline,omitempty"`
	Style  *diaryPhotoStyle `json:"style,omitempty"`
}

type diaryPhotoStyle struct {
	Shape       string  `json:"shape,omitempty"`
	Radius      *int    `json:"radius,omitempty"`
	BorderColor string  `json:"borderColor,omitempty"`
	BorderWidth float64 `json:"borderWidth,omitempty"`
}

type diaryEntry struct {
	ID         int64        `json:"id"`
	Title      string       `json:"title"`
	Body       string       `json:"body"`
	Date       string       `json:"date"`
	EntryTime  string       `json:"time"`
	Paper      string       `json:"paper"`
	PaperColor string       `json:"paperColor"`
	Mood       string       `json:"mood"`
	Tags       []string     `json:"tags"`
	Photos     []diaryPhoto `json:"photos"`
	DeletedAt  *time.Time   `json:"deletedAt"`
	CreatedAt  time.Time    `json:"createdAt"`
	UpdatedAt  time.Time    `json:"updatedAt"`
}

type diaryInput struct {
	BaseUpdatedAt time.Time    `json:"baseUpdatedAt"`
	Title         string       `json:"title"`
	Body          string       `json:"body"`
	Date          string       `json:"date"`
	EntryTime     string       `json:"time"`
	Paper         string       `json:"paper"`
	PaperColor    string       `json:"paperColor"`
	Mood          string       `json:"mood"`
	Tags          []string     `json:"tags"`
	Photos        []diaryPhoto `json:"photos"`
}

type diaryInputError string

func (err diaryInputError) Error() string { return string(err) }

var (
	diaryPhotoPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{6,40}$`)
	diaryColorPattern = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)
	diaryTokenPattern = regexp.MustCompile(`\(photo:([A-Za-z0-9_-]{6,40})\)`)
)

const selectDiaryEntry = "SELECT id,title,body,entry_date,COALESCE(entry_time,''),paper,COALESCE(paper_color,''),mood,tags,photos,deleted_at,created_at,updated_at FROM diary_entry"

type diaryAction func(*gin.Context, context.Context, *sql.DB, int64) (any, error)

func diaryRoutes(router *gin.Engine, db *sql.DB, secret []byte) {
	router.GET("/api/diary/index", diaryEndpoint(db, secret, http.StatusOK, diaryIndex))
	router.GET("/api/diary/cards", diaryEndpoint(db, secret, http.StatusOK, diaryCards))
	router.GET("/api/diary/matches", diaryEndpoint(db, secret, http.StatusOK, diaryMatches))
	router.GET("/api/diary/entries", diaryEndpoint(db, secret, http.StatusOK, diaryList))
	router.GET("/api/diary/entries/:id", diaryEndpoint(db, secret, http.StatusOK, diaryDetail))
	router.POST("/api/diary/entries", auditAssistantBusinessWrite("note", "create", diaryEndpoint(db, secret, http.StatusCreated, diaryCreate)))
	router.PATCH("/api/diary/entries/:id", auditAssistantBusinessWrite("note", "update", diaryEndpoint(db, secret, http.StatusOK, diaryUpdate)))
	router.DELETE("/api/diary/entries/:id", auditAssistantBusinessWrite("note", "delete", diaryEndpoint(db, secret, http.StatusOK, diaryDelete)))
	router.POST("/api/diary/entries/:id/restore", auditAssistantBusinessWrite("note", "restore", diaryEndpoint(db, secret, http.StatusOK, diaryRestore)))
	router.POST("/api/diary/photos", auditAssistantBusinessWrite("note_photo", "upload", diaryEndpoint(db, secret, http.StatusCreated, diaryUploadPhoto)))
	// 照片要放进 <img src>，带不了 Authorization；id 是 24 位随机串，不提供列表接口
	router.GET("/api/diary/photos/:id", diaryReadPhoto(db))
}

func diaryEndpoint(db *sql.DB, secret []byte, status int, action diaryAction) gin.HandlerFunc {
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
				diaryFailure(c, err)
			}
			return
		}
		data, err := action(c, ctx, db, owner)
		if err != nil {
			diaryFailure(c, err)
			return
		}
		if c.Writer.Written() {
			return
		}
		c.JSON(status, response{Data: data})
	}
}

func diaryFailure(c *gin.Context, err error) {
	var inputErr diaryInputError
	switch {
	case errors.As(err, &inputErr):
		c.JSON(http.StatusBadRequest, response{Code: 40001, Message: inputErr.Error()})
	case errors.Is(err, sql.ErrNoRows):
		c.JSON(http.StatusNotFound, response{Code: 40401, Message: "笔记不存在"})
	default:
		c.JSON(http.StatusInternalServerError, response{Code: 50001, Message: "笔记操作失败，请稍后重试"})
	}
}

// Only the fields needed for calendar counts, tag filtering and page navigation.
func diaryIndex(_ *gin.Context, ctx context.Context, db *sql.DB, owner int64) (any, error) {
	type item struct {
		ID      int64           `json:"at"`
		Day     string          `json:"date"`
		Tags    json.RawMessage `json:"tags"`
		Deleted bool            `json:"deleted"`
	}
	rows, err := db.QueryContext(ctx, "SELECT id,DATE_FORMAT(entry_date,'%Y-%m-%d'),tags,deleted_at IS NOT NULL FROM diary_entry WHERE owner_id=?", owner)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []item{}
	for rows.Next() {
		var entry item
		if err := rows.Scan(&entry.ID, &entry.Day, &entry.Tags, &entry.Deleted); err != nil {
			return nil, err
		}
		items = append(items, entry)
	}
	return items, rows.Err()
}

// Match literal substrings, including % and _, against individual tag values.
const diaryKeywordFilter = ` AND (LOCATE(LOWER(?),LOWER(title) COLLATE utf8mb4_bin)>0
 OR LOCATE(LOWER(?),LOWER(mood) COLLATE utf8mb4_bin)>0
 OR LOCATE(LOWER(?),LOWER(body) COLLATE utf8mb4_bin)>0
 OR EXISTS (SELECT 1 FROM JSON_TABLE(tags, '$[*]' COLUMNS(tag TEXT CHARACTER SET utf8mb4 PATH '$')) AS jt
 WHERE LOCATE(LOWER(?),LOWER(jt.tag) COLLATE utf8mb4_bin)>0))`

func diaryMatches(c *gin.Context, ctx context.Context, db *sql.DB, owner int64) (any, error) {
	keyword := strings.TrimSpace(c.Query("q"))
	if keyword == "" {
		return nil, diaryInputError("请输入搜索关键词")
	}
	rows, err := db.QueryContext(ctx, "SELECT id FROM diary_entry WHERE owner_id=?"+diaryKeywordFilter, owner, keyword, keyword, keyword, keyword)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	ids := []int64{}
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

func diaryCards(c *gin.Context, ctx context.Context, db *sql.DB, owner int64) (any, error) {
	ids := strings.Split(c.Query("ids"), ",")
	if len(ids) > 6 {
		return nil, diaryInputError("每页最多读取 6 条笔记摘要")
	}
	args := []any{owner}
	for _, raw := range ids {
		id, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || id <= 0 {
			return nil, diaryInputError("笔记编号无效")
		}
		args = append(args, id)
	}
	rows, err := db.QueryContext(ctx, "SELECT id,title,LEFT(body,512),paper,paper_color,mood FROM diary_entry WHERE owner_id=? AND id IN ("+strings.Repeat("?,", len(ids)-1)+"?)", args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	type card struct {
		ID         int64   `json:"at"`
		Title      string  `json:"title"`
		Excerpt    string  `json:"excerpt"`
		Paper      string  `json:"paper"`
		PaperColor *string `json:"paperColor,omitempty"`
		Mood       string  `json:"mood"`
	}
	cards := []card{}
	for rows.Next() {
		var item card
		if err := rows.Scan(&item.ID, &item.Title, &item.Excerpt, &item.Paper, &item.PaperColor, &item.Mood); err != nil {
			return nil, err
		}
		cards = append(cards, item)
	}
	return cards, rows.Err()
}

func diaryList(c *gin.Context, ctx context.Context, db *sql.DB, owner int64) (any, error) {
	limit, err := strconv.Atoi(c.DefaultQuery("limit", "1000"))
	if err != nil || limit < 1 || limit > 1000 {
		return nil, diaryInputError("每页笔记数量须在 1 至 1000 之间")
	}
	items := make([]diaryEntry, 0, min(limit, 32))
	next := ""
	err = scanDiaryEntries(ctx, db, owner, c.DefaultQuery("scope", "active"), c.Query("cursor"), limit+1, func(entry diaryEntry) error {
		if len(items) < limit {
			items = append(items, entry)
		} else {
			last := items[limit-1]
			next = last.Date + ":" + strconv.FormatInt(last.ID, 10)
		}
		return nil
	})
	return gin.H{"items": items, "nextCursor": next}, err
}

func scanDiaryEntries(ctx context.Context, db interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
}, owner int64, scope, cursor string, limit int, visit func(diaryEntry) error) error {
	where := " WHERE owner_id=?"
	args := []any{owner}
	switch scope {
	case "active":
		where += " AND deleted_at IS NULL"
	case "deleted":
		where += " AND deleted_at IS NOT NULL"
	case "all":
	default:
		return diaryInputError("范围不对")
	}
	if cursor != "" {
		day, rawID, ok := strings.Cut(cursor, ":")
		id, err := strconv.ParseInt(rawID, 10, 64)
		if !ok || !validDiaryDay(day) || err != nil || id <= 0 {
			return diaryInputError("笔记分页位置无效")
		}
		where += " AND (entry_date<? OR (entry_date=? AND id<?))"
		args = append(args, day, day, id)
	}
	query := selectDiaryEntry + where + " ORDER BY entry_date DESC, id DESC"
	if limit > 0 {
		query += " LIMIT ?"
		args = append(args, limit)
	}
	rows, err := db.QueryContext(ctx, query, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		entry, err := scanDiaryEntry(rows)
		if err != nil {
			return err
		}
		if err := visit(entry); err != nil {
			return err
		}
	}
	return rows.Err()
}

func diaryDetail(c *gin.Context, ctx context.Context, db *sql.DB, owner int64) (any, error) {
	id, err := diaryID(c)
	if err != nil {
		return nil, err
	}
	return readDiaryEntry(ctx, db, owner, id)
}

func diaryCreate(c *gin.Context, ctx context.Context, db *sql.DB, owner int64) (any, error) {
	input, err := bindDiaryInput(c)
	if err != nil {
		return nil, err
	}
	entry, err := insertDiaryEntry(ctx, db, owner, input)
	if event := assistantAuditFromContext(ctx); event != nil && err == nil {
		event.targetID("note", entry.ID, "applied")
	}
	return entry, err
}

type diaryWriter interface {
	ExecContext(context.Context, string, ...any) (sql.Result, error)
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

func insertDiaryEntry(ctx context.Context, db diaryWriter, owner int64, input diaryInput) (diaryEntry, error) {
	tags, _ := json.Marshal(input.Tags)
	photos, _ := json.Marshal(input.Photos)
	result, err := db.ExecContext(ctx, "INSERT INTO diary_entry (owner_id,title,body,entry_date,entry_time,paper,paper_color,mood,tags,photos,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))",
		owner, input.Title, input.Body, input.Date, nullIfEmpty(input.EntryTime), input.Paper, nullIfEmpty(input.PaperColor), input.Mood, tags, photos)
	if err != nil {
		return diaryEntry{}, err
	}
	id, err := result.LastInsertId()
	if err != nil {
		return diaryEntry{}, err
	}
	return scanDiaryEntry(db.QueryRowContext(ctx, selectDiaryEntry+" WHERE id=? AND owner_id=?", id, owner))
}

func diaryUpdate(c *gin.Context, ctx context.Context, db *sql.DB, owner int64) (any, error) {
	id, err := diaryID(c)
	if err != nil {
		return nil, err
	}
	input, err := bindDiaryInput(c)
	if err != nil {
		return nil, err
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	current, err := scanDiaryEntry(tx.QueryRowContext(ctx, selectDiaryEntry+" WHERE id=? AND owner_id=? AND deleted_at IS NULL FOR UPDATE", id, owner))
	if err != nil {
		return nil, err
	}
	if !current.UpdatedAt.Equal(input.BaseUpdatedAt) {
		c.JSON(http.StatusConflict, response{Code: 40913, Message: "笔记已在其他地方更新", Data: current})
		return nil, nil
	}
	saved, err := updateDiaryEntry(ctx, tx, owner, id, input)
	if err != nil {
		return nil, err
	}
	return saved, tx.Commit()
}

func updateDiaryEntry(ctx context.Context, db diaryWriter, owner, id int64, input diaryInput) (diaryEntry, error) {
	tags, _ := json.Marshal(input.Tags)
	photos, _ := json.Marshal(input.Photos)
	result, err := db.ExecContext(ctx, "UPDATE diary_entry SET title=?,body=?,entry_date=?,entry_time=?,paper=?,paper_color=?,mood=?,tags=?,photos=?,updated_at=GREATEST(UTC_TIMESTAMP(3),updated_at + INTERVAL 1000 MICROSECOND) WHERE id=? AND owner_id=? AND deleted_at IS NULL",
		input.Title, input.Body, input.Date, nullIfEmpty(input.EntryTime), input.Paper, nullIfEmpty(input.PaperColor), input.Mood, tags, photos, id, owner)
	if err != nil {
		return diaryEntry{}, err
	}
	if changed, _ := result.RowsAffected(); changed == 0 {
		return diaryEntry{}, sql.ErrNoRows
	}
	return readDiaryEntry(ctx, db, owner, id)
}

func diaryDelete(c *gin.Context, ctx context.Context, db *sql.DB, owner int64) (any, error) {
	id, err := diaryID(c)
	if err != nil {
		return nil, err
	}
	permanent := c.Query("permanent") == "1"
	if permanent {
		auditAssistantOperation(ctx, "purge", "purge")
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	if err := deleteDiaryEntry(ctx, tx, owner, id, permanent); err != nil {
		return nil, err
	}
	return gin.H{"id": id}, tx.Commit()
}

func deleteDiaryEntry(ctx context.Context, db diaryWriter, owner, id int64, permanent bool) error {
	if !permanent {
		result, err := db.ExecContext(ctx, "UPDATE diary_entry SET deleted_at=UTC_TIMESTAMP(3),updated_at=UTC_TIMESTAMP(3) WHERE id=? AND owner_id=? AND deleted_at IS NULL", id, owner)
		if err != nil {
			return err
		}
		if changed, _ := result.RowsAffected(); changed == 0 {
			return sql.ErrNoRows
		}
		_, err = db.ExecContext(ctx, `UPDATE assistant_analysis_note n JOIN assistant_analysis j ON j.id=n.job_id
			SET n.state='failed',n.failure='原文已删除或无权限',n.findings=JSON_ARRAY(),n.done=0
			WHERE j.owner_id=? AND n.note_id=?`, owner, id)
		return err
	}
	entry, err := readDiaryEntry(ctx, db, owner, id)
	if err != nil {
		return err
	}
	if entry.DeletedAt == nil {
		return diaryInputError("先移到最近删除，再永久删除")
	}
	result, err := db.ExecContext(ctx, "DELETE FROM diary_entry WHERE id=? AND owner_id=? AND deleted_at IS NOT NULL", id, owner)
	if err != nil {
		return err
	}
	if changed, err := result.RowsAffected(); err != nil {
		return err
	} else if changed == 0 {
		return sql.ErrNoRows
	}
	ids := make([]string, 0, len(entry.Photos))
	seen := make(map[string]bool)
	for _, photo := range entry.Photos {
		seen[photo.ID] = true
		ids = append(ids, photo.ID)
	}
	for _, match := range diaryTokenPattern.FindAllStringSubmatch(entry.Body, -1) {
		if !seen[match[1]] {
			seen[match[1]] = true
			ids = append(ids, match[1])
		}
	}
	if len(ids) > 0 {
		args := make([]any, 0, len(ids)+1)
		args = append(args, owner)
		for _, photoID := range ids {
			args = append(args, photoID)
		}
		placeholders := strings.TrimSuffix(strings.Repeat("?,", len(ids)), ",")
		if _, err = db.ExecContext(ctx, "DELETE FROM diary_photo WHERE owner_id=? AND resource_id IS NULL AND id IN ("+placeholders+")", args...); err != nil {
			return err
		}
	}
	return nil
}

func diaryRestore(c *gin.Context, ctx context.Context, db *sql.DB, owner int64) (any, error) {
	id, err := diaryID(c)
	if err != nil {
		return nil, err
	}
	return restoreDiaryEntry(ctx, db, owner, id)
}

func restoreDiaryEntry(ctx context.Context, db diaryWriter, owner, id int64) (diaryEntry, error) {
	result, err := db.ExecContext(ctx, "UPDATE diary_entry SET deleted_at=NULL,updated_at=UTC_TIMESTAMP(3) WHERE id=? AND owner_id=? AND deleted_at IS NOT NULL", id, owner)
	if err != nil {
		return diaryEntry{}, err
	}
	if changed, _ := result.RowsAffected(); changed == 0 {
		return diaryEntry{}, sql.ErrNoRows
	}
	return readDiaryEntry(ctx, db, owner, id)
}

func diaryUploadPhoto(c *gin.Context, ctx context.Context, db *sql.DB, owner int64) (any, error) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 9<<20)
	if err := c.Request.ParseMultipartForm(9 << 20); err != nil {
		return nil, diaryInputError("图片太大或格式不对")
	}
	file, _, err := c.Request.FormFile("file")
	if err != nil {
		return nil, diaryInputError("没有收到图片")
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, 8<<20+1))
	if err != nil {
		return nil, diaryInputError("图片读取失败")
	}
	if len(data) == 0 || len(data) > 8<<20 {
		return nil, diaryInputError("单张图片不能超过 8MB")
	}
	contentType := http.DetectContentType(data)
	switch contentType {
	case "image/jpeg", "image/png", "image/webp", "image/gif":
	default:
		return nil, diaryInputError("只支持 JPG、PNG、WebP 或 GIF")
	}
	id := strings.TrimSpace(c.PostForm("id"))
	if !diaryPhotoPattern.MatchString(id) {
		id, err = newDiaryPhotoID()
		if err != nil {
			return nil, err
		}
	}
	var existing sql.NullInt64
	err = db.QueryRowContext(ctx, "SELECT IF(resource_id IS NULL,owner_id,NULL) FROM diary_photo WHERE id=?", id).Scan(&existing)
	switch {
	case err == nil && existing.Valid && existing.Int64 == owner:
		_, err = db.ExecContext(ctx, "UPDATE diary_photo SET content_type=?,bytes=? WHERE id=?", contentType, data, id)
	case err == nil:
		id, err = newDiaryPhotoID()
		if err != nil {
			return nil, err
		}
		_, err = db.ExecContext(ctx, "INSERT INTO diary_photo (id,owner_id,content_type,bytes) VALUES (?,?,?,?)", id, owner, contentType, data)
	case errors.Is(err, sql.ErrNoRows):
		_, err = db.ExecContext(ctx, "INSERT INTO diary_photo (id,owner_id,content_type,bytes) VALUES (?,?,?,?)", id, owner, contentType, data)
	}
	if err != nil {
		return nil, err
	}
	return gin.H{"id": id, "url": "/api/diary/photos/" + id}, nil
}

func diaryReadPhoto(db *sql.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		id := c.Param("id")
		if !diaryPhotoPattern.MatchString(id) {
			c.Status(http.StatusNotFound)
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 8*time.Second)
		defer cancel()
		var contentType string
		var data []byte
		if err := db.QueryRowContext(ctx, "SELECT content_type,bytes FROM diary_photo WHERE id=?", id).Scan(&contentType, &data); err != nil {
			c.Status(http.StatusNotFound)
			return
		}
		c.Header("Cache-Control", "public, max-age=31536000, immutable")
		c.Header("X-Content-Type-Options", "nosniff")
		c.Data(http.StatusOK, contentType, data)
	}
}

func readDiaryEntry(ctx context.Context, db diaryWriter, owner, id int64) (diaryEntry, error) {
	return scanDiaryEntry(db.QueryRowContext(ctx, selectDiaryEntry+" WHERE id=? AND owner_id=?", id, owner))
}

type diaryScanner interface {
	Scan(dest ...any) error
}

// utcWall 把表的 DATETIME 值按墙钟重新标记为 UTC。
// 时间列写入时用的是 UTC_TIMESTAMP，存的就是 UTC 墙钟；但驱动会按 DSN 的 loc
// 给它贴时区，loc 不是 UTC 时读出来会整体偏移。这样读就不依赖连接串怎么配。
func utcWall(t time.Time) time.Time {
	year, month, day := t.Date()
	hour, minute, second := t.Clock()
	return time.Date(year, month, day, hour, minute, second, t.Nanosecond(), time.UTC)
}

func scanDiaryEntry(row diaryScanner) (diaryEntry, error) {
	var entry diaryEntry
	var date time.Time
	var tags, photos []byte
	var deleted sql.NullTime
	if err := row.Scan(&entry.ID, &entry.Title, &entry.Body, &date, &entry.EntryTime, &entry.Paper, &entry.PaperColor, &entry.Mood,
		&tags, &photos, &deleted, &entry.CreatedAt, &entry.UpdatedAt); err != nil {
		return entry, err
	}
	entry.Date = date.Format("2006-01-02")
	entry.CreatedAt = utcWall(entry.CreatedAt)
	entry.UpdatedAt = utcWall(entry.UpdatedAt)
	if deleted.Valid {
		at := utcWall(deleted.Time)
		entry.DeletedAt = &at
	}
	if err := json.Unmarshal(tags, &entry.Tags); err != nil {
		return entry, err
	}
	if err := json.Unmarshal(photos, &entry.Photos); err != nil {
		return entry, err
	}
	if entry.Tags == nil {
		entry.Tags = []string{}
	}
	if entry.Photos == nil {
		entry.Photos = []diaryPhoto{}
	}
	return entry, nil
}

func diaryID(c *gin.Context) (int64, error) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		return 0, sql.ErrNoRows
	}
	return id, nil
}

func bindDiaryInput(c *gin.Context) (diaryInput, error) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 2<<20)
	var input diaryInput
	if err := c.ShouldBindJSON(&input); err != nil {
		return input, diaryInputError("请检查提交内容")
	}
	if err := input.normalize(); err != nil {
		return input, err
	}
	return input, nil
}

const maxDiaryTags = 30

func validDiaryDay(value string) bool {
	date, err := time.Parse(time.DateOnly, value)
	return err == nil && date.Year() >= 1000
}

func (input *diaryInput) normalize() error {
	input.Title = strings.TrimSpace(input.Title)
	if utf8.RuneCountInString(input.Title) > 200 {
		return diaryInputError("标题最多 200 个字")
	}
	if utf8.RuneCountInString(input.Body) > 200000 {
		return diaryInputError("正文太长了，先拆成两篇吧")
	}
	if !validDiaryDay(input.Date) {
		return diaryInputError("日期格式不对")
	}
	if input.EntryTime != "" {
		if _, err := time.Parse("15:04", input.EntryTime); err != nil || len(input.EntryTime) != 5 {
			return diaryInputError("时间格式应为 HH:mm")
		}
	}
	switch input.Paper {
	case "cream", "rose", "blue", "mint":
	default:
		return diaryInputError("纸色不对")
	}
	input.PaperColor = strings.TrimSpace(input.PaperColor)
	if input.PaperColor != "" && !diaryColorPattern.MatchString(input.PaperColor) {
		return diaryInputError("自定义纸色格式不对")
	}
	input.Mood = strings.TrimSpace(input.Mood)
	if utf8.RuneCountInString(input.Mood) > 40 {
		return diaryInputError("心情最多 40 个字")
	}
	tags := uniqueDiaryTags(input.Tags)
	for _, tag := range tags {
		if utf8.RuneCountInString(tag) > 30 {
			return diaryInputError("单个标签最多 30 个字")
		}
	}
	if len(tags) > maxDiaryTags {
		return diaryInputError("一篇笔记最多 30 个标签")
	}
	input.Tags = tags
	if len(input.Photos) > 50 {
		return diaryInputError("一篇笔记最多 50 张照片")
	}
	for index := range input.Photos {
		photo := &input.Photos[index]
		photo.ID = strings.TrimSpace(photo.ID)
		if !diaryPhotoPattern.MatchString(photo.ID) {
			return diaryInputError("照片标识不对")
		}
		if photo.Width == 0 {
			photo.Width = 100
		}
		if photo.Width < 10 || photo.Width > 100 {
			return diaryInputError("照片宽度需在 10% 到 100% 之间")
		}
		if photo.Ratio < 0 || photo.Ratio > 5 {
			return diaryInputError("照片比例不对")
		}
		if style := photo.Style; style != nil {
			switch style.Shape {
			case "", "rect", "tilt", "cloud", "blob":
			default:
				return diaryInputError("照片形状不对")
			}
			if style.Radius != nil && (*style.Radius < 0 || *style.Radius > 999) {
				return diaryInputError("照片圆角不对")
			}
			if style.BorderWidth < 0 || style.BorderWidth > 16 || (style.BorderColor != "" && !diaryColorPattern.MatchString(style.BorderColor)) {
				return diaryInputError("照片边框不对")
			}
		}
		if utf8.RuneCountInString(photo.Name) > 120 {
			return diaryInputError("照片名太长")
		}
	}
	if input.Photos == nil {
		input.Photos = []diaryPhoto{}
	}
	return nil
}

func uniqueDiaryTags(raw []string) []string {
	tags := make([]string, 0, len(raw))
	seen := make(map[string]bool, len(raw))
	for _, tag := range raw {
		tag = strings.TrimSpace(tag)
		if tag != "" && !seen[tag] {
			seen[tag] = true
			tags = append(tags, tag)
		}
	}
	return tags
}

func newDiaryPhotoID() (string, error) {
	buffer := make([]byte, 12)
	if _, err := rand.Read(buffer); err != nil {
		return "", err
	}
	return hex.EncodeToString(buffer), nil
}

func nullIfEmpty(value string) any {
	if value == "" {
		return nil
	}
	return value
}
