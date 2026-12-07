package main

import (
	"context"
	"database/sql"
	"net/http"
	"net/mail"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

func studyInviteRoutes(router *gin.Engine, db *sql.DB, secret []byte) {
	router.POST("/api/classes/:classID/invitations", studyEndpoint(db, secret, http.StatusCreated, sendStudyInvite))
	router.GET("/api/me/class-invitations", studyEndpoint(db, secret, http.StatusOK, listStudyInvites))
	router.POST("/api/me/class-invitations/:inviteID", studyEndpoint(db, secret, http.StatusOK, respondStudyInvite))
}

func sendStudyInvite(c *gin.Context, ctx context.Context, tx *sql.Tx, actor int64) (any, error) {
	classID, _, err := requireClass(c, ctx, tx, actor, true)
	if err != nil {
		return nil, err
	}
	var in struct {
		UserID   *int64
		Username string
		Email    string
	}
	if err = readStudyJSON(c, &in, false); err != nil {
		return nil, err
	}
	in.Username = strings.TrimSpace(in.Username)
	in.Email = strings.TrimSpace(in.Email)
	const findUser = "SELECT id FROM " + userTable + " WHERE deleted_at IS NULL AND "
	var target int64
	switch {
	case in.UserID != nil && *in.UserID > 0 && in.Username == "" && in.Email == "":
		err = tx.QueryRowContext(ctx, findUser+"id=?", *in.UserID).Scan(&target)
	case in.UserID == nil && in.Username != "" && in.Email == "":
		err = tx.QueryRowContext(ctx, findUser+"username=?", in.Username).Scan(&target)
	case in.UserID == nil && in.Username == "" && in.Email != "":
		address, parseErr := mail.ParseAddress(in.Email)
		if len(in.Email) > 254 || parseErr != nil || address.Address != in.Email {
			return nil, invalidStudy("请输入有效的邮箱地址")
		}
		err = tx.QueryRowContext(ctx, findUser+"email=?", in.Email).Scan(&target)
	default:
		return nil, invalidStudy("请输入有效的用户 ID、邮箱或用户名中的一项")
	}
	if err != nil {
		return nil, err
	}
	role, err := studyRole(ctx, tx, classID, target, true)
	if err != nil {
		return nil, err
	}
	if role != "" {
		return nil, conflictStudy("该用户已在班级内")
	}
	_, err = tx.ExecContext(ctx, "INSERT INTO study_class_invite (class_id,user_id,invited_by) VALUES (?,?,?) "+
		"ON DUPLICATE KEY UPDATE invited_by=?,created_at=IF(status='pending',created_at,UTC_TIMESTAMP(3)),status='pending'",
		classID, target, actor, actor)
	if err != nil {
		return nil, err
	}
	var id int64
	if err = tx.QueryRowContext(ctx, "SELECT id FROM study_class_invite WHERE class_id=? AND user_id=?", classID, target).Scan(&id); err != nil {
		return nil, err
	}
	return gin.H{"id": id, "classId": classID, "userId": target, "status": "pending"}, nil
}

func listStudyInvites(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	page, err := studyPage(c)
	if err != nil {
		return nil, err
	}
	rows, err := tx.QueryContext(ctx, "SELECT i.id,c.id,c.name,u.username,i.created_at FROM study_class_invite i "+
		"JOIN study_class c ON i.class_id=c.id JOIN "+userTable+" u ON i.invited_by=u.id "+
		"WHERE i.user_id=? AND i.status='pending' ORDER BY i.id DESC LIMIT 21 OFFSET ?", userID, (page-1)*20)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []gin.H{}
	for rows.Next() {
		var id, classID int64
		var name, from string
		var created time.Time
		if err = rows.Scan(&id, &classID, &name, &from, &created); err != nil {
			return nil, err
		}
		items = append(items, gin.H{"id": id, "classId": classID, "className": name, "invitedBy": from, "createdAt": created.UTC()})
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	count := len(items)
	return gin.H{"items": items[:min(count, 20)], "hasMore": count > 20}, nil
}

func respondStudyInvite(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	id, err := studyID(c, "inviteID")
	if err != nil {
		return nil, err
	}
	var in struct{ Accept *bool }
	if err = readStudyJSON(c, &in, false); err != nil {
		return nil, err
	}
	if in.Accept == nil {
		return nil, invalidStudy("请选择接受或拒绝邀请")
	}
	var classID int64
	if err = tx.QueryRowContext(ctx, "SELECT class_id FROM study_class_invite WHERE id=? AND user_id=?", id, userID).Scan(&classID); err != nil {
		return nil, err
	}
	if err = lockStudyClass(ctx, tx, classID); err != nil {
		return nil, err
	}
	var status string
	if err = tx.QueryRowContext(ctx, "SELECT status FROM study_class_invite WHERE id=? AND user_id=? FOR UPDATE", id, userID).Scan(&status); err != nil {
		return nil, err
	}
	if status != "pending" {
		return nil, conflictStudy("该邀请已经处理")
	}
	status = "declined"
	if *in.Accept {
		status = "accepted"
		if _, err = tx.ExecContext(ctx, "INSERT INTO study_class_member (class_id,user_id,role) VALUES (?,?,'member') ON DUPLICATE KEY UPDATE role=role", classID, userID); err != nil {
			return nil, err
		}
		if _, err = tx.ExecContext(ctx, "UPDATE study_class_join SET status='approved' WHERE class_id=? AND user_id=? AND status='pending'", classID, userID); err != nil {
			return nil, err
		}
	}
	_, err = tx.ExecContext(ctx, "UPDATE study_class_invite SET status=? WHERE id=?", status, id)
	return gin.H{"classId": classID, "status": status}, err
}
