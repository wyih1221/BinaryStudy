package main

import (
	"context"
	"database/sql"
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
)

const leaderboardPageSize = 20

type leaderboardEntry struct {
	UserID   int64  `json:"userId"`
	Username string `json:"username"`
	Value    int64  `json:"value"`
	Rank     int64  `json:"rank"`
}

func readLeaderboard(c *gin.Context, ctx context.Context, tx *sql.Tx, userID int64, today time.Time) (any, error) {
	scope := c.DefaultQuery("scope", "all")
	metric := c.DefaultQuery("metric", "checkin")
	page, err := strconv.Atoi(c.DefaultQuery("page", "1"))
	if (scope != "all" && scope != "class") || (metric != "checkin" && metric != "count") ||
		err != nil || page < 1 || page > 10000 {
		badAccountInput(c, "请检查榜单范围、指标或页码")
		return nil, nil
	}

	joins := ""
	args := []any{}
	if scope == "class" {
		classID, err := strconv.ParseInt(c.Query("classId"), 10, 64)
		if err != nil || classID < 1 {
			badAccountInput(c, "班级榜需要有效的班级 ID")
			return nil, nil
		}
		role, err := studyRole(ctx, tx, classID, userID, false)
		if err != nil {
			return nil, err
		}
		if role == "" {
			c.JSON(http.StatusForbidden, response{Code: 40301, Message: "仅班级成员可查看此榜单"})
			return nil, nil
		}
		joins = "JOIN study_class_member m ON m.user_id=u.id AND m.class_id=? "
		args = append(args, classID)
	}
	joins += "JOIN answer_record a ON a.user_id=u.id "
	aggregate := "COUNT(DISTINCT " + statsDate + ")"
	if metric == "count" {
		aggregate = "COUNT(*)"
		joins += "JOIN practice_question_detail d ON d.question_id=a.question_id AND d.exam_year IS NOT NULL "
	}

	query := "WITH totals AS (SELECT u.id,u.username," + aggregate + " AS total FROM " + userTable + " u " +
		"LEFT JOIN user_setting s ON s.user_id=u.id " + joins +
		"WHERE u.deleted_at IS NULL AND COALESCE(s.rank_opt_in,1)=1 AND a.created_at<? GROUP BY u.id,u.username) " +
		"SELECT id,username,total,RANK() OVER (ORDER BY total DESC) FROM totals " +
		"ORDER BY total DESC,id LIMIT ? OFFSET ?"
	args = append(args, today.AddDate(0, 0, 1).UTC(), leaderboardPageSize+1, (page-1)*leaderboardPageSize)
	rows, err := tx.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]leaderboardEntry, 0, leaderboardPageSize+1)
	for rows.Next() {
		var entry leaderboardEntry
		if err := rows.Scan(&entry.UserID, &entry.Username, &entry.Value, &entry.Rank); err != nil {
			return nil, err
		}
		items = append(items, entry)
	}
	hasMore := len(items) > leaderboardPageSize
	return gin.H{"items": items[:min(len(items), leaderboardPageSize)], "hasMore": hasMore}, rows.Err()
}
