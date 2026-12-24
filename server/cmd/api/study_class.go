package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
)

type studyAction func(*gin.Context, context.Context, *sql.Tx, int64) (any, error)

type studyError struct {
	status  int
	message string
}

func (err studyError) Error() string     { return err.message }
func invalidStudy(message string) error  { return studyError{http.StatusBadRequest, message} }
func forbiddenStudy() error              { return studyError{http.StatusForbidden, "无权操作此班级"} }
func conflictStudy(message string) error { return studyError{http.StatusConflict, message} }

func studyEndpoint(db *sql.DB, secret []byte, status int, action studyAction) gin.HandlerFunc {
	return func(c *gin.Context) {
		owner, version, ok := authenticate(c, secret)
		if !ok {
			unauthorized(c)
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
		defer cancel()
		tx, err := db.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
		if err != nil {
			writeStudyError(c, err)
			return
		}
		defer tx.Rollback()
		if err = checkAccountSession(ctx, tx, owner, version); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				unauthorized(c)
			} else {
				writeStudyError(c, err)
			}
			return
		}
		data, err := action(c, ctx, tx, owner)
		if err == nil {
			err = tx.Commit()
		}
		if err != nil {
			writeStudyError(c, err)
			return
		}
		c.JSON(status, response{Data: data})
	}
}

func writeStudyError(c *gin.Context, err error) {
	var problem studyError
	switch {
	case errors.As(err, &problem):
		c.JSON(problem.status, response{Code: problem.status*100 + 1, Message: problem.message})
	case errors.Is(err, sql.ErrNoRows):
		c.JSON(http.StatusNotFound, response{Code: 40401, Message: "资源不存在"})
	default:
		log.Printf("study workflow: %v", err)
		c.JSON(http.StatusInternalServerError, response{Code: 50001, Message: "班级操作暂时失败，请重试"})
	}
}

func readStudyJSON(c *gin.Context, input any, allowEmpty bool) error {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 128<<10)
	decoder := json.NewDecoder(c.Request.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(input); err != nil {
		if allowEmpty && errors.Is(err, io.EOF) {
			return nil
		}
		return invalidStudy("请检查提交内容")
	}
	if decoder.Decode(new(any)) != io.EOF {
		return invalidStudy("请提交一个 JSON 对象")
	}
	return nil
}

func studyID(c *gin.Context, param string) (int64, error) {
	id, err := strconv.ParseInt(c.Param(param), 10, 64)
	if err != nil || id < 1 {
		return 0, sql.ErrNoRows
	}
	return id, nil
}

// Serialize membership and paper changes for the same class.
func lockStudyClass(ctx context.Context, tx *sql.Tx, classID int64) error {
	var id int64
	return tx.QueryRowContext(ctx, "SELECT id FROM study_class WHERE id=? FOR UPDATE", classID).Scan(&id)
}

func studyRole(ctx context.Context, tx *sql.Tx, classID, userID int64, lock bool) (string, error) {
	var role string
	query := "SELECT role FROM study_class_member WHERE class_id=? AND user_id=?"
	if lock {
		query += " FOR UPDATE"
	}
	err := tx.QueryRowContext(ctx, query, classID, userID).Scan(&role)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return role, err
}
func managesClass(role string) bool { return role == "owner" || role == "assistant" }

func requireClass(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64, manage bool) (int64, string, error) {
	classID, err := studyID(c, "classID")
	if err != nil {
		return 0, "", err
	}
	role, err := requireStudyRole(ctx, tx, classID, userID, manage, c.Request.Method != http.MethodGet)
	return classID, role, err
}

func requireStudyRole(ctx context.Context, tx *sql.Tx, classID, userID int64, manage, lock bool) (string, error) {
	if lock {
		if err := lockStudyClass(ctx, tx, classID); err != nil {
			return "", err
		}
	}
	role, err := studyRole(ctx, tx, classID, userID, lock)
	if err != nil {
		return "", err
	}
	if role == "" || (manage && !managesClass(role)) {
		return "", forbiddenStudy()
	}
	return role, nil
}

func classRoutes(router *gin.Engine, db *sql.DB, secret []byte) {
	route := func(method, path string, status int, action studyAction) {
		router.Handle(method, path, studyEndpoint(db, secret, status, action))
	}
	route("POST", "/api/classes", 201, createStudyClass)
	route("GET", "/api/classes", 200, listStudyClasses)
	route("GET", "/api/classes/:classID", 200, readStudyClass)
	route("POST", "/api/classes/:classID/join", 200, joinStudyClass)
	route("POST", "/api/classes/:classID/invite-link", 201, createStudyLink)
	route("GET", "/api/classes/:classID/requests", 200, listStudyRequests)
	route("POST", "/api/classes/:classID/requests/:requestID", 200, reviewStudyRequest)
	route("PATCH", "/api/classes/:classID/members/:userID", 200, changeStudyRole)
	route("DELETE", "/api/classes/:classID/members/:userID", 200, removeStudyMember)
}

func createStudyClass(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	var in struct {
		Name        string
		Description string
	}
	if err := readStudyJSON(c, &in, false); err != nil {
		return nil, err
	}
	in.Name = strings.TrimSpace(in.Name)
	in.Description = strings.TrimSpace(in.Description)
	if in.Name == "" || utf8.RuneCountInString(in.Name) > 100 || utf8.RuneCountInString(in.Description) > 500 {
		return nil, invalidStudy("请填写班级名称，简介最多 500 字")
	}
	result, err := tx.ExecContext(ctx, "INSERT INTO study_class (name,description) VALUES (?,?)", in.Name, in.Description)
	if err != nil {
		return nil, err
	}
	id, err := result.LastInsertId()
	if err != nil {
		return nil, err
	}
	if _, err = tx.ExecContext(ctx, "INSERT INTO study_class_member (class_id,user_id,role) VALUES (?,?,'owner')", id, userID); err != nil {
		return nil, err
	}
	return gin.H{"id": id, "name": in.Name, "description": in.Description, "role": "owner", "memberCount": 1}, nil
}

func listStudyClasses(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	page, err := strconv.Atoi(c.DefaultQuery("page", "1"))
	if err != nil {
		return nil, invalidStudy("请检查搜索或分页参数")
	}
	return searchStudyClasses(ctx, tx, userID, c.Query("name"), page, c.Query("mine") == "true")
}

func searchStudyClasses(ctx context.Context, tx *sql.Tx, userID int64, keyword string, page int, mine bool) (any, error) {
	keyword = strings.TrimSpace(keyword)
	if page < 1 || page > 10000 || utf8.RuneCountInString(keyword) > 100 {
		return nil, invalidStudy("请检查搜索或分页参数")
	}
	rows, err := tx.QueryContext(ctx, "SELECT c.id,c.name,c.description,COALESCE(m.role,''),"+
		"(SELECT COUNT(*) FROM study_class_member n JOIN "+userTable+" u ON u.id=n.user_id AND u.deleted_at IS NULL WHERE n.class_id=c.id),"+
		"(m.user_id IS NULL AND EXISTS (SELECT 1 FROM study_class_join j WHERE j.class_id=c.id AND j.user_id=? AND j.status='pending')) "+
		"FROM study_class c LEFT JOIN study_class_member m ON m.class_id=c.id AND m.user_id=? "+
		"WHERE LOCATE(?,c.name)>0 AND (?=FALSE OR m.user_id IS NOT NULL) ORDER BY c.id DESC LIMIT 21 OFFSET ?", userID, userID, keyword, mine, (page-1)*20)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []gin.H{}
	for rows.Next() {
		var id int64
		var name, desc, role string
		var count int
		var joinPending bool
		if err = rows.Scan(&id, &name, &desc, &role, &count, &joinPending); err != nil {
			return nil, err
		}
		items = append(items, gin.H{"id": id, "name": name, "description": desc, "role": role, "memberCount": count, "joinPending": joinPending})
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	more := len(items) > 20
	if more {
		items = items[:20]
	}
	return gin.H{"items": items, "hasMore": more}, nil
}

func readStudyClass(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	id, err := studyID(c, "classID")
	if err != nil {
		return nil, err
	}
	return studyClassDetail(ctx, tx, id, userID)
}

func studyClassDetail(ctx context.Context, tx *sql.Tx, id, userID int64) (any, error) {
	role, err := requireStudyRole(ctx, tx, id, userID, false, false)
	if err != nil {
		return nil, err
	}
	var name, desc string
	if err = tx.QueryRowContext(ctx, "SELECT name,description FROM study_class WHERE id=?", id).Scan(&name, &desc); err != nil {
		return nil, err
	}
	rows, err := tx.QueryContext(ctx, "SELECT m.user_id,u.username,m.role FROM study_class_member m JOIN "+userTable+" u ON u.id=m.user_id AND u.deleted_at IS NULL WHERE m.class_id=? ORDER BY m.role,m.user_id", id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	members := []gin.H{}
	for rows.Next() {
		var memberID int64
		var username, memberRole string
		if err = rows.Scan(&memberID, &username, &memberRole); err != nil {
			return nil, err
		}
		members = append(members, gin.H{"id": memberID, "username": username, "role": memberRole})
	}
	return gin.H{"id": id, "name": name, "description": desc, "role": role, "members": members, "memberCount": len(members)}, rows.Err()
}

func createStudyLink(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	classID, _, err := requireClass(c, ctx, tx, userID, true)
	if err != nil {
		return nil, err
	}
	token := rand.Text()
	digest := sha256.Sum256([]byte(token))
	expires := time.Now().UTC().Truncate(time.Millisecond).Add(7 * 24 * time.Hour)
	_, err = tx.ExecContext(ctx, "INSERT INTO study_class_link (token_hash,class_id,expires_at) VALUES (?,?,?)", digest[:], classID, expires)
	return gin.H{"classId": classID, "token": token, "expiresAt": expires}, err
}

func joinStudyClass(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	classID, err := studyID(c, "classID")
	if err != nil {
		return nil, err
	}
	var in struct{ Token string }
	if err = readStudyJSON(c, &in, true); err != nil {
		return nil, err
	}
	if err = lockStudyClass(ctx, tx, classID); err != nil {
		return nil, err
	}
	if in.Token != "" {
		hash := sha256.Sum256([]byte(in.Token))
		var id int64
		err = tx.QueryRowContext(ctx, "SELECT class_id FROM study_class_link WHERE token_hash=? AND class_id=? AND expires_at>UTC_TIMESTAMP(3)", hash[:], classID).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, invalidStudy("邀请链接无效或已过期")
		}
		if err != nil {
			return nil, err
		}
	}
	role, err := studyRole(ctx, tx, classID, userID, true)
	if err != nil {
		return nil, err
	}
	if role != "" {
		return gin.H{"status": "member", "role": role}, nil
	}
	_, err = tx.ExecContext(ctx, "INSERT INTO study_class_join (class_id,user_id) VALUES (?,?) ON DUPLICATE KEY UPDATE created_at=IF(status='pending',created_at,UTC_TIMESTAMP(3)),status='pending'", classID, userID)
	return gin.H{"status": "pending"}, err
}

func listStudyRequests(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	classID, err := studyID(c, "classID")
	if err != nil {
		return nil, err
	}
	return pendingStudyRequests(ctx, tx, classID, userID)
}

func pendingStudyRequests(ctx context.Context, tx *sql.Tx, classID, userID int64) (any, error) {
	if _, err := requireStudyRole(ctx, tx, classID, userID, true, false); err != nil {
		return nil, err
	}
	rows, err := tx.QueryContext(ctx, "SELECT j.id,j.user_id,u.username,j.created_at FROM study_class_join j JOIN "+userTable+" u ON u.id=j.user_id AND u.deleted_at IS NULL WHERE j.class_id=? AND j.status='pending' ORDER BY j.id", classID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []gin.H{}
	for rows.Next() {
		var id, target int64
		var username string
		var created time.Time
		if err = rows.Scan(&id, &target, &username, &created); err != nil {
			return nil, err
		}
		items = append(items, gin.H{"id": id, "userId": target, "username": username, "createdAt": created.UTC()})
	}
	return items, rows.Err()
}

func reviewStudyRequest(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	classID, _, err := requireClass(c, ctx, tx, userID, true)
	if err != nil {
		return nil, err
	}
	id, err := studyID(c, "requestID")
	if err != nil {
		return nil, err
	}
	var in struct{ Approve *bool }
	if err = readStudyJSON(c, &in, false); err != nil {
		return nil, err
	}
	if in.Approve == nil {
		return nil, invalidStudy("请选择同意或拒绝")
	}
	var target int64
	var status string
	if err = tx.QueryRowContext(ctx, "SELECT j.user_id,j.status FROM study_class_join j JOIN "+userTable+" u ON u.id=j.user_id AND u.deleted_at IS NULL WHERE j.class_id=? AND j.id=? FOR UPDATE", classID, id).Scan(&target, &status); err != nil {
		return nil, err
	}
	if status != "pending" {
		return nil, conflictStudy("该申请已经处理")
	}
	status = "rejected"
	if *in.Approve {
		status = "approved"
		if _, err = tx.ExecContext(ctx, "INSERT INTO study_class_member (class_id,user_id,role) VALUES (?,?,'member') ON DUPLICATE KEY UPDATE role=role", classID, target); err != nil {
			return nil, err
		}
	}
	_, err = tx.ExecContext(ctx, "UPDATE study_class_join SET status=? WHERE id=?", status, id)
	return gin.H{"status": status}, err
}

func changeStudyRole(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	classID, role, err := requireClass(c, ctx, tx, userID, true)
	if err != nil {
		return nil, err
	}
	if role != "owner" {
		return nil, forbiddenStudy()
	}
	target, err := studyID(c, "userID")
	if err != nil {
		return nil, err
	}
	var in struct{ Role string }
	if err = readStudyJSON(c, &in, false); err != nil {
		return nil, err
	}
	if in.Role != "assistant" && in.Role != "member" {
		return nil, invalidStudy("只能设置助教或成员")
	}
	current, err := studyRole(ctx, tx, classID, target, true)
	if err != nil {
		return nil, err
	}
	if current == "owner" {
		return nil, forbiddenStudy()
	}
	if current == "" {
		return nil, sql.ErrNoRows
	}
	_, err = tx.ExecContext(ctx, "UPDATE study_class_member SET role=? WHERE class_id=? AND user_id=?", in.Role, classID, target)
	return gin.H{"role": in.Role}, err
}

func removeStudyMember(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	classID, role, err := requireClass(c, ctx, tx, userID, false)
	if err != nil {
		return nil, err
	}
	target, err := studyID(c, "userID")
	if err != nil {
		return nil, err
	}
	if target != userID && !managesClass(role) {
		return nil, forbiddenStudy()
	}
	current, err := studyRole(ctx, tx, classID, target, true)
	if err != nil {
		return nil, err
	}
	if current == "owner" {
		return nil, forbiddenStudy()
	}
	if current == "" {
		return nil, sql.ErrNoRows
	}
	_, err = tx.ExecContext(ctx, "DELETE FROM study_class_member WHERE class_id=? AND user_id=?", classID, target)
	return nil, err
}
