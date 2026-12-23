package main

import (
	"context"
	"database/sql"
	"log"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
)

const statsDate = "DATE_FORMAT(TIMESTAMPADD(HOUR,8,a.created_at),'%Y-%m-%d')"

var statsLocation = time.FixedZone("Asia/Shanghai", 8*60*60)

type statsCounts struct {
	TotalCount   int64    `json:"totalCount"`
	CorrectCount int64    `json:"correctCount"`
	Accuracy     *float64 `json:"accuracy"`
}

func (counts *statsCounts) calculateAccuracy() {
	if counts.TotalCount > 0 {
		percent := math.Round(float64(counts.CorrectCount)*10000/float64(counts.TotalCount)) / 100
		counts.Accuracy = &percent
	}
}

type subjectStats struct {
	Subject string `json:"subject"`
	statsCounts
}

type topicStats struct {
	Subject string `json:"subject"`
	Topic   string `json:"topic"`
	statsCounts
}

type dailyStats struct {
	Date  string `json:"date"`
	Count int64  `json:"count"`
}

type statsAction func(context.Context, *sql.Tx, int64, time.Time, url.Values) (any, error)

func queryValue(query url.Values, key, fallback string) string {
	if query.Has(key) {
		return query.Get(key)
	}
	return fallback
}

func statsRoutes(router *gin.Engine, db *sql.DB, secret []byte) {
	router.GET("/api/stats/summary", statsEndpoint(db, secret, readStatsSummary))
	router.GET("/api/stats/heatmap", statsEndpoint(db, secret, readStatsHeatmap))
	router.GET("/api/stats/weak", statsEndpoint(db, secret, readWeakTopics))
	router.GET("/api/leaderboard", statsEndpoint(db, secret, readLeaderboard))
}

func statsEndpoint(db *sql.DB, secret []byte, action statsAction) gin.HandlerFunc {
	return accountEndpoint(db, secret, func(c *gin.Context, ctx context.Context, userID, _ int64) error {
		tx, err := db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true, Isolation: sql.LevelRepeatableRead})
		if err != nil {
			return err
		}
		defer tx.Rollback()
		data, err := action(ctx, tx, userID, statsToday(), c.Request.URL.Query())
		if err != nil {
			if problem, ok := err.(studyError); ok {
				writeStudyError(c, problem)
				return nil
			}
			log.Printf("learning statistics: %v", err)
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
		c.JSON(http.StatusOK, response{Data: data})
		return nil
	})
}

func statsToday() time.Time {
	now := time.Now().In(statsLocation)
	return time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, statsLocation)
}

func readStatsSummary(ctx context.Context, tx *sql.Tx, userID int64, today time.Time, _ url.Values) (any, error) {
	tomorrow := today.AddDate(0, 0, 1).UTC()
	rows, err := tx.QueryContext(ctx,
		"SELECT d.subject,COUNT(*),SUM(a.is_correct),SUM(a.created_at>=?) "+
			"FROM answer_record a LEFT JOIN practice_question_detail d ON d.question_id=a.question_id "+
			"WHERE a.user_id=? AND a.created_at<? GROUP BY d.subject", today.UTC(), userID, tomorrow)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var totals statsCounts
	var todayCount int64
	bySubject := make(map[string]statsCounts, 4)
	for rows.Next() {
		var subject sql.NullString
		var counts statsCounts
		var dayCount int64
		if err := rows.Scan(&subject, &counts.TotalCount, &counts.CorrectCount, &dayCount); err != nil {
			return nil, err
		}
		totals.TotalCount += counts.TotalCount
		totals.CorrectCount += counts.CorrectCount
		todayCount += dayCount
		if subject.Valid {
			counts.calculateAccuracy()
			bySubject[subject.String] = counts
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	totals.calculateAccuracy()
	subjects := make([]subjectStats, 0, 4)
	for _, subject := range [...]string{"数据结构", "计算机组成原理", "操作系统", "计算机网络"} {
		subjects = append(subjects, subjectStats{Subject: subject, statsCounts: bySubject[subject]})
	}
	streak, err := readStatsStreak(ctx, tx, userID, today, todayCount > 0)
	return gin.H{"totalCount": totals.TotalCount, "correctCount": totals.CorrectCount, "accuracy": totals.Accuracy,
		"todayCount": todayCount, "streakDays": streak, "subjects": subjects}, err
}

func readStatsStreak(ctx context.Context, tx *sql.Tx, userID int64, today time.Time, activeToday bool) (int, error) {
	rows, err := tx.QueryContext(ctx, "SELECT "+statsDate+" AS day FROM answer_record a "+
		"WHERE a.user_id=? AND a.created_at<? GROUP BY day ORDER BY day DESC", userID, today.AddDate(0, 0, 1).UTC())
	if err != nil {
		return 0, err
	}
	defer rows.Close()
	expected := today
	if !activeToday {
		expected = expected.AddDate(0, 0, -1)
	}
	streak := 0
	for rows.Next() {
		var day string
		if err := rows.Scan(&day); err != nil {
			return 0, err
		}
		if day != expected.Format(time.DateOnly) {
			break
		}
		streak++
		expected = expected.AddDate(0, 0, -1)
	}
	return streak, rows.Err()
}

func readStatsHeatmap(ctx context.Context, tx *sql.Tx, userID int64, today time.Time, query url.Values) (any, error) {
	days, err := strconv.Atoi(queryValue(query, "days", "365"))
	if err != nil || days < 1 || days > 366 {
		return nil, invalidStudy("热力图天数须在 1 至 366 之间")
	}
	start := today.AddDate(0, 0, 1-days)
	end := today.AddDate(0, 0, 1)
	if raw := query.Get("year"); raw != "" {
		year, err := strconv.Atoi(raw)
		if err != nil || year < 1900 || year > today.Year() {
			return nil, invalidStudy("请选择有效的热力图年份")
		}
		start = time.Date(year, time.January, 1, 0, 0, 0, 0, statsLocation)
		if year < today.Year() {
			end = start.AddDate(1, 0, 0)
		}
		days = int(end.Sub(start).Hours() / 24)
	}
	rows, err := tx.QueryContext(ctx, "SELECT "+statsDate+" AS day,COUNT(*) FROM answer_record a "+
		"WHERE a.user_id=? AND a.created_at>=? AND a.created_at<? GROUP BY day", userID, start.UTC(), end.UTC())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	counts := make(map[string]int64, days)
	for rows.Next() {
		var item dailyStats
		if err := rows.Scan(&item.Date, &item.Count); err != nil {
			return nil, err
		}
		counts[item.Date] = item.Count
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	items := make([]dailyStats, 0, days)
	for offset := range days {
		day := start.AddDate(0, 0, offset).Format(time.DateOnly)
		items = append(items, dailyStats{Date: day, Count: counts[day]})
	}
	return gin.H{"items": items}, nil
}

func readWeakTopics(ctx context.Context, tx *sql.Tx, userID int64, today time.Time, query url.Values) (any, error) {
	limit, err := strconv.Atoi(queryValue(query, "limit", "10"))
	if err != nil || limit < 1 || limit > 50 {
		return nil, invalidStudy("知识点数量须在 1 至 50 之间")
	}
	rows, err := tx.QueryContext(ctx,
		"SELECT d.subject,t.topic,COUNT(*),SUM(a.is_correct) "+
			"FROM answer_record a JOIN practice_question_detail d ON d.question_id=a.question_id "+
			"JOIN practice_question_topic t ON t.question_id=d.question_id "+
			"WHERE a.user_id=? AND a.created_at<? GROUP BY d.subject,t.topic "+
			"ORDER BY CAST(SUM(a.is_correct) AS DECIMAL(32,12))/COUNT(*),COUNT(*) DESC,d.subject,t.topic LIMIT ?",
		userID, today.AddDate(0, 0, 1).UTC(), limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]topicStats, 0, limit)
	for rows.Next() {
		var item topicStats
		if err := rows.Scan(&item.Subject, &item.Topic, &item.TotalCount, &item.CorrectCount); err != nil {
			return nil, err
		}
		item.calculateAccuracy()
		items = append(items, item)
	}
	return gin.H{"items": items}, rows.Err()
}
