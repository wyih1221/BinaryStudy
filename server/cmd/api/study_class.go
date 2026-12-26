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
	"math/big"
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

const inviteCodeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

func randomInviteCode() (string, error) {
	buf := make([]byte, 6)
	max := big.NewInt(int64(len(inviteCodeAlphabet)))
	for i := range buf {
		n, err := rand.Int(rand.Reader, max)
		if err != nil {
			return "", err
		}
		buf[i] = inviteCodeAlphabet[n.Int64()]
	}
	return string(buf), nil
}

func generateUniqueInviteCode(ctx context.Context, tx *sql.Tx) (string, error) {
	for range 12 {
		code, err := randomInviteCode()
		if err != nil {
			return "", err
		}
		var exists int
		err = tx.QueryRowContext(ctx, "SELECT 1 FROM study_class WHERE invite_code=?", code).Scan(&exists)
		if errors.Is(err, sql.ErrNoRows) {
			return code, nil
		}
		if err != nil {
			return "", err
		}
	}
	return "", errors.New("failed to generate unique invite code")
}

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

type answerConflict []string

func (answerConflict) Error() string { return "服务器答案已变化，请选择保留哪份答案" }

func writeStudyError(c *gin.Context, err error) {
	var problem studyError
	var conflict answerConflict
	switch {
	case errors.As(err, &conflict):
		c.JSON(http.StatusConflict, response{Code: 40912, Message: conflict.Error(), Data: conflict})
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
	route("POST", "/api/classes/join-by-code", 200, joinStudyClassByCode)
	route("GET", "/api/classes/:classID", 200, readStudyClass)
	route("PATCH", "/api/classes/:classID", 200, updateStudyClass)
	route("DELETE", "/api/classes/:classID", 200, deleteStudyClass)
	route("POST", "/api/classes/:classID/transfer", 200, transferStudyClass)
	route("POST", "/api/classes/:classID/join", 200, joinStudyClass)
	route("POST", "/api/classes/:classID/invite-link", 201, createStudyLink)
	route("POST", "/api/classes/:classID/invite-code/reset", 200, resetStudyInviteCode)
	route("GET", "/api/classes/:classID/requests", 200, listStudyRequests)
	route("POST", "/api/classes/:classID/requests/:requestID", 200, reviewStudyRequest)
	route("PATCH", "/api/classes/:classID/members/:userID", 200, changeStudyRole)
	route("DELETE", "/api/classes/:classID/members/:userID", 200, removeStudyMember)
}

func createStudyClass(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	var in struct {
		Name        string
		Description string
		AutoApprove bool
	}
	if err := readStudyJSON(c, &in, false); err != nil {
		return nil, err
	}
	in.Name = strings.TrimSpace(in.Name)
	in.Description = strings.TrimSpace(in.Description)
	if in.Name == "" || utf8.RuneCountInString(in.Name) > 100 || utf8.RuneCountInString(in.Description) > 500 {
		return nil, invalidStudy("请填写班级名称，简介最多 500 字")
	}
	code, err := generateUniqueInviteCode(ctx, tx)
	if err != nil {
		return nil, err
	}
	result, err := tx.ExecContext(ctx, "INSERT INTO study_class (name,description,invite_code,auto_approve) VALUES (?,?,?,?)",
		in.Name, in.Description, code, in.AutoApprove)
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
	return gin.H{
		"id":          id,
		"name":        in.Name,
		"description": in.Description,
		"role":        "owner",
		"memberCount": 1,
		"inviteCode":  code,
		"autoApprove": in.AutoApprove,
		"archivedAt":  nil,
	}, nil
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
	rows, err := tx.QueryContext(ctx, "SELECT c.id,c.name,c.description,c.invite_code,c.auto_approve,c.archived_at,COALESCE(m.role,''),"+
		"(SELECT COUNT(*) FROM study_class_member n JOIN "+userTable+" u ON u.id=n.user_id AND u.deleted_at IS NULL WHERE n.class_id=c.id),"+
		"(m.user_id IS NULL AND EXISTS (SELECT 1 FROM study_class_join j WHERE j.class_id=c.id AND j.user_id=? AND j.status='pending')) "+
		"FROM study_class c LEFT JOIN study_class_member m ON m.class_id=c.id AND m.user_id=? "+
		"WHERE LOCATE(?,c.name)>0 AND (?=FALSE OR m.user_id IS NOT NULL) AND (?=TRUE OR c.archived_at IS NULL) "+
		"ORDER BY c.archived_at IS NOT NULL, c.id DESC LIMIT 21 OFFSET ?", userID, userID, keyword, mine, mine, (page-1)*20)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []gin.H{}
	for rows.Next() {
		var id int64
		var name, desc, inviteCode, role string
		var autoApprove, joinPending bool
		var archivedAt *time.Time
		var count int
		if err = rows.Scan(&id, &name, &desc, &inviteCode, &autoApprove, &archivedAt, &role, &count, &joinPending); err != nil {
			return nil, err
		}
		item := gin.H{
			"id":          id,
			"name":        name,
			"description": desc,
			"role":        role,
			"memberCount": count,
			"joinPending": joinPending,
			"autoApprove": autoApprove,
		}
		if archivedAt != nil {
			item["archivedAt"] = archivedAt.UTC()
		}
		if managesClass(role) {
			item["inviteCode"] = inviteCode
		}
		items = append(items, item)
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
	var name, desc, inviteCode string
	var autoApprove bool
	var archivedAt *time.Time
	if err = tx.QueryRowContext(ctx, "SELECT name,description,invite_code,auto_approve,archived_at FROM study_class WHERE id=?", id).Scan(&name, &desc, &inviteCode, &autoApprove, &archivedAt); err != nil {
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
	result := gin.H{
		"id":          id,
		"name":        name,
		"description": desc,
		"role":        role,
		"members":     members,
		"memberCount": len(members),
		"autoApprove": autoApprove,
		"inviteCode":  inviteCode,
	}
	if archivedAt != nil {
		result["archivedAt"] = archivedAt.UTC()
	}
	return result, rows.Err()
}

func updateStudyClass(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	classID, role, err := requireClass(c, ctx, tx, userID, true)
	if err != nil {
		return nil, err
	}
	var in struct {
		Name        *string
		Description *string
		AutoApprove *bool
		Archived    *bool
	}
	if err = readStudyJSON(c, &in, false); err != nil {
		return nil, err
	}
	var name, desc string
	var autoApprove bool
	var archivedAt *time.Time
	if err = tx.QueryRowContext(ctx, "SELECT name,description,auto_approve,archived_at FROM study_class WHERE id=?", classID).Scan(&name, &desc, &autoApprove, &archivedAt); err != nil {
		return nil, err
	}
	if in.Name != nil {
		trimmed := strings.TrimSpace(*in.Name)
		if trimmed == "" || utf8.RuneCountInString(trimmed) > 100 {
			return nil, invalidStudy("班级名称须为 1 至 100 字")
		}
		name = trimmed
	}
	if in.Description != nil {
		trimmed := strings.TrimSpace(*in.Description)
		if utf8.RuneCountInString(trimmed) > 500 {
			return nil, invalidStudy("简介最多 500 字")
		}
		desc = trimmed
	}
	if in.AutoApprove != nil {
		autoApprove = *in.AutoApprove
	}
	if in.Archived != nil {
		if role != "owner" {
			return nil, forbiddenStudy()
		}
		if *in.Archived {
			now := time.Now().UTC().Truncate(time.Millisecond)
			archivedAt = &now
		} else {
			archivedAt = nil
		}
	}
	_, err = tx.ExecContext(ctx, "UPDATE study_class SET name=?,description=?,auto_approve=?,archived_at=? WHERE id=?",
		name, desc, autoApprove, archivedAt, classID)
	if err != nil {
		return nil, err
	}
	return studyClassDetail(ctx, tx, classID, userID)
}

func transferStudyClass(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	classID, role, err := requireClass(c, ctx, tx, userID, true)
	if err != nil {
		return nil, err
	}
	if role != "owner" {
		return nil, forbiddenStudy()
	}
	var in struct{ TargetUserID int64 }
	if err = readStudyJSON(c, &in, false); err != nil {
		return nil, err
	}
	if in.TargetUserID < 1 || in.TargetUserID == userID {
		return nil, invalidStudy("请选择其他班级成员作为新组织者")
	}
	targetRole, err := studyRole(ctx, tx, classID, in.TargetUserID, true)
	if err != nil {
		return nil, err
	}
	if targetRole == "" {
		return nil, sql.ErrNoRows
	}
	if _, err = tx.ExecContext(ctx, "UPDATE study_class_member SET role='assistant' WHERE class_id=? AND user_id=?", classID, userID); err != nil {
		return nil, err
	}
	if _, err = tx.ExecContext(ctx, "UPDATE study_class_member SET role='owner' WHERE class_id=? AND user_id=?", classID, in.TargetUserID); err != nil {
		return nil, err
	}
	return studyClassDetail(ctx, tx, classID, userID)
}

func deleteStudyClass(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	classID, role, err := requireClass(c, ctx, tx, userID, true)
	if err != nil {
		return nil, err
	}
	if role != "owner" {
		return nil, forbiddenStudy()
	}
	if _, err = tx.ExecContext(ctx, "DELETE s FROM study_submission s JOIN study_paper p ON p.id=s.paper_id WHERE p.class_id=?", classID); err != nil {
		return nil, err
	}
	if _, err = tx.ExecContext(ctx, "DELETE FROM study_class_discussion WHERE class_id=?", classID); err != nil {
		return nil, err
	}
	if _, err = tx.ExecContext(ctx, "DELETE FROM study_paper WHERE class_id=?", classID); err != nil {
		return nil, err
	}
	_, err = tx.ExecContext(ctx, "DELETE FROM study_class WHERE id=?", classID)
	return gin.H{"deleted": true}, err
}

func resetStudyInviteCode(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	classID, _, err := requireClass(c, ctx, tx, userID, true)
	if err != nil {
		return nil, err
	}
	code, err := generateUniqueInviteCode(ctx, tx)
	if err != nil {
		return nil, err
	}
	_, err = tx.ExecContext(ctx, "UPDATE study_class SET invite_code=? WHERE id=?", code, classID)
	return gin.H{"classId": classID, "inviteCode": code}, err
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

func checkStudyAdmission(ctx context.Context, tx *sql.Tx, classID int64) error {
	var archived bool
	if err := tx.QueryRowContext(ctx, "SELECT archived_at IS NOT NULL FROM study_class WHERE id=?", classID).Scan(&archived); err != nil {
		return err
	}
	if archived {
		return conflictStudy("该班级已归档，无法加入")
	}
	return nil
}

func admitStudyMember(ctx context.Context, tx *sql.Tx, classID, userID int64) error {
	if err := checkStudyAdmission(ctx, tx, classID); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, "INSERT INTO study_class_member (class_id,user_id,role) VALUES (?,?,'member') ON DUPLICATE KEY UPDATE role=role", classID, userID); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, "UPDATE study_class_join SET status='approved' WHERE class_id=? AND user_id=? AND status='pending'", classID, userID); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx, "UPDATE study_class_invite SET status='accepted' WHERE class_id=? AND user_id=? AND status='pending'", classID, userID)
	return err
}

func joinStudyClassByCode(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	var in struct{ Code string }
	if err := readStudyJSON(c, &in, false); err != nil {
		return nil, err
	}
	code := strings.ToUpper(strings.TrimSpace(in.Code))
	if len(code) < 4 || len(code) > 12 {
		return nil, invalidStudy("请输入有效的班级邀请码")
	}
	var classID int64
	var name string
	var autoApprove bool
	var archivedAt *time.Time
	err := tx.QueryRowContext(ctx, "SELECT id,name,auto_approve,archived_at FROM study_class WHERE invite_code=? FOR UPDATE", code).Scan(&classID, &name, &autoApprove, &archivedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, invalidStudy("邀请码无效或班级不存在")
	}
	if err != nil {
		return nil, err
	}
	if archivedAt != nil {
		return nil, conflictStudy("该班级已归档，无法加入")
	}
	role, err := studyRole(ctx, tx, classID, userID, true)
	if err != nil {
		return nil, err
	}
	if role != "" {
		return gin.H{"classId": classID, "className": name, "status": "member", "role": role}, nil
	}
	if autoApprove {
		if err = admitStudyMember(ctx, tx, classID, userID); err != nil {
			return nil, err
		}
		return gin.H{"classId": classID, "className": name, "status": "member", "role": "member"}, nil
	}
	_, err = tx.ExecContext(ctx, "INSERT INTO study_class_join (class_id,user_id) VALUES (?,?) ON DUPLICATE KEY UPDATE created_at=IF(status='pending',created_at,UTC_TIMESTAMP(3)),status='pending'", classID, userID)
	return gin.H{"classId": classID, "className": name, "status": "pending"}, err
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
	var autoApprove bool
	var archivedAt *time.Time
	if err = tx.QueryRowContext(ctx, "SELECT auto_approve,archived_at FROM study_class WHERE id=?", classID).Scan(&autoApprove, &archivedAt); err != nil {
		return nil, err
	}
	if archivedAt != nil {
		return nil, conflictStudy("该班级已归档，无法加入")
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
	if autoApprove {
		if err = admitStudyMember(ctx, tx, classID, userID); err != nil {
			return nil, err
		}
		return gin.H{"status": "member", "role": "member"}, nil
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
	rows, err := tx.QueryContext(ctx, "SELECT j.id,j.user_id,u.username,j.created_at FROM study_class_join j JOIN "+userTable+
		" u ON u.id=j.user_id AND u.deleted_at IS NULL WHERE j.class_id=? AND j.status='pending' "+
		"AND NOT EXISTS (SELECT 1 FROM study_class_member m WHERE m.class_id=j.class_id AND m.user_id=j.user_id) ORDER BY j.id", classID)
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
	if *in.Approve {
		return gin.H{"status": "approved"}, admitStudyMember(ctx, tx, classID, target)
	}
	_, err = tx.ExecContext(ctx, "UPDATE study_class_join SET status='rejected' WHERE id=?", id)
	return gin.H{"status": "rejected"}, err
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
