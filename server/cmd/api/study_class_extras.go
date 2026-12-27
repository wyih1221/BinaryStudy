package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
)

func classExtrasRoutes(router *gin.Engine, db *sql.DB, secret []byte) {
	route := func(method, path string, status int, action studyAction) {
		router.Handle(method, path, studyEndpoint(db, secret, status, action))
	}
	// Announcements
	route("GET", "/api/classes/:classID/announcements", 200, listAnnouncements)
	route("POST", "/api/classes/:classID/announcements", 201, createAnnouncement)
	route("PATCH", "/api/classes/:classID/announcements/:announcementID", 200, updateAnnouncement)
	route("DELETE", "/api/classes/:classID/announcements/:announcementID", 200, deleteAnnouncement)

	// Reminders & dashboard notices
	route("POST", "/api/papers/:paperID/remind", 200, remindPaperMembers)
	route("GET", "/api/me/class-notices", 200, listMyClassNotices)
	route("POST", "/api/me/class-reminders/:reminderID/read", 200, markReminderRead)

	// Daily checkins
	route("GET", "/api/classes/:classID/checkins", 200, listCheckinTasks)
	route("POST", "/api/classes/:classID/checkins", 201, createCheckinTask)
	route("DELETE", "/api/classes/:classID/checkins/:taskID", 200, deleteCheckinTask)
	route("POST", "/api/classes/:classID/checkins/:taskID/complete", 200, completeCheckinTask)
	route("GET", "/api/classes/:classID/checkins/:taskID/members", 200, listCheckinMembers)

	// Shared resources (note / mindmap / question)
	route("GET", "/api/classes/:classID/resources", 200, listClassResources)
	route("POST", "/api/classes/:classID/resources", 201, shareClassResource)
	route("GET", "/api/classes/:classID/resources/:resourceID", 200, readClassResource)
	route("POST", "/api/classes/:classID/resources/:resourceID/copy", 201, copyClassResource)
	route("DELETE", "/api/classes/:classID/resources/:resourceID", 200, deleteClassResource)

	// Discussions
	route("GET", "/api/classes/:classID/discussions", 200, listClassDiscussions)
	route("POST", "/api/classes/:classID/discussions", 201, createClassDiscussion)
	route("GET", "/api/classes/:classID/discussions/:discussionID", 200, readClassDiscussion)
	route("PATCH", "/api/classes/:classID/discussions/:discussionID", 200, updateClassDiscussion)
	route("DELETE", "/api/classes/:classID/discussions/:discussionID", 200, deleteClassDiscussion)
	route("POST", "/api/classes/:classID/discussions/:discussionID/comments", 201, createDiscussionComment)
	route("PATCH", "/api/classes/:classID/discussions/:discussionID/comments/:commentID", 200, featureDiscussionComment)
}

func truncateText(s string, maxRunes int) string {
	s = strings.TrimSpace(s)
	runes := []rune(s)
	if len(runes) <= maxRunes {
		return s
	}
	return string(runes[:maxRunes]) + "…"
}

func listAnnouncements(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	classID, _, err := requireClass(c, ctx, tx, userID, false)
	if err != nil {
		return nil, err
	}
	rows, err := tx.QueryContext(ctx,
		"SELECT a.id,a.author_id,u.username,a.title,a.content,a.pinned,a.created_at,a.updated_at "+
			"FROM study_class_announcement a JOIN "+userTable+" u ON u.id=a.author_id "+
			"WHERE a.class_id=? ORDER BY a.pinned DESC, a.id DESC LIMIT 50", classID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []gin.H{}
	for rows.Next() {
		var id, authorID int64
		var authorName, title, content string
		var pinned bool
		var createdAt, updatedAt time.Time
		if err = rows.Scan(&id, &authorID, &authorName, &title, &content, &pinned, &createdAt, &updatedAt); err != nil {
			return nil, err
		}
		items = append(items, gin.H{
			"id": id, "classId": classID, "authorId": authorID, "authorName": authorName,
			"title": title, "content": content, "pinned": pinned,
			"createdAt": createdAt.UTC(), "updatedAt": updatedAt.UTC(),
		})
	}
	return items, rows.Err()
}

func createAnnouncement(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	classID, _, err := requireClass(c, ctx, tx, userID, true)
	if err != nil {
		return nil, err
	}
	var in struct {
		Title   string
		Content string
		Pinned  bool
	}
	if err = readStudyJSON(c, &in, false); err != nil {
		return nil, err
	}
	in.Title = strings.TrimSpace(in.Title)
	in.Content = strings.TrimSpace(in.Content)
	if in.Title == "" || utf8.RuneCountInString(in.Title) > 120 || in.Content == "" || utf8.RuneCountInString(in.Content) > 5000 {
		return nil, invalidStudy("请填写公告标题（1-120字）与正文（1-5000字）")
	}
	res, err := tx.ExecContext(ctx,
		"INSERT INTO study_class_announcement (class_id,author_id,title,content,pinned) VALUES (?,?,?,?,?)",
		classID, userID, in.Title, in.Content, in.Pinned)
	if err != nil {
		return nil, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return nil, err
	}
	var authorName string
	_ = tx.QueryRowContext(ctx, "SELECT username FROM "+userTable+" WHERE id=?", userID).Scan(&authorName)
	now := time.Now().UTC()
	return gin.H{
		"id": id, "classId": classID, "authorId": userID, "authorName": authorName,
		"title": in.Title, "content": in.Content, "pinned": in.Pinned,
		"createdAt": now, "updatedAt": now,
	}, nil
}

func updateAnnouncement(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	classID, _, err := requireClass(c, ctx, tx, userID, true)
	if err != nil {
		return nil, err
	}
	annID, err := studyID(c, "announcementID")
	if err != nil {
		return nil, err
	}
	var in struct {
		Title   *string
		Content *string
		Pinned  *bool
	}
	if err = readStudyJSON(c, &in, false); err != nil {
		return nil, err
	}
	var title, content string
	var pinned bool
	if err = tx.QueryRowContext(ctx, "SELECT title,content,pinned FROM study_class_announcement WHERE id=? AND class_id=?", annID, classID).Scan(&title, &content, &pinned); err != nil {
		return nil, err
	}
	if in.Title != nil {
		t := strings.TrimSpace(*in.Title)
		if t == "" || utf8.RuneCountInString(t) > 120 {
			return nil, invalidStudy("公告标题须为 1-120 字")
		}
		title = t
	}
	if in.Content != nil {
		body := strings.TrimSpace(*in.Content)
		if body == "" || utf8.RuneCountInString(body) > 5000 {
			return nil, invalidStudy("公告正文须为 1-5000 字")
		}
		content = body
	}
	if in.Pinned != nil {
		pinned = *in.Pinned
	}
	_, err = tx.ExecContext(ctx, "UPDATE study_class_announcement SET title=?,content=?,pinned=? WHERE id=? AND class_id=?", title, content, pinned, annID, classID)
	return gin.H{"id": annID, "title": title, "content": content, "pinned": pinned}, err
}

func deleteAnnouncement(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	classID, _, err := requireClass(c, ctx, tx, userID, true)
	if err != nil {
		return nil, err
	}
	annID, err := studyID(c, "announcementID")
	if err != nil {
		return nil, err
	}
	res, err := tx.ExecContext(ctx, "DELETE FROM study_class_announcement WHERE id=? AND class_id=?", annID, classID)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, sql.ErrNoRows
	}
	return gin.H{"deleted": true}, nil
}

func remindPaperMembers(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	paperID, err := studyID(c, "paperID")
	if err != nil {
		return nil, err
	}
	paper, _, err := paperAccess(c, ctx, tx, userID, paperID, true)
	if err != nil {
		return nil, err
	}
	var in struct {
		UserIDs []int64
		Message string
	}
	if err = readStudyJSON(c, &in, true); err != nil {
		return nil, err
	}
	msg := strings.TrimSpace(in.Message)
	if msg == "" {
		msg = "请记得按时完成并提交「" + paper.Title + "」"
	}
	if utf8.RuneCountInString(msg) > 200 {
		return nil, invalidStudy("提醒内容最多 200 字")
	}

	if err := settleExpiredSubmissions(ctx, tx, paper, nil); err != nil {
		return nil, err
	}
	requested := make(map[int64]bool, len(in.UserIDs))
	for _, uid := range in.UserIDs {
		requested[uid] = true
	}
	var values []string
	var args []any
	err = scanPracticeRows(ctx, tx,
		"SELECT m.user_id FROM study_class_member m JOIN "+userTable+" u ON u.id=m.user_id AND u.deleted_at IS NULL "+
			"WHERE m.class_id=? AND m.role='member' AND NOT EXISTS ("+
			"SELECT 1 FROM study_submission s WHERE s.paper_id=? AND s.user_id=m.user_id AND s.submitted_at IS NOT NULL AND s.returned_at IS NULL)",
		func(row *sql.Rows) error {
			var uid int64
			if err := row.Scan(&uid); err != nil {
				return err
			}
			if len(requested) == 0 || requested[uid] {
				values = append(values, "(?,?,?,?,?)")
				args = append(args, *paper.ClassID, paperID, uid, userID, msg)
			}
			return nil
		}, *paper.ClassID, paperID)
	if err != nil {
		return nil, err
	}
	if len(values) != 0 {
		_, err = tx.ExecContext(ctx, "INSERT INTO study_class_reminder (class_id,paper_id,target_user_id,created_by,message) VALUES "+
			strings.Join(values, ",")+" ON DUPLICATE KEY UPDATE created_by=?,message=?,read_at=NULL,created_at=UTC_TIMESTAMP(3)",
			append(args, userID, msg)...)
		if err != nil {
			return nil, err
		}
	}
	return gin.H{"remindedCount": len(values)}, nil
}

func listMyClassNotices(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	remRows, err := tx.QueryContext(ctx,
		"SELECT r.id,r.class_id,c.name,r.paper_id,p.title,r.message,r.created_at "+
			"FROM study_class_reminder r JOIN study_class c ON c.id=r.class_id JOIN study_paper p ON p.id=r.paper_id "+
			"JOIN study_class_member m ON m.class_id=r.class_id AND m.user_id=r.target_user_id AND m.role='member' "+
			"WHERE r.target_user_id=? AND r.read_at IS NULL AND NOT EXISTS ("+
			"SELECT 1 FROM study_submission s WHERE s.paper_id=r.paper_id AND s.user_id=r.target_user_id "+
			"AND s.returned_at IS NULL AND (s.submitted_at IS NOT NULL OR s.expires_at<=UTC_TIMESTAMP(3))) ORDER BY r.id DESC LIMIT 10", userID)
	if err != nil {
		return nil, err
	}
	reminders := []gin.H{}
	for remRows.Next() {
		var id, classID, paperID int64
		var className, paperTitle, message string
		var createdAt time.Time
		if err = remRows.Scan(&id, &classID, &className, &paperID, &paperTitle, &message, &createdAt); err != nil {
			remRows.Close()
			return nil, err
		}
		reminders = append(reminders, gin.H{
			"id": id, "classId": classID, "className": className, "paperId": paperID,
			"paperTitle": paperTitle, "message": message, "createdAt": createdAt.UTC(),
		})
	}
	remRows.Close()
	if err = remRows.Err(); err != nil {
		return nil, err
	}

	annRows, err := tx.QueryContext(ctx,
		"SELECT a.id,a.class_id,c.name,a.title,a.pinned,a.created_at "+
			"FROM study_class_announcement a JOIN study_class c ON c.id=a.class_id "+
			"JOIN study_class_member m ON m.class_id=a.class_id AND m.user_id=? "+
			"WHERE c.archived_at IS NULL ORDER BY a.id DESC LIMIT 5", userID)
	if err != nil {
		return nil, err
	}
	announcements := []gin.H{}
	for annRows.Next() {
		var id, classID int64
		var className, title string
		var pinned bool
		var createdAt time.Time
		if err = annRows.Scan(&id, &classID, &className, &title, &pinned, &createdAt); err != nil {
			annRows.Close()
			return nil, err
		}
		announcements = append(announcements, gin.H{
			"id": id, "classId": classID, "className": className,
			"title": title, "pinned": pinned, "createdAt": createdAt.UTC(),
		})
	}
	annRows.Close()
	if err = annRows.Err(); err != nil {
		return nil, err
	}
	return gin.H{"reminders": reminders, "announcements": announcements}, nil
}

func markReminderRead(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	remID, err := studyID(c, "reminderID")
	if err != nil {
		return nil, err
	}
	res, err := tx.ExecContext(ctx, "UPDATE study_class_reminder SET read_at=UTC_TIMESTAMP(3) WHERE id=? AND target_user_id=?", remID, userID)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, sql.ErrNoRows
	}
	return gin.H{"read": true}, nil
}

func checkinProgress(ctx context.Context, tx *sql.Tx, userID int64, day time.Time) (map[string]int, error) {
	counts := make(map[string]int)
	err := scanPracticeRows(ctx, tx, `SELECT d.subject,COUNT(DISTINCT a.question_id)
		FROM answer_record a LEFT JOIN practice_question_detail d ON d.question_id=a.question_id
		WHERE a.user_id=? AND a.created_at>=? AND a.created_at<? GROUP BY d.subject`, func(rows *sql.Rows) error {
		var subject sql.NullString
		var count int
		if err := rows.Scan(&subject, &count); err != nil {
			return err
		}
		counts[""] += count
		if subject.String != "" {
			counts[subject.String] = count
		}
		return nil
	}, userID, day.UTC(), day.AddDate(0, 0, 1).UTC())
	return counts, err
}

func listCheckinTasks(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	classID, _, err := requireClass(c, ctx, tx, userID, false)
	if err != nil {
		return nil, err
	}
	var memberCount int
	if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM study_class_member m JOIN "+userTable+" u ON u.id=m.user_id AND u.deleted_at IS NULL WHERE m.class_id=?", classID).Scan(&memberCount); err != nil {
		return nil, err
	}
	page, err := studyPage(c)
	if err != nil {
		return nil, err
	}
	// Clients predating pagination expect a bare list when page is omitted.
	_, paged := c.GetQuery("page")
	size := 10
	if !paged {
		size = 50
	}
	var total int
	if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM study_class_checkin_task WHERE class_id=?", classID).Scan(&total); err != nil {
		return nil, err
	}
	day := statsToday()
	today := day.Format(time.DateOnly)
	rows, err := tx.QueryContext(ctx,
		"SELECT t.id,t.title,t.description,t.subject,t.target_count,COALESCE(t.question_id,''),DATE_FORMAT(t.start_date,'%Y-%m-%d'),DATE_FORMAT(t.end_date,'%Y-%m-%d'),"+
			"(SELECT COUNT(*) FROM study_class_checkin_log l JOIN study_class_member m ON m.user_id=l.user_id JOIN "+userTable+" u ON u.id=m.user_id AND u.deleted_at IS NULL WHERE m.class_id=t.class_id AND l.task_id=t.id AND l.checkin_date=?),"+
			"EXISTS (SELECT 1 FROM study_class_checkin_log l WHERE l.task_id=t.id AND l.user_id=? AND l.checkin_date=?),"+
			"COALESCE((SELECT l.note FROM study_class_checkin_log l WHERE l.task_id=t.id AND l.user_id=? AND l.checkin_date=?),''),"+
			"(SELECT COUNT(*) FROM study_class_checkin_log l WHERE l.task_id=t.id AND l.user_id=?) "+
			"FROM study_class_checkin_task t WHERE t.class_id=? ORDER BY (? BETWEEN t.start_date AND t.end_date) DESC,t.start_date>? DESC,t.id DESC LIMIT ? OFFSET ?",
		today, userID, today, userID, today, userID, classID, today, today, size, (page-1)*size)
	if err != nil {
		return nil, err
	}
	type taskRow struct {
		ID           int64
		Title        string
		Description  string
		Subject      string
		TargetCount  int
		QuestionID   string
		StartDate    string
		EndDate      string
		TodayCount   int
		CheckedToday bool
		MyNote       string
		MyDays       int
	}
	var list []taskRow
	for rows.Next() {
		var r taskRow
		if err = rows.Scan(&r.ID, &r.Title, &r.Description, &r.Subject, &r.TargetCount, &r.QuestionID, &r.StartDate, &r.EndDate, &r.TodayCount, &r.CheckedToday, &r.MyNote, &r.MyDays); err != nil {
			rows.Close()
			return nil, err
		}
		list = append(list, r)
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return nil, err
	}

	items := make([]gin.H, 0, len(list))
	var progress map[string]int
	if len(list) > 0 {
		progress, err = checkinProgress(ctx, tx, userID, day)
		if err != nil {
			return nil, err
		}
	}
	for _, r := range list {
		status := "active"
		if today < r.StartDate {
			status = "upcoming"
		} else if today > r.EndDate {
			status = "ended"
		}
		items = append(items, gin.H{
			"id": r.ID, "classId": classID, "title": r.Title, "description": r.Description,
			"subject": r.Subject, "targetCount": r.TargetCount, "questionId": r.QuestionID,
			"startDate": r.StartDate, "endDate": r.EndDate,
			"memberCount": memberCount, "todayCheckinCount": r.TodayCount,
			"checkedToday": r.CheckedToday, "myNote": r.MyNote, "myTotalDays": r.MyDays,
			"todayProgress": progress[r.Subject], "status": status,
		})
	}
	if !paged {
		return items, nil
	}
	return gin.H{"items": items, "pageCount": (total + size - 1) / size}, nil
}

func createCheckinTask(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	classID, _, err := requireClass(c, ctx, tx, userID, true)
	if err != nil {
		return nil, err
	}
	var in struct {
		Title       string
		Description string
		Subject     string
		TargetCount int
		QuestionID  string
		StartDate   string
		EndDate     string
	}
	if err = readStudyJSON(c, &in, false); err != nil {
		return nil, err
	}
	in.Title = strings.TrimSpace(in.Title)
	in.Description = strings.TrimSpace(in.Description)
	in.Subject = strings.TrimSpace(in.Subject)
	in.QuestionID = strings.TrimSpace(in.QuestionID)
	if in.TargetCount == 0 {
		in.TargetCount = 1
	}
	if in.Title == "" || utf8.RuneCountInString(in.Title) > 120 || utf8.RuneCountInString(in.Description) > 500 || in.TargetCount < 1 || in.TargetCount > 200 {
		return nil, invalidStudy("请检查打卡任务标题、说明和目标题量（1-200）")
	}
	today := statsToday().Format("2006-01-02")
	if in.StartDate == "" {
		in.StartDate = today
	}
	if in.EndDate == "" {
		in.EndDate = statsToday().AddDate(0, 0, 14).Format("2006-01-02")
	}
	if _, err = time.Parse("2006-01-02", in.StartDate); err != nil {
		return nil, invalidStudy("开始日期格式无效")
	}
	if _, err = time.Parse("2006-01-02", in.EndDate); err != nil {
		return nil, invalidStudy("结束日期格式无效")
	}
	if in.EndDate < in.StartDate {
		return nil, invalidStudy("结束日期不能早于开始日期")
	}
	var qid any
	if in.QuestionID != "" {
		qid = in.QuestionID
	}
	res, err := tx.ExecContext(ctx,
		"INSERT INTO study_class_checkin_task (class_id,title,description,subject,target_count,question_id,start_date,end_date,created_by) VALUES (?,?,?,?,?,?,?,?,?)",
		classID, in.Title, in.Description, in.Subject, in.TargetCount, qid, in.StartDate, in.EndDate, userID)
	if err != nil {
		return nil, err
	}
	id, err := res.LastInsertId()
	return gin.H{"id": id, "classId": classID, "title": in.Title}, err
}

func deleteCheckinTask(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	classID, _, err := requireClass(c, ctx, tx, userID, true)
	if err != nil {
		return nil, err
	}
	taskID, err := studyID(c, "taskID")
	if err != nil {
		return nil, err
	}
	res, err := tx.ExecContext(ctx, "DELETE FROM study_class_checkin_task WHERE id=? AND class_id=?", taskID, classID)
	if err != nil {
		return nil, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil, sql.ErrNoRows
	}
	return gin.H{"deleted": true}, nil
}

func completeCheckinTask(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	classID, _, err := requireClass(c, ctx, tx, userID, false)
	if err != nil {
		return nil, err
	}
	taskID, err := studyID(c, "taskID")
	if err != nil {
		return nil, err
	}
	day := statsToday()
	today := day.Format(time.DateOnly)
	var subject string
	var active bool
	if err = tx.QueryRowContext(ctx, "SELECT subject,? BETWEEN start_date AND end_date FROM study_class_checkin_task WHERE id=? AND class_id=?", today, taskID, classID).Scan(&subject, &active); err != nil {
		return nil, err
	}
	if !active {
		return nil, invalidStudy("当前不在任务打卡日期内")
	}
	var in struct {
		CompletedCount int // Accepted for older clients. Only recorded answers count.
		Note           string
	}
	if err = readStudyJSON(c, &in, true); err != nil {
		return nil, err
	}
	note := strings.TrimSpace(in.Note)
	if utf8.RuneCountInString(note) > 300 {
		return nil, invalidStudy("打卡备注最多 300 字")
	}
	progress, err := checkinProgress(ctx, tx, userID, day)
	if err != nil {
		return nil, err
	}
	count := progress[subject]
	_, err = tx.ExecContext(ctx,
		"INSERT INTO study_class_checkin_log (task_id,user_id,checkin_date,completed_count,note) VALUES (?,?,?,?,?) "+
			"ON DUPLICATE KEY UPDATE completed_count=?,note=?",
		taskID, userID, today, count, note, count, note)
	return gin.H{"checkedToday": true, "date": today}, err
}

func listCheckinMembers(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	classID, _, err := requireClass(c, ctx, tx, userID, false)
	if err != nil {
		return nil, err
	}
	taskID, err := studyID(c, "taskID")
	if err != nil {
		return nil, err
	}
	var exists int
	if err = tx.QueryRowContext(ctx, "SELECT 1 FROM study_class_checkin_task WHERE id=? AND class_id=?", taskID, classID).Scan(&exists); err != nil {
		return nil, err
	}
	today := statsToday().Format("2006-01-02")
	rows, err := tx.QueryContext(ctx,
		"SELECT m.user_id,u.username,EXISTS(SELECT 1 FROM study_class_checkin_log l WHERE l.task_id=? AND l.user_id=m.user_id AND l.checkin_date=?),"+
			"COALESCE((SELECT l.note FROM study_class_checkin_log l WHERE l.task_id=? AND l.user_id=m.user_id AND l.checkin_date=?),''),"+
			"(SELECT COUNT(*) FROM study_class_checkin_log l WHERE l.task_id=? AND l.user_id=m.user_id) "+
			"FROM study_class_member m JOIN "+userTable+" u ON u.id=m.user_id AND u.deleted_at IS NULL WHERE m.class_id=? ORDER BY 3 DESC, 5 DESC, m.user_id",
		taskID, today, taskID, today, taskID, classID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []gin.H{}
	for rows.Next() {
		var uid int64
		var username, note string
		var checkedToday bool
		var totalDays int
		if err = rows.Scan(&uid, &username, &checkedToday, &note, &totalDays); err != nil {
			return nil, err
		}
		items = append(items, gin.H{"userId": uid, "username": username, "checkedToday": checkedToday, "note": note, "totalDays": totalDays})
	}
	return items, rows.Err()
}

func listClassResources(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	classID, _, err := requireClass(c, ctx, tx, userID, false)
	if err != nil {
		return nil, err
	}
	kind := c.Query("kind")
	if kind != "" && kind != "note" && kind != "mindmap" && kind != "question" {
		return nil, invalidStudy("资源类型无效")
	}
	page, err := studyPage(c)
	if err != nil {
		return nil, err
	}
	_, paged := c.GetQuery("page")
	size := 12
	if !paged {
		size = 60
	}
	query := " FROM study_class_resource r JOIN " + userTable + " u ON u.id=r.shared_by WHERE r.class_id=?"
	args := []any{classID}
	if kind != "" {
		query += " AND r.kind=?"
		args = append(args, kind)
	}
	anchor, err := strconv.ParseInt(c.DefaultQuery("anchor", "0"), 10, 64)
	if err != nil || anchor < 0 {
		return nil, invalidStudy("资源分页位置无效")
	}
	if anchor > 0 {
		query += " AND r.id<=?"
		args = append(args, anchor)
	}
	var total int
	if err = tx.QueryRowContext(ctx, "SELECT COUNT(*),COALESCE(MAX(r.id),0)"+query, args...).Scan(&total, &anchor); err != nil {
		return nil, err
	}
	query = "SELECT r.id,r.shared_by,u.username,r.kind,r.source_id,r.title,r.summary,r.created_at " +
		query + " AND r.id<=? ORDER BY r.id DESC LIMIT ? OFFSET ?"
	args = append(args, anchor, size, (page-1)*size)
	rows, err := tx.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []gin.H{}
	for rows.Next() {
		var id, sharedBy, sourceID int64
		var sharerName, rKind, title, summary string
		var createdAt time.Time
		if err = rows.Scan(&id, &sharedBy, &sharerName, &rKind, &sourceID, &title, &summary, &createdAt); err != nil {
			return nil, err
		}
		items = append(items, gin.H{
			"id": id, "classId": classID, "sharedBy": sharedBy, "sharerName": sharerName,
			"kind": rKind, "sourceId": sourceID, "title": title, "summary": summary, "createdAt": createdAt.UTC(),
		})
	}
	if !paged {
		return items, rows.Err()
	}
	return gin.H{"items": items, "pageCount": (total + size - 1) / size, "anchor": anchor}, rows.Err()
}

// A shared snapshot and each private copy own separate bytes. Never resolve
// missing photos from a later version of the author's note.
func copyNotePhotos(ctx context.Context, tx *sql.Tx, note *diaryInput, owner int64, fromResource, toResource *int64) error {
	ids := make(map[string]string)
	for i, photo := range note.Photos {
		if id, ok := ids[photo.ID]; ok {
			note.Photos[i].ID = id
			continue
		}
		id, err := newDiaryPhotoID()
		if err != nil {
			return err
		}
		result, err := tx.ExecContext(ctx, `INSERT INTO diary_photo(id,owner_id,resource_id,content_type,bytes)
			SELECT ?,?,?,content_type,bytes FROM diary_photo
			WHERE id=? AND resource_id <=> ? AND (? IS NOT NULL OR owner_id=?)`, id, owner, toResource, photo.ID, fromResource, fromResource, owner)
		if err != nil {
			return err
		}
		if n, err := result.RowsAffected(); err != nil {
			return err
		} else if n != 1 {
			return invalidStudy("笔记图片已失效，请检查原笔记后重新共享")
		}
		ids[photo.ID] = id
		note.Photos[i].ID = id
	}
	missing := false
	note.Body = diaryTokenPattern.ReplaceAllStringFunc(note.Body, func(token string) string {
		id := strings.TrimSuffix(strings.TrimPrefix(token, "(photo:"), ")")
		replacement, ok := ids[id]
		if !ok {
			missing = true
			return token
		}
		return "(photo:" + replacement + ")"
	})
	if missing {
		return invalidStudy("笔记缺少图片，请检查原笔记后重新共享")
	}
	return nil
}

func shareClassResource(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	classID, _, err := requireClass(c, ctx, tx, userID, false)
	if err != nil {
		return nil, err
	}
	var in struct {
		Kind     string
		SourceID int64
	}
	if err = readStudyJSON(c, &in, false); err != nil {
		return nil, err
	}
	if in.SourceID < 1 {
		return nil, invalidStudy("请选择要共享的资源")
	}
	var title, summary string
	var snapshot []byte
	var note diaryInput
	switch in.Kind {
	case "note":
		entry, err := scanDiaryEntry(tx.QueryRowContext(ctx, selectDiaryEntry+" WHERE id=? AND owner_id=? AND deleted_at IS NULL", in.SourceID, userID))
		if err != nil {
			return nil, err
		}
		title = entry.Title
		if strings.TrimSpace(title) == "" {
			title = "无标题笔记"
		}
		summary = truncateText(diaryTokenPattern.ReplaceAllString(entry.Body, "[图片]"), 120)
		note = diaryInput{Title: title, Body: entry.Body, Date: entry.Date, EntryTime: entry.EntryTime, Paper: entry.Paper, PaperColor: entry.PaperColor, Mood: entry.Mood, Tags: entry.Tags, Photos: entry.Photos}
		snapshot = []byte("{}")
	case "mindmap":
		var subject, chapter, data string
		var tags []byte
		err = tx.QueryRowContext(ctx,
			"SELECT title,subject,chapter,tags,data FROM mind_map WHERE id=? AND owner_id=? AND is_official=0",
			in.SourceID, userID).Scan(&title, &subject, &chapter, &tags, &data)
		if err != nil {
			return nil, err
		}
		summary = strings.TrimSpace(subject + " " + chapter)
		snapshot, err = json.Marshal(gin.H{
			"title": title, "subject": subject, "chapter": chapter, "tags": json.RawMessage(tags), "data": data,
		})
	case "question":
		q, qErr := findCustomQuestion(ctx, tx, userID, in.SourceID)
		if qErr != nil {
			return nil, qErr
		}
		title = truncateText(q.Stem, 60)
		summary = q.Subject + " · " + q.Type
		snapshot, err = json.Marshal(q.customQuestionInput)
	default:
		return nil, invalidStudy("不支持的资源类型")
	}
	if err != nil {
		return nil, err
	}
	res, err := tx.ExecContext(ctx,
		"INSERT INTO study_class_resource (class_id,shared_by,kind,source_id,title,summary,snapshot,created_at) VALUES (?,?,?,?,?,?,?,UTC_TIMESTAMP(3))",
		classID, userID, in.Kind, in.SourceID, truncateText(title, 180), truncateText(summary, 480), string(snapshot))
	if err != nil {
		return nil, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return nil, err
	}
	if in.Kind == "note" {
		if err = copyNotePhotos(ctx, tx, &note, userID, nil, &id); err != nil {
			return nil, err
		}
		snapshot, err = json.Marshal(note)
		if err != nil {
			return nil, err
		}
		if _, err = tx.ExecContext(ctx, "UPDATE study_class_resource SET snapshot=? WHERE id=?", snapshot, id); err != nil {
			return nil, err
		}
	}
	return gin.H{"id": id, "classId": classID, "kind": in.Kind, "title": title, "summary": summary}, err
}

func readClassResource(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	classID, _, err := requireClass(c, ctx, tx, userID, false)
	if err != nil {
		return nil, err
	}
	resID, err := studyID(c, "resourceID")
	if err != nil {
		return nil, err
	}
	var sharedBy, sourceID int64
	var sharerName, kind, title, summary, snapshot string
	var createdAt time.Time
	err = tx.QueryRowContext(ctx,
		"SELECT r.shared_by,u.username,r.kind,r.source_id,r.title,r.summary,r.snapshot,r.created_at "+
			"FROM study_class_resource r JOIN "+userTable+" u ON u.id=r.shared_by WHERE r.id=? AND r.class_id=?",
		resID, classID).Scan(&sharedBy, &sharerName, &kind, &sourceID, &title, &summary, &snapshot, &createdAt)
	if err != nil {
		return nil, err
	}
	return gin.H{
		"id": resID, "classId": classID, "sharedBy": sharedBy, "sharerName": sharerName,
		"kind": kind, "sourceId": sourceID, "title": title, "summary": summary,
		"snapshot": json.RawMessage(snapshot), "createdAt": createdAt.UTC(),
	}, nil
}

func copyClassResource(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	classID, _, err := requireClass(c, ctx, tx, userID, false)
	if err != nil {
		return nil, err
	}
	resID, err := studyID(c, "resourceID")
	if err != nil {
		return nil, err
	}
	var kind, snapshot string
	if err = tx.QueryRowContext(ctx, "SELECT kind,snapshot FROM study_class_resource WHERE id=? AND class_id=?", resID, classID).Scan(&kind, &snapshot); err != nil {
		return nil, err
	}
	switch kind {
	case "note":
		var note diaryInput
		if err = json.Unmarshal([]byte(snapshot), &note); err != nil {
			return nil, err
		}
		if err = copyNotePhotos(ctx, tx, &note, userID, &resID, nil); err != nil {
			return nil, err
		}
		note.Date = statsToday().Format(time.DateOnly)
		note.EntryTime = ""
		if note.Photos == nil {
			note.Photos = []diaryPhoto{}
		}
		entry, err := insertDiaryEntry(ctx, tx, userID, note)
		if err != nil {
			return nil, err
		}
		return gin.H{"kind": kind, "id": entry.ID}, nil
	case "mindmap":
		var p struct {
			Title   string          `json:"title"`
			Subject string          `json:"subject"`
			Chapter string          `json:"chapter"`
			Tags    json.RawMessage `json:"tags"`
			Data    string          `json:"data"`
		}
		if err = json.Unmarshal([]byte(snapshot), &p); err != nil {
			return nil, err
		}
		tags := string(p.Tags)
		if tags == "" {
			tags = "[]"
		}
		res, err := tx.ExecContext(ctx,
			"INSERT INTO mind_map (owner_id,is_official,official_key,subject,chapter,title,tags,sort_order,data,created_at,updated_at) VALUES (?,0,NULL,?,?,?,?,0,?,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))",
			userID, p.Subject, p.Chapter, p.Title, tags, p.Data)
		if err != nil {
			return nil, err
		}
		id, _ := res.LastInsertId()
		return gin.H{"kind": kind, "id": id}, nil
	case "question":
		var q customQuestionInput
		if err = json.Unmarshal([]byte(snapshot), &q); err != nil {
			return nil, err
		}
		content, err := json.Marshal(q.customContent)
		if err != nil {
			return nil, err
		}
		res, err := tx.ExecContext(ctx,
			"INSERT INTO custom_question (owner_id,question_type,subject,difficulty,stem,content) VALUES (?,?,?,?,?,?)",
			userID, q.Type, q.Subject, q.Difficulty, q.Stem, content)
		if err != nil {
			return nil, err
		}
		id, _ := res.LastInsertId()
		return gin.H{"kind": kind, "id": id}, nil
	default:
		return nil, invalidStudy("不支持的资源类型")
	}
}

func nullableString(s string) any {
	if s == "" {
		return nil
	}
	return s
}

func deleteClassResource(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	classID, role, err := requireClass(c, ctx, tx, userID, false)
	if err != nil {
		return nil, err
	}
	resID, err := studyID(c, "resourceID")
	if err != nil {
		return nil, err
	}
	var sharedBy int64
	if err = tx.QueryRowContext(ctx, "SELECT shared_by FROM study_class_resource WHERE id=? AND class_id=?", resID, classID).Scan(&sharedBy); err != nil {
		return nil, err
	}
	if sharedBy != userID && !managesClass(role) {
		return nil, forbiddenStudy()
	}
	_, err = tx.ExecContext(ctx, "DELETE FROM study_class_resource WHERE id=? AND class_id=?", resID, classID)
	return gin.H{"deleted": true}, err
}

func listClassDiscussions(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	classID, _, err := requireClass(c, ctx, tx, userID, false)
	if err != nil {
		return nil, err
	}
	page, err := studyPage(c)
	if err != nil {
		return nil, err
	}
	query := "SELECT d.id,d.paper_id,COALESCE(p.title,''),d.question_no,d.author_id,u.username,d.title,d.content,d.pinned,d.resolved," +
		"(SELECT COUNT(*) FROM study_class_comment cm WHERE cm.discussion_id=d.id),d.created_at,d.updated_at " +
		"FROM study_class_discussion d JOIN " + userTable + " u ON u.id=d.author_id " +
		"LEFT JOIN study_paper p ON p.id=d.paper_id WHERE d.class_id=?"
	args := []any{classID}
	if pid := c.Query("paperId"); pid != "" {
		paperID, parseErr := strconv.ParseInt(pid, 10, 64)
		if parseErr != nil || paperID < 1 {
			return nil, invalidStudy("任务参数无效")
		}
		query += " AND d.paper_id=?"
		args = append(args, paperID)
	}
	query += " ORDER BY d.pinned DESC, d.id DESC LIMIT 21 OFFSET ?"
	args = append(args, (page-1)*20)
	rows, err := tx.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []gin.H{}
	for rows.Next() {
		var id, authorID int64
		var paperID *int64
		var questionNo *int
		var paperTitle, authorName, title, content string
		var pinned, resolved bool
		var commentCount int
		var createdAt, updatedAt time.Time
		if err = rows.Scan(&id, &paperID, &paperTitle, &questionNo, &authorID, &authorName, &title, &content, &pinned, &resolved, &commentCount, &createdAt, &updatedAt); err != nil {
			return nil, err
		}
		items = append(items, gin.H{
			"id": id, "classId": classID, "paperId": paperID, "paperTitle": paperTitle, "questionNo": questionNo,
			"authorId": authorID, "authorName": authorName, "title": title, "content": content,
			"pinned": pinned, "resolved": resolved, "commentCount": commentCount,
			"createdAt": createdAt.UTC(), "updatedAt": updatedAt.UTC(),
		})
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	count := len(items)
	return gin.H{"items": items[:min(count, 20)], "hasMore": count > 20}, nil
}

func createClassDiscussion(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	classID, _, err := requireClass(c, ctx, tx, userID, false)
	if err != nil {
		return nil, err
	}
	var in struct {
		Title      string
		Content    string
		PaperID    *int64
		QuestionNo *int
	}
	if err = readStudyJSON(c, &in, false); err != nil {
		return nil, err
	}
	in.Title = strings.TrimSpace(in.Title)
	in.Content = strings.TrimSpace(in.Content)
	if in.Title == "" || utf8.RuneCountInString(in.Title) > 150 || in.Content == "" || utf8.RuneCountInString(in.Content) > 5000 {
		return nil, invalidStudy("请填写讨论标题（1-150字）和内容（1-5000字）")
	}
	if in.PaperID != nil {
		var pClass int64
		if err = tx.QueryRowContext(ctx, "SELECT class_id FROM study_paper WHERE id=?", *in.PaperID).Scan(&pClass); err != nil || pClass != classID {
			return nil, invalidStudy("关联的任务不属于当前班级")
		}
	}
	if in.QuestionNo != nil && (*in.QuestionNo < 1 || *in.QuestionNo > 200) {
		return nil, invalidStudy("题号无效")
	}
	res, err := tx.ExecContext(ctx,
		"INSERT INTO study_class_discussion (class_id,paper_id,question_no,author_id,title,content) VALUES (?,?,?,?,?,?)",
		classID, in.PaperID, in.QuestionNo, userID, in.Title, in.Content)
	if err != nil {
		return nil, err
	}
	id, err := res.LastInsertId()
	return gin.H{"id": id, "classId": classID, "title": in.Title}, err
}

func readClassDiscussion(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	classID, _, err := requireClass(c, ctx, tx, userID, false)
	if err != nil {
		return nil, err
	}
	discID, err := studyID(c, "discussionID")
	if err != nil {
		return nil, err
	}
	var authorID int64
	var paperID *int64
	var questionNo *int
	var paperTitle, authorName, title, content string
	var pinned, resolved bool
	var createdAt, updatedAt time.Time
	err = tx.QueryRowContext(ctx,
		"SELECT d.paper_id,COALESCE(p.title,''),d.question_no,d.author_id,u.username,d.title,d.content,d.pinned,d.resolved,d.created_at,d.updated_at "+
			"FROM study_class_discussion d JOIN "+userTable+" u ON u.id=d.author_id "+
			"LEFT JOIN study_paper p ON p.id=d.paper_id WHERE d.id=? AND d.class_id=?",
		discID, classID).Scan(&paperID, &paperTitle, &questionNo, &authorID, &authorName, &title, &content, &pinned, &resolved, &createdAt, &updatedAt)
	if err != nil {
		return nil, err
	}
	rows, err := tx.QueryContext(ctx,
		"SELECT cm.id,cm.author_id,u.username,cm.content,cm.is_featured,cm.created_at "+
			"FROM study_class_comment cm JOIN "+userTable+" u ON u.id=cm.author_id "+
			"WHERE cm.discussion_id=? ORDER BY cm.is_featured DESC, cm.id ASC", discID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	comments := []gin.H{}
	for rows.Next() {
		var cid, cAuthor int64
		var cAuthorName, cContent string
		var featured bool
		var cCreated time.Time
		if err = rows.Scan(&cid, &cAuthor, &cAuthorName, &cContent, &featured, &cCreated); err != nil {
			return nil, err
		}
		comments = append(comments, gin.H{
			"id": cid, "authorId": cAuthor, "authorName": cAuthorName,
			"content": cContent, "isFeatured": featured, "createdAt": cCreated.UTC(),
		})
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	return gin.H{
		"id": discID, "classId": classID, "paperId": paperID, "paperTitle": paperTitle, "questionNo": questionNo,
		"authorId": authorID, "authorName": authorName, "title": title, "content": content,
		"pinned": pinned, "resolved": resolved, "createdAt": createdAt.UTC(), "updatedAt": updatedAt.UTC(),
		"comments": comments,
	}, nil
}

func updateClassDiscussion(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	classID, role, err := requireClass(c, ctx, tx, userID, false)
	if err != nil {
		return nil, err
	}
	discID, err := studyID(c, "discussionID")
	if err != nil {
		return nil, err
	}
	var authorID int64
	var pinned, resolved bool
	if err = tx.QueryRowContext(ctx, "SELECT author_id,pinned,resolved FROM study_class_discussion WHERE id=? AND class_id=?", discID, classID).Scan(&authorID, &pinned, &resolved); err != nil {
		return nil, err
	}
	var in struct {
		Pinned   *bool
		Resolved *bool
	}
	if err = readStudyJSON(c, &in, false); err != nil {
		return nil, err
	}
	if in.Pinned != nil {
		if !managesClass(role) {
			return nil, forbiddenStudy()
		}
		pinned = *in.Pinned
	}
	if in.Resolved != nil {
		if !managesClass(role) && authorID != userID {
			return nil, forbiddenStudy()
		}
		resolved = *in.Resolved
	}
	_, err = tx.ExecContext(ctx, "UPDATE study_class_discussion SET pinned=?,resolved=? WHERE id=? AND class_id=?", pinned, resolved, discID, classID)
	return gin.H{"id": discID, "pinned": pinned, "resolved": resolved}, err
}

func deleteClassDiscussion(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	classID, role, err := requireClass(c, ctx, tx, userID, false)
	if err != nil {
		return nil, err
	}
	discID, err := studyID(c, "discussionID")
	if err != nil {
		return nil, err
	}
	var authorID int64
	if err = tx.QueryRowContext(ctx, "SELECT author_id FROM study_class_discussion WHERE id=? AND class_id=?", discID, classID).Scan(&authorID); err != nil {
		return nil, err
	}
	if authorID != userID && !managesClass(role) {
		return nil, forbiddenStudy()
	}
	_, err = tx.ExecContext(ctx, "DELETE FROM study_class_discussion WHERE id=? AND class_id=?", discID, classID)
	return gin.H{"deleted": true}, err
}

func createDiscussionComment(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	classID, _, err := requireClass(c, ctx, tx, userID, false)
	if err != nil {
		return nil, err
	}
	discID, err := studyID(c, "discussionID")
	if err != nil {
		return nil, err
	}
	var exists int
	if err = tx.QueryRowContext(ctx, "SELECT 1 FROM study_class_discussion WHERE id=? AND class_id=?", discID, classID).Scan(&exists); err != nil {
		return nil, err
	}
	var in struct{ Content string }
	if err = readStudyJSON(c, &in, false); err != nil {
		return nil, err
	}
	in.Content = strings.TrimSpace(in.Content)
	if in.Content == "" || utf8.RuneCountInString(in.Content) > 3000 {
		return nil, invalidStudy("回复内容须为 1-3000 字")
	}
	res, err := tx.ExecContext(ctx, "INSERT INTO study_class_comment (discussion_id,author_id,content) VALUES (?,?,?)", discID, userID, in.Content)
	if err != nil {
		return nil, err
	}
	cid, _ := res.LastInsertId()
	return gin.H{"id": cid, "discussionId": discID}, nil
}

func featureDiscussionComment(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64) (any, error) {
	classID, _, err := requireClass(c, ctx, tx, userID, true)
	if err != nil {
		return nil, err
	}
	discID, err := studyID(c, "discussionID")
	if err != nil {
		return nil, err
	}
	cmID, err := studyID(c, "commentID")
	if err != nil {
		return nil, err
	}
	var in struct{ IsFeatured *bool }
	if err = readStudyJSON(c, &in, false); err != nil {
		return nil, err
	}
	if in.IsFeatured == nil {
		return nil, invalidStudy("请选择精华状态")
	}
	var exists int
	if err = tx.QueryRowContext(ctx,
		"SELECT 1 FROM study_class_comment cm JOIN study_class_discussion d ON d.id=cm.discussion_id WHERE cm.id=? AND cm.discussion_id=? AND d.class_id=?",
		cmID, discID, classID).Scan(&exists); err != nil {
		return nil, err
	}
	if _, err = tx.ExecContext(ctx, "UPDATE study_class_comment SET is_featured=? WHERE id=?", *in.IsFeatured, cmID); err != nil {
		return nil, err
	}
	return gin.H{"id": cmID, "isFeatured": *in.IsFeatured}, nil
}
