package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

type practiceAnswer struct {
	Pick string `json:"pick"`
	OK   *bool  `json:"ok"`
	At   int64  `json:"at"`
}

type practiceWrong struct {
	ID      string               `json:"id"`
	Pick    string               `json:"pick"`
	At      int64                `json:"at"`
	EventAt int64                `json:"eventAt,omitempty"`
	Source  *practiceWrongSource `json:"source,omitempty"`
}

type practiceWrongSource struct {
	Key   string `json:"key"`
	Title string `json:"title"`
}

type practiceRound struct {
	ID      string                    `json:"id"`
	Answers map[string]practiceAnswer `json:"answers"`
}

type practiceSnapshot struct {
	Round     *practiceRound            `json:"round"`
	Answers   map[string]practiceAnswer `json:"answers"`
	Wrong     []practiceWrong           `json:"wrong"`
	Favorites []string                  `json:"favorites"`
}

type practiceChange struct {
	OK               bool `json:"ok"`
	AddedToWrong     bool `json:"addedToWrong"`
	RemovedFromWrong bool `json:"removedFromWrong"`
}

type practiceQuestionHistoryItem struct {
	Pick   string `json:"pick"`
	OK     *bool  `json:"ok"`
	At     int64  `json:"at"`
	Source string `json:"source"`
}

type practiceAction func(*gin.Context, context.Context, *sql.Tx, int64, *practiceChange) error

var submissionIDPattern = regexp.MustCompile("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")

func practiceRoutes(router *gin.Engine, db *sql.DB, secret []byte) {
	router.GET("/api/me/practice", practiceEndpoint(db, secret, nil))
	router.GET("/api/me/practice/questions/:qid/history", questionHistoryEndpoint(db, secret))
	router.POST("/api/me/practice/round", practiceEndpoint(db, secret, startPracticeRound))
	router.POST("/api/answers", practiceEndpoint(db, secret, submitPracticeAnswer))
	router.PUT("/api/wrongbook/:qid", practiceEndpoint(db, secret, addPracticeWrong))
	router.DELETE("/api/wrongbook/:qid", practiceEndpoint(db, secret, removePracticeWrong))
	router.POST("/api/favorites/:qid", practiceEndpoint(db, secret, addPracticeFavorite))
	router.DELETE("/api/favorites/:qid", practiceEndpoint(db, secret, removePracticeFavorite))
}

func practiceEndpoint(db *sql.DB, secret []byte, action practiceAction) gin.HandlerFunc {
	return func(c *gin.Context) {
		id, version, ok := authenticate(c, secret)
		if !ok {
			unauthorized(c)
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
		defer cancel()
		tx, err := db.BeginTx(ctx, nil)
		if err != nil {
			accountFailure(c, err)
			return
		}
		defer tx.Rollback()
		// Serialize writes for the same account, including credential changes.
		query := "SELECT 1 FROM " + userTable + " WHERE id=? AND session_version=? AND deleted_at IS NULL"
		if action != nil {
			query += " FOR UPDATE"
		} else {
			// Defer the snapshot until concurrent releases have finished.
			query += " FOR SHARE"
		}
		var active int
		if err = tx.QueryRowContext(ctx, query, id, version).Scan(&active); err != nil {
			accountFailure(c, err)
			return
		}
		var change practiceChange
		if action == nil {
			if err = releaseStudyWrongBook(ctx, tx, id); err != nil {
				accountFailure(c, err)
				return
			}
		} else {
			if err = action(c, ctx, tx, id, &change); err != nil {
				accountFailure(c, err)
				return
			}
			if c.Writer.Written() {
				return
			}
		}
		snapshot, err := readPractice(ctx, tx, id)
		if err != nil {
			accountFailure(c, err)
			return
		}
		if err = tx.Commit(); err != nil {
			accountFailure(c, err)
			return
		}
		if action == nil {
			c.JSON(http.StatusOK, response{Data: snapshot})
		} else {
			c.JSON(http.StatusOK, response{Data: gin.H{"practice": snapshot, "result": change}})
		}
	}
}

func readPractice(ctx context.Context, tx *sql.Tx, userID int64) (practiceSnapshot, error) {
	snapshot := practiceSnapshot{Answers: map[string]practiceAnswer{}, Wrong: []practiceWrong{}, Favorites: []string{}}
	var err error
	snapshot.Answers, err = readPracticeAnswers(ctx, tx, userID, nil)
	if err != nil {
		return snapshot, err
	}
	activeRound, err := readActivePracticeRound(ctx, tx, userID)
	if err != nil {
		return snapshot, err
	}
	if activeRound.Valid {
		answers, err := readPracticeAnswers(ctx, tx, userID, &activeRound.String)
		if err != nil {
			return snapshot, err
		}
		snapshot.Round = &practiceRound{ID: activeRound.String, Answers: answers}
	}
	err = scanPracticeRows(ctx, tx, `SELECT question_id,chosen,created_at,event_at,source_key,source_title FROM wrong_book WHERE user_id=? ORDER BY created_at DESC,question_id`,
		func(rows *sql.Rows) error {
			var item practiceWrong
			var at time.Time
			var event sql.NullTime
			var key, title sql.NullString
			if err := rows.Scan(&item.ID, &item.Pick, &at, &event, &key, &title); err != nil {
				return err
			}
			item.At = at.UTC().UnixMilli()
			if event.Valid {
				item.EventAt = event.Time.UnixMilli()
			}
			if key.Valid && title.Valid {
				item.Source = &practiceWrongSource{Key: key.String, Title: title.String}
			}
			snapshot.Wrong = append(snapshot.Wrong, item)
			return nil
		}, userID)
	if err != nil {
		return snapshot, err
	}
	snapshot.Favorites, err = practiceFavorites(ctx, tx, userID)
	return snapshot, err
}

func practiceFavorites(ctx context.Context, tx *sql.Tx, userID int64) ([]string, error) {
	favorites := []string{}
	err := scanPracticeRows(ctx, tx, "SELECT question_id FROM favorite WHERE user_id=? ORDER BY question_id",
		func(rows *sql.Rows) error {
			var id string
			if err := rows.Scan(&id); err != nil {
				return err
			}
			favorites = append(favorites, id)
			return nil
		}, userID)
	return favorites, err
}

func readActivePracticeRound(ctx context.Context, tx *sql.Tx, userID int64) (sql.NullString, error) {
	var round sql.NullString
	err := tx.QueryRowContext(ctx, "SELECT (SELECT practice_round_id FROM user_setting WHERE user_id=?)", userID).Scan(&round)
	return round, err
}

func startPracticeRound(_ *gin.Context, ctx context.Context, tx *sql.Tx, userID int64, _ *practiceChange) error {
	_, err := tx.ExecContext(ctx, "INSERT INTO user_setting (user_id,practice_round_id) VALUES (?,UUID()) ON DUPLICATE KEY UPDATE practice_round_id=UUID()", userID)
	return err
}

func isDeferredGradingRound(ctx context.Context, tx *sql.Tx, userID int64, roundID string) (bool, error) {
	var deferred bool
	err := tx.QueryRowContext(ctx,
		"SELECT COALESCE(JSON_UNQUOTE(JSON_EXTRACT(settings,'$.gradingMode')),'instant')='after_submit' "+
			"FROM practice_attempt WHERE id=? AND user_id=? AND submitted_at IS NULL",
		roundID, userID,
	).Scan(&deferred)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return deferred, err
}

func writtenGradeStatus(raw []byte) (string, *bool, error) {
	var grade practiceWrittenGrade
	if len(raw) > 0 {
		if err := json.Unmarshal(raw, &grade); err != nil {
			return "", nil, err
		}
	}
	if grade.Score != nil && grade.MaxScore > 0 {
		return fmt.Sprintf("%d/%d", *grade.Score, grade.MaxScore), new(*grade.Score == grade.MaxScore), nil
	}
	// Older records only carry marks on individual parts.
	totalScore, totalMax := 0, 0
	for _, part := range grade.Parts {
		if part.MaxScore <= 0 || part.Score == nil {
			return "已作答", nil, nil
		}
		totalMax += part.MaxScore
		totalScore += *part.Score
	}
	if totalMax == 0 {
		return "已作答", nil, nil
	}
	return fmt.Sprintf("%d/%d", totalScore, totalMax), new(totalScore == totalMax), nil
}

func readPracticeAnswers(ctx context.Context, tx *sql.Tx, userID int64, roundID *string) (map[string]practiceAnswer, error) {
	answers := make(map[string]practiceAnswer)
	filter := "user_id=?"
	args := []any{userID}
	if roundID != nil {
		filter += " AND practice_round_id=?"
		args = append(args, *roundID)
	} else {
		filter += " AND NOT EXISTS (SELECT 1 FROM practice_attempt pa WHERE pa.id=answer_record.practice_round_id " +
			"AND pa.user_id=answer_record.user_id AND pa.submitted_at IS NULL " +
			"AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(pa.settings,'$.gradingMode')),'instant')='after_submit')"
	}
	err := scanPracticeRows(ctx, tx, "SELECT a.question_id,a.chosen,a.is_correct,a.created_at FROM answer_record a JOIN "+
		"(SELECT MAX(id) AS id FROM answer_record WHERE "+filter+" GROUP BY question_id) latest ON latest.id=a.id",
		func(rows *sql.Rows) error {
			var id string
			var at time.Time
			var answer practiceAnswer
			if err := rows.Scan(&id, &answer.Pick, &answer.OK, &at); err != nil {
				return err
			}
			answer.At = at.UTC().UnixMilli()
			answers[id] = answer
			return nil
		}, args...)
	if err != nil || roundID != nil {
		return answers, err
	}
	err = scanPracticeRows(ctx, tx, `WITH latest AS (
			SELECT w.question_id,pa.id,pa.submitted_at,
				ROW_NUMBER() OVER(PARTITION BY w.question_id ORDER BY pa.submitted_at DESC,pa.id DESC) AS rn
			FROM practice_attempt pa JOIN practice_written_answer w ON w.attempt_id=pa.id
			WHERE pa.user_id=? AND pa.submitted_at IS NOT NULL AND pa.result_deleted_at IS NULL
		)
		SELECT l.question_id,w.grade,l.submitted_at FROM latest l
		JOIN practice_written_answer w ON w.attempt_id=l.id AND w.question_id=l.question_id
		WHERE l.rn=1`,
		func(rows *sql.Rows) error {
			var id string
			var gradeRaw []byte
			var at time.Time
			if err := rows.Scan(&id, &gradeRaw, &at); err != nil {
				return err
			}
			ms := at.UTC().UnixMilli()
			if existing, exists := answers[id]; exists && existing.At > ms {
				return nil
			}
			pick, ok, err := writtenGradeStatus(gradeRaw)
			if err != nil {
				return err
			}
			answers[id] = practiceAnswer{Pick: pick, OK: ok, At: ms}
			return nil
		}, userID)
	return answers, err
}

func scanPracticeRows(ctx context.Context, tx *sql.Tx, query string, scan func(*sql.Rows) error, args ...any) error {
	rows, err := tx.QueryContext(ctx, query, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		if err = scan(rows); err != nil {
			return err
		}
	}
	return rows.Err()
}

func submitPracticeAnswer(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64, change *practiceChange) error {
	var input struct {
		QuestionID   string
		Pick         string
		SubmissionID string
		RoundID      *string
	}
	if !bindAccountInput(c, &input) {
		return nil
	}
	if len(input.QuestionID) > 64 || len(input.Pick) != 1 || !submissionIDPattern.MatchString(input.SubmissionID) {
		badAccountInput(c, "题目、选项或提交编号无效")
		return nil
	}
	var oldQuestion, oldPick string
	var oldRound sql.NullString
	err := tx.QueryRowContext(ctx, "SELECT question_id,chosen,is_correct,practice_round_id FROM answer_record WHERE user_id=? AND submission_id=? "+
		"UNION ALL SELECT question_id,chosen,FALSE,attempt_id FROM practice_answer_draft WHERE user_id=? AND submission_id=? LIMIT 1",
		userID, input.SubmissionID, userID, input.SubmissionID).Scan(&oldQuestion, &oldPick, &change.OK, &oldRound)
	if err == nil {
		if input.QuestionID != oldQuestion || input.Pick != oldPick || oldRound.Valid != (input.RoundID != nil) || (input.RoundID != nil && oldRound.String != *input.RoundID) {
			c.JSON(http.StatusConflict, response{Code: 40902, Message: "提交编号已用于另一份答案"})
			return nil
		}
		if change.OK && oldRound.Valid {
			deferred, err := isDeferredGradingRound(ctx, tx, userID, oldRound.String)
			change.OK = !deferred
			return err
		}
		return nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	var deferred bool
	if input.RoundID != nil {
		if deferred, err = validatePracticeAnswerRound(c, ctx, tx, userID, *input.RoundID, input.QuestionID); err != nil || c.Writer.Written() {
			return err
		}
	}
	var allowed bool
	var answer string
	err = tx.QueryRowContext(ctx, "SELECT answer, JSON_CONTAINS(choices,JSON_QUOTE(?)) FROM practice_question WHERE id=?",
		input.Pick, input.QuestionID).Scan(&answer, &allowed)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && !allowed) {
		badAccountInput(c, "题目或选项无效")
		return nil
	}
	if err != nil {
		return err
	}
	now := time.Now().UTC().Truncate(time.Millisecond)
	if deferred {
		_, err = tx.ExecContext(ctx, "INSERT INTO practice_answer_draft (user_id,attempt_id,question_id,submission_id,chosen,created_at) VALUES (?,?,?,?,?,?)",
			userID, *input.RoundID, input.QuestionID, input.SubmissionID, input.Pick, now)
		return err
	}
	change.OK = input.Pick == answer
	if _, err = tx.ExecContext(ctx, "INSERT INTO answer_record (user_id,question_id,submission_id,chosen,is_correct,created_at,practice_round_id) VALUES (?,?,?,?,?,?,?)",
		userID, input.QuestionID, input.SubmissionID, input.Pick, change.OK, now, input.RoundID); err != nil {
		return err
	}
	if change.OK {
		result, err := deletePracticeWrong(ctx, tx, userID, input.QuestionID)
		if err != nil {
			return err
		}
		count, err := result.RowsAffected()
		change.RemovedFromWrong = count > 0
		return err
	}
	var auto bool
	if err = tx.QueryRowContext(ctx, "SELECT COALESCE((SELECT wrongbook_auto FROM user_setting WHERE user_id=?),1)", userID).Scan(&auto); err != nil {
		return err
	}
	if auto {
		err = putPracticeWrong(ctx, tx, userID, input.QuestionID, input.Pick, now, input.RoundID)
		change.AddedToWrong = err == nil
	}
	return err
}

type wrongBookEvent struct {
	userID           int64
	questionID, pick string
	at               time.Time
	source           practiceWrongSource
}

func writeWrongEvents(ctx context.Context, tx *sql.Tx, events []wrongBookEvent) (sql.Result, error) {
	args := make([]any, 0, len(events)*6)
	for _, e := range events {
		args = append(args, e.userID, e.questionID, e.pick, e.at, e.source.Key, e.source.Title)
	}
	// Compare against the original timestamp before updating it in the final assignment.
	return tx.ExecContext(ctx, `INSERT INTO wrong_book(user_id,question_id,chosen,created_at,event_at,source_key,source_title) VALUES `+
		strings.TrimSuffix(strings.Repeat("(?,?,?,UTC_TIMESTAMP(3),?,?,?),", len(events)), ",")+` AS incoming
		ON DUPLICATE KEY UPDATE
		chosen=IF(wrong_book.event_at IS NULL OR incoming.event_at>wrong_book.event_at,incoming.chosen,wrong_book.chosen),
		source_key=IF(wrong_book.event_at IS NULL OR incoming.event_at>wrong_book.event_at,incoming.source_key,wrong_book.source_key),
		source_title=IF(wrong_book.event_at IS NULL OR incoming.event_at>wrong_book.event_at,incoming.source_title,wrong_book.source_title),
		event_at=IF(wrong_book.event_at IS NULL OR incoming.event_at>wrong_book.event_at,incoming.event_at,wrong_book.event_at)`, args...)
}

func putPracticeWrong(ctx context.Context, tx *sql.Tx, userID int64, questionID, pick string, at time.Time, roundID *string) error {
	source := practiceWrongSource{Key: "single", Title: "单题练习"}
	if roundID != nil {
		err := tx.QueryRowContext(ctx, "SELECT paper_key,paper_title FROM practice_attempt WHERE user_id=? AND id=?", userID, *roundID).Scan(&source.Key, &source.Title)
		if errors.Is(err, sql.ErrNoRows) {
			source = practiceWrongSource{Key: "round", Title: "轮次练习"}
		} else if err != nil {
			return err
		}
	}
	_, err := writeWrongEvents(ctx, tx, []wrongBookEvent{{userID, questionID, pick, at, source}})
	return err
}

func addPracticeWrong(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64, _ *practiceChange) error {
	questionID := c.Param("qid")
	var pick string
	var correct bool
	var at time.Time
	var round *string
	err := tx.QueryRowContext(ctx, "SELECT chosen,is_correct,created_at,practice_round_id FROM answer_record WHERE user_id=? AND question_id=? ORDER BY id DESC LIMIT 1",
		userID, questionID).Scan(&pick, &correct, &at, &round)
	if errors.Is(err, sql.ErrNoRows) {
		err = tx.QueryRowContext(ctx, `SELECT pa.id,pa.submitted_at FROM practice_written_answer w JOIN practice_attempt pa ON pa.id=w.attempt_id
			WHERE pa.user_id=? AND w.question_id=? AND pa.submitted_at IS NOT NULL AND pa.result_deleted_at IS NULL
			ORDER BY pa.submitted_at DESC,pa.id DESC LIMIT 1`, userID, questionID).Scan(&round, &at)
		if errors.Is(err, sql.ErrNoRows) {
			badAccountInput(c, "只能收录最近一次答错的题目")
			return nil
		}
	}
	if err == nil && correct {
		badAccountInput(c, "只能收录最近一次答错的题目")
		return nil
	}
	if err != nil {
		return err
	}
	return putPracticeWrong(ctx, tx, userID, questionID, pick, at, round)
}

func deletePracticeWrong(ctx context.Context, tx *sql.Tx, userID int64, questionID string) (sql.Result, error) {
	return clearPracticeWrongs(ctx, tx, userID, []any{questionID})
}

func clearPracticeWrongs(ctx context.Context, tx *sql.Tx, userID int64, ids []any) (sql.Result, error) {
	args := append([]any{userID}, ids...)
	marks := strings.TrimSuffix(strings.Repeat("?,", len(ids)), ",")
	// Keep the clear even when the older class submission has not been released yet.
	if _, err := tx.ExecContext(ctx, `INSERT INTO wrong_book_clear(user_id,question_id,cleared_at)
        SELECT ?,id,UTC_TIMESTAMP(3) FROM practice_question WHERE id IN (`+marks+`)
        ON DUPLICATE KEY UPDATE cleared_at=GREATEST(cleared_at,UTC_TIMESTAMP(3))`, args...); err != nil {
		return nil, err
	}
	return tx.ExecContext(ctx, "DELETE FROM wrong_book WHERE user_id=? AND question_id IN ("+marks+")", args...)
}

func removePracticeWrong(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64, _ *practiceChange) error {
	_, err := deletePracticeWrong(ctx, tx, userID, c.Param("qid"))
	return err
}

func addPracticeFavorite(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64, _ *practiceChange) error {
	questionID := c.Param("qid")
	var id string
	err := tx.QueryRowContext(ctx, "SELECT id FROM practice_question WHERE id=?", questionID).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		badAccountInput(c, "题目不存在")
		return nil
	}
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, "INSERT INTO favorite (user_id,question_id) VALUES (?,?) ON DUPLICATE KEY UPDATE user_id=?", userID, id, userID)
	return err
}

func removePracticeFavorite(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64, _ *practiceChange) error {
	_, err := tx.ExecContext(ctx, "DELETE FROM favorite WHERE user_id=? AND question_id=?", userID, c.Param("qid"))
	return err
}

func questionHistoryEndpoint(db *sql.DB, secret []byte) gin.HandlerFunc {
	return func(c *gin.Context) {
		id, version, ok := authenticate(c, secret)
		if !ok {
			unauthorized(c)
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
		defer cancel()
		var active int
		err := db.QueryRowContext(ctx,
			"SELECT 1 FROM "+userTable+" WHERE id=? AND session_version=? AND deleted_at IS NULL",
			id, version,
		).Scan(&active)
		if err != nil {
			accountFailure(c, err)
			return
		}
		items, err := readQuestionHistory(ctx, db, id, c.Param("qid"))
		if err != nil {
			accountFailure(c, err)
			return
		}
		c.JSON(http.StatusOK, response{Data: gin.H{"items": items}})
	}
}

func readQuestionHistory(ctx context.Context, db *sql.DB, userID int64, questionID string) ([]practiceQuestionHistoryItem, error) {
	rows, err := db.QueryContext(ctx, `
		SELECT r.chosen, r.is_correct, r.created_at, a.paper_title
		FROM answer_record r
		LEFT JOIN practice_attempt a ON a.id = r.practice_round_id AND a.user_id = r.user_id
		WHERE r.user_id = ? AND r.question_id = ?
		ORDER BY r.id DESC`,
		userID, questionID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []practiceQuestionHistoryItem{}
	for rows.Next() {
		var item practiceQuestionHistoryItem
		var at time.Time
		var paperTitle sql.NullString
		if err := rows.Scan(&item.Pick, &item.OK, &at, &paperTitle); err != nil {
			return nil, err
		}
		item.At = at.UTC().UnixMilli()
		if paperTitle.Valid && paperTitle.String != "" {
			item.Source = paperTitle.String
		} else {
			item.Source = "单题练习"
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	wRows, err := db.QueryContext(ctx, `
		SELECT w.grade, a.submitted_at, a.paper_title
		FROM practice_written_answer w
		JOIN practice_attempt a ON a.id = w.attempt_id
		WHERE a.user_id = ? AND w.question_id = ? AND a.submitted_at IS NOT NULL AND a.result_deleted_at IS NULL
		ORDER BY a.submitted_at DESC, a.id DESC`,
		userID, questionID,
	)
	if err != nil {
		return nil, err
	}
	defer wRows.Close()
	for wRows.Next() {
		var gradeRaw []byte
		var at time.Time
		var paperTitle sql.NullString
		if err := wRows.Scan(&gradeRaw, &at, &paperTitle); err != nil {
			return nil, err
		}
		pick, ok, err := writtenGradeStatus(gradeRaw)
		if err != nil {
			return nil, err
		}
		source := "综合题练习"
		if paperTitle.Valid && paperTitle.String != "" {
			source = paperTitle.String
		}
		items = append(items, practiceQuestionHistoryItem{
			Pick:   pick,
			OK:     ok,
			At:     at.UTC().UnixMilli(),
			Source: source,
		})
	}
	if err := wRows.Err(); err != nil {
		return nil, err
	}
	sort.SliceStable(items, func(i, j int) bool {
		return items[i].At > items[j].At
	})
	return items, nil
}
