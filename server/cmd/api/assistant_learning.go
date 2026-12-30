package main

import (
	"cmp"
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
)

type learningQuery struct {
	IncludeAttributes bool     `json:"include_attributes"`
	From              string   `json:"from_date"`
	To                string   `json:"to_date"`
	Operation         string   `json:"operation"`
	Scope             string   `json:"scope"`
	ID                string   `json:"id"`
	Keyword           string   `json:"keyword"`
	Subject           string   `json:"subject"`
	Topics            []string `json:"topics"`
	Years             []int    `json:"years"`
	Difficulties      []string `json:"difficulties"`
	Types             []string `json:"types"`
	FavoritesOnly     bool     `json:"favorites_only"`
	Sort              string   `json:"sort"`
	Page              int      `json:"page"`
	Day               string   `json:"day"`
	Tag               string   `json:"tag"`
	Year              *int     `json:"year"`
	Days              *int     `json:"days"`
	Limit             *int     `json:"limit"`
	Metric            string   `json:"metric"`
	ClassID           *int64   `json:"class_id"`
}

func queryAssistantLearning(ctx context.Context, db *sql.DB, grant *assistantNoteGrant, dataset string, body io.ReadCloser) (any, error) {
	query := learningQuery{Page: 1}
	decoder := json.NewDecoder(http.MaxBytesReader(nil, body, 8192))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&query) != nil || decoder.Decode(new(any)) != io.EOF || query.Page < 1 || query.Page > 10000 ||
		utf8.RuneCountInString(strings.TrimSpace(query.Keyword)) > 100 {
		return nil, invalidStudy("查询参数无效")
	}
	auditLearningQuery(ctx, dataset, query)
	if dataset == "note-list" {
		return queryLearningNotes(ctx, db, grant, query)
	}
	if dataset == "practice" && query.Operation == "history" {
		if query.ID == "" {
			return nil, invalidStudy("请选择题目")
		}
		items, err := readQuestionHistory(ctx, db, grant.owner, query.ID)
		return learningPage(items, query.Page, 10), err
	}
	tx, err := db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true, Isolation: sql.LevelRepeatableRead})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	switch dataset {
	case "questions":
		return queryLearningQuestions(ctx, tx, grant.owner, query)
	case "practice":
		return queryLearningPractice(ctx, tx, grant.owner, query)
	case "stats":
		return queryLearningStats(ctx, tx, grant.owner, query)
	default:
		return nil, invalidStudy("未知查询")
	}
}

func auditLearningQuery(ctx context.Context, dataset string, query learningQuery) {
	event := assistantAuditFromContext(ctx)
	if event == nil {
		return
	}
	switch dataset {
	case "questions":
		auditAssistantOperation(ctx, query.Operation, "list", "detail")
		if query.Scope == "custom" {
			id, _ := strconv.ParseInt(query.ID, 10, 64)
			event.targetID("custom_question", id, "")
		} else {
			event.targetKey("question", query.ID, "")
		}
	case "practice":
		auditAssistantOperation(ctx, query.Operation, "records", "wrongbook", "history", "papers", "paper", "attempt", "paper_profile")
		switch query.Operation {
		case "history":
			event.targetKey("question", query.ID, "")
		case "paper", "attempt":
			event.targetKey(query.Operation, query.ID, "")
		}
	case "note-list":
		auditAssistantOperation(ctx, query.Scope, "active", "deleted")
	case "stats":
		auditAssistantOperation(ctx, query.Operation, "summary", "heatmap", "weak", "leaderboard", "evidence")
		if query.ClassID != nil {
			event.targetID("class", *query.ClassID, "")
		}
	}
}

func learningPage[T any](items []T, page, size int) map[string]any {
	start := min(len(items), (page-1)*size)
	end := min(len(items), start+size)
	return map[string]any{"items": items[start:end], "total": len(items), "hasMore": end < len(items), "page": page}
}

func queryLearningQuestions(ctx context.Context, tx *sql.Tx, owner int64, query learningQuery) (any, error) {
	if query.Scope == "custom" {
		switch query.Operation {
		case "detail":
			id, err := strconv.ParseInt(query.ID, 10, 64)
			if err != nil || id < 1 {
				return nil, invalidStudy("请选择我的题库中的题目")
			}
			return findCustomQuestion(ctx, tx, owner, id)
		case "list":
			if len(query.Years) > 0 || query.FavoritesOnly {
				return nil, invalidStudy("我的题库不支持按年份或收藏筛选")
			}
			values := url.Values{"page": {strconv.Itoa(query.Page)}, "pageSize": {"10"}, "keyword": {query.Keyword}}
			if query.Subject != "全部" {
				values.Set("subject", query.Subject)
			}
			for key, items := range map[string][]string{"type": query.Types, "difficulty": query.Difficulties, "topic": query.Topics} {
				if len(items) > 1 {
					return nil, invalidStudy("我的题库的题型、难度和知识点各只能选一项")
				}
				if len(items) == 1 {
					values.Set(key, items[0])
				}
			}
			if query.Sort != "" {
				values.Set("sort", query.Sort)
			}
			result, err := searchCustomQuestions(ctx, tx, owner, values)
			if err != nil {
				return nil, err
			}
			result.(gin.H)["filters"] = values
			return result, nil
		}
	}
	if query.Scope != "" && query.Scope != "official" {
		return nil, invalidStudy("未知题库操作")
	}
	switch query.Operation {
	case "detail":
		if year, kind, number, ok := parseLearningQuestionCode(query.ID); ok {
			return assistantQuestionDetail(tx.QueryRowContext(ctx, catalogSelect+" WHERE d.exam_year=? AND d.exam_number=? AND (d.question_type='综合题')=?", year, number, kind == '1'))
		}
		return assistantQuestionDetail(tx.QueryRowContext(ctx, catalogSelect+" WHERE q.id=?", query.ID))
	case "list":
		if query.Sort != "" {
			return nil, invalidStudy("官方题库按题库顺序展示，不支持按新旧排序")
		}
		favorites, err := practiceFavorites(ctx, tx, owner)
		if err != nil {
			return nil, err
		}
		return queryLearningCatalog(ctx, tx, owner, query, "library", practiceSnapshot{Favorites: favorites})
	default:
		return nil, invalidStudy("未知题库操作")
	}
}

func queryLearningPractice(ctx context.Context, tx *sql.Tx, owner int64, query learningQuery) (any, error) {
	switch query.Operation {
	case "paper_profile":
		return paperProfile(ctx, tx, owner, query)
	case "records", "wrongbook":
		snapshot, err := readPractice(ctx, tx, owner)
		if err != nil {
			return nil, err
		}
		return queryLearningCatalog(ctx, tx, owner, query, query.Operation, snapshot)
	case "papers":
		if query.Subject != "" || len(query.Topics)+len(query.Years)+len(query.Difficulties)+len(query.Types) > 0 || query.FavoritesOnly || query.ID != "" {
			return nil, invalidStudy("试卷列表仅支持关键词和页码")
		}
		raw, err := readPracticePapers(ctx, tx, owner)
		if err != nil {
			return nil, err
		}
		catalog := raw.(gin.H)
		keyword := strings.ToLower(strings.TrimSpace(query.Keyword))
		items := []practicePaper{}
		for _, group := range []string{"mine", "all", "years", "mixedAll", "mixedYears", "comprehensiveAll", "comprehensiveYears"} {
			papers, ok := catalog[group].([]practicePaper)
			if !ok {
				papers = []practicePaper{catalog[group].(practicePaper)}
			}
			for _, paper := range papers {
				if strings.Contains(strings.ToLower(paper.Title), keyword) || strings.Contains(strings.ToLower(paper.Key), keyword) {
					items = append(items, paper)
				}
			}
		}
		page := learningPage(items, query.Page, 15)
		latest := make(map[string]practiceAttemptSummary)
		for _, paper := range page["items"].([]practicePaper) {
			for _, attempt := range catalog["attempts"].([]practiceAttemptSummary) {
				if attempt.PaperKey == paper.Key {
					latest[paper.Key] = attempt
					break
				}
			}
		}
		page["latestAttempts"] = latest
		return page, nil
	case "paper":
		if _, ok := personalPracticePaperID(query.ID); ok {
			return readPersonalPracticePaper(ctx, tx, owner, query.ID)
		}
		paper, ids, err := loadPracticePaper(ctx, tx, owner, query.ID)
		return map[string]any{"paper": paper, "questionIds": ids}, err
	case "attempt":
		return readPracticeAttempt(ctx, tx, owner, query.ID)
	default:
		return nil, invalidStudy("未知练习查询")
	}
}

func queryLearningStats(ctx context.Context, tx *sql.Tx, owner int64, query learningQuery) (any, error) {
	values := url.Values{"page": {strconv.Itoa(query.Page)}}
	for key, value := range map[string]*int{"year": query.Year, "days": query.Days, "limit": query.Limit} {
		if value != nil {
			values.Set(key, strconv.Itoa(*value))
		}
	}
	if query.Scope != "" {
		values.Set("scope", query.Scope)
	}
	if query.Metric != "" {
		values.Set("metric", query.Metric)
	}
	if query.ClassID != nil {
		values.Set("classId", strconv.FormatInt(*query.ClassID, 10))
		if query.Scope == "" {
			values.Set("scope", "class")
		}
	}
	today := statsToday()
	switch query.Operation {
	case "evidence":
		return learningEvidence(ctx,tx,owner,today,query)
	case "summary":
		return readStatsSummary(ctx, tx, owner, today, values)
	case "heatmap":
		return readStatsHeatmap(ctx, tx, owner, today, values)
	case "weak":
		return readWeakTopics(ctx, tx, owner, today, values)
	case "leaderboard":
		return readLeaderboard(ctx, tx, owner, today, values)
	default:
		return nil, invalidStudy("未知统计查询")
	}
}

func queryLearningNotes(ctx context.Context, db *sql.DB, grant *assistantNoteGrant, query learningQuery) (any, error) {
	if query.Scope != "active" && query.Scope != "deleted" {
		return nil, invalidStudy("请选择正式笔记或最近删除")
	}
	if query.Day != "" && !validDiaryDay(query.Day) {
		return nil, invalidStudy("请选择有效的笔记日期")
	}
	where := " WHERE owner_id=?"
	args := []any{grant.owner}
	if query.Scope == "active" {
		where += " AND deleted_at IS NULL"
		if len(grant.draftEntryIDs) > 0 {
			where += " AND id NOT IN (" + strings.Repeat("?,", len(grant.draftEntryIDs)-1) + "?)"
			for _, id := range grant.draftEntryIDs {
				args = append(args, id)
			}
		}
	} else {
		where += " AND deleted_at IS NOT NULL"
	}
	if query.Day != "" {
		where += " AND entry_date=?"
		args = append(args, query.Day)
	}
	if query.Tag != "" {
		where += " AND JSON_CONTAINS(tags,JSON_QUOTE(?))"
		args = append(args, query.Tag)
	}
	if keyword := strings.TrimSpace(query.Keyword); keyword != "" {
		where += diaryKeywordFilter
		args = append(args, keyword, keyword, keyword, keyword)
	}
	tx, err := db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true, Isolation: sql.LevelRepeatableRead})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	var total int
	if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM diary_entry"+where, args...).Scan(&total); err != nil {
		return nil, err
	}
	const size = 6
	start := (query.Page - 1) * size
	items := make([]map[string]any, 0, size)
	if start < total {
		rows, err := tx.QueryContext(ctx, "SELECT id,title,entry_date,COALESCE(entry_time,''),mood,tags,deleted_at FROM diary_entry"+where+" ORDER BY entry_date DESC,id DESC LIMIT ? OFFSET ?", append(args, size, start)...)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		for rows.Next() {
			var entry diaryEntry
			var date time.Time
			var tags []byte
			if err := rows.Scan(&entry.ID, &entry.Title, &date, &entry.EntryTime, &entry.Mood, &tags, &entry.DeletedAt); err != nil {
				return nil, err
			}
			if err := json.Unmarshal(tags, &entry.Tags); err != nil {
				return nil, err
			}
			if entry.DeletedAt != nil {
				at := utcWall(*entry.DeletedAt)
				entry.DeletedAt = &at
			}
			items = append(items, map[string]any{"id": entry.ID, "title": entry.Title, "date": date.Format(time.DateOnly), "time": entry.EntryTime, "mood": entry.Mood, "tags": entry.Tags, "deletedAt": entry.DeletedAt})
		}
		if err := rows.Err(); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return map[string]any{"items": items, "total": total, "hasMore": start+len(items) < total, "page": query.Page}, nil
}

func parseLearningQuestionCode(code string) (year int, kind byte, number int, ok bool) {
	if len(code) != 7 || (code[4] != '0' && code[4] != '1') || strings.IndexFunc(code, func(r rune) bool { return r < '0' || r > '9' }) >= 0 {
		return 0, 0, 0, false
	}
	year, yearErr := strconv.Atoi(code[:4])
	number, numberErr := strconv.Atoi(code[5:])
	return year, code[4], number, yearErr == nil && numberErr == nil
}

type learningQuestionRow struct {
	sortOrder int
	ID        string          `json:"id"`
	Code      string          `json:"code,omitempty"`
	URL       string          `json:"url"`
	Subject   string          `json:"subject"`
	Type      string          `json:"type"`
	Level     string          `json:"level"`
	Stem      string          `json:"stem"`
	Topics    []string        `json:"topics"`
	Year      *int            `json:"year,omitempty"`
	Favorite  bool            `json:"favorite"`
	Answer    *practiceAnswer `json:"answerRecord,omitempty"`
	Wrong     *practiceWrong  `json:"wrongbook,omitempty"`
}

func queryLearningCatalog(ctx context.Context, tx *sql.Tx, owner int64, query learningQuery, mode string, practice practiceSnapshot) (any, error) {
	where := catalogScope
	if mode != "library" {
		// Historical questions can refer to legacy IDs outside the official catalogue.
		where = "1=1"
	}
	wrong := make(map[string]practiceWrong, len(practice.Wrong))
	for _, item := range practice.Wrong {
		wrong[item.ID] = item
	}
	if mode == "wrongbook" {
		// The assistant grant is read-only. Preview the same release as a web snapshot.
		events, _, err := pendingStudyWrongs(ctx, tx, owner, false)
		if err != nil {
			return nil, err
		}
		events, err = filterStudyWrongs(ctx, tx, events, false)
		if err != nil {
			return nil, err
		}
		now := time.Now().UnixMilli()
		for _, event := range events {
			item, found := wrong[event.questionID]
			if !found {
				item = practiceWrong{ID: event.questionID, At: now}
			}
			if event.at.UnixMilli() > item.EventAt {
				item.Pick, item.EventAt, item.Source = event.pick, event.at.UnixMilli(), &event.source
				wrong[event.questionID] = item
			}
		}
	}
	args := []any{}
	if query.FavoritesOnly {
		where += " AND EXISTS (SELECT 1 FROM favorite f WHERE f.user_id=? AND f.question_id=d.question_id)"
		args = append(args, owner)
	}
	if query.Subject != "" && query.Subject != "全部" {
		where += " AND d.subject=?"
		args = append(args, query.Subject)
	}
	if len(query.Years) > 0 {
		where += " AND d.exam_year IN (?" + strings.Repeat(",?", len(query.Years)-1) + ")"
		for _, year := range query.Years {
			args = append(args, year)
		}
	}
	for _, filter := range []struct {
		clause string
		values []string
	}{
		{"IF(d.question_type='综合题','综合题','选择题') IN (%s)", query.Types},
		{"d.difficulty IN (%s)", query.Difficulties},
		{"EXISTS (SELECT 1 FROM practice_question_topic t WHERE t.question_id=d.question_id AND t.topic IN (%s))", query.Topics},
	} {
		if len(filter.values) == 0 {
			continue
		}
		where += " AND " + fmt.Sprintf(filter.clause, "?"+strings.Repeat(",?", len(filter.values)-1))
		for _, value := range filter.values {
			args = append(args, value)
		}
	}
	// Keyword matching also searches file-backed explanations and option analyses.
	paged := mode == "library" && strings.TrimSpace(query.Keyword) == ""
	var total int
	if paged {
		if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM practice_question_detail d WHERE "+where, args...).Scan(&total); err != nil {
			return nil, err
		}
		where += " ORDER BY d.sort_order,d.question_id LIMIT 10 OFFSET ?"
		args = append(args, (query.Page-1)*10)
	}
	rows, err := tx.QueryContext(ctx, catalogSelect+" WHERE "+where, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	favorites := make(map[string]bool, len(practice.Favorites))
	for _, id := range practice.Favorites {
		favorites[id] = true
	}
	keyword := strings.ToLower(strings.TrimSpace(query.Keyword))
	_, _, _, isCode := parseLearningQuestionCode(keyword)
	var codeExists bool
	items := []learningQuestionRow{}
	for rows.Next() {
		q, err := scanCatalogQuestion(rows)
		if err != nil {
			return nil, err
		}
		answer, answered := practice.Answers[q.ID]
		mistake, savedWrong := wrong[q.ID]
		if (mode == "records" && !answered) || (mode == "wrongbook" && !savedWrong) {
			continue
		}
		code, routeID := "", q.ID
		kindDigit := 0
		if q.Type == "综合题" {
			kindDigit = 1
		}
		if q.Year != nil && q.Number != nil {
			code = fmt.Sprintf("%d%d%02d", *q.Year, kindDigit, *q.Number)
			routeID = code
			codeExists = codeExists || (isCode && code == keyword)
		}
		var topics []string
		if err := json.Unmarshal(q.Topics, &topics); err != nil {
			return nil, err
		}
		if keyword != "" && (!isCode || code != keyword) {
			matches, err := learningQuestionMatches(q, topics, keyword)
			if err != nil {
				return nil, err
			}
			if !matches {
				continue
			}
		}
		path := mode
		if mode == "wrongbook" {
			path = "mistakes"
		}
		row := learningQuestionRow{sortOrder: q.sortOrder, ID: q.ID, Code: code, URL: "/" + path + "/" + url.PathEscape(routeID), Subject: q.Subject,
			Type: q.Type, Level: q.Level, Stem: q.Stem, Topics: topics, Year: q.Year, Favorite: favorites[q.ID]}
		if mode == "records" {
			row.Answer = &answer
		} else if mode == "wrongbook" {
			row.Wrong = &mistake
		}
		items = append(items, row)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if codeExists {
		items = slices.DeleteFunc(items, func(item learningQuestionRow) bool { return item.Code != keyword })
	}
	slices.SortFunc(items, func(a, b learningQuestionRow) int {
		var order int
		switch mode {
		case "library":
			order = cmp.Compare(a.sortOrder, b.sortOrder)
		case "records":
			order = cmp.Compare(b.Answer.At, a.Answer.At)
		case "wrongbook":
			order = cmp.Compare(b.Wrong.At, a.Wrong.At)
		}
		if order != 0 {
			return order
		}
		return strings.Compare(a.ID, b.ID)
	})
	var result map[string]any
	if paged {
		result = map[string]any{"items": items, "page": query.Page, "total": total, "hasMore": query.Page*10 < total}
	} else {
		result = learningPage(items, query.Page, 10)
	}
	result["filters"] = map[string]any{"keyword": keyword, "subject": query.Subject, "years": query.Years, "types": query.Types, "difficulties": query.Difficulties, "topics": query.Topics, "favorites_only": query.FavoritesOnly}
	return result, nil
}

func learningQuestionMatches(q catalogQuestion, topics []string, keyword string) (bool, error) {
	fields := append([]string{q.Stem, q.Subject, q.Explanation}, topics...)
	contains := func(value string) bool { return strings.Contains(strings.ToLower(value), keyword) }
	if slices.ContainsFunc(fields, contains) {
		return true, nil
	}
	if len(q.Options) == 0 {
		return false, nil
	}
	var options []struct{ Analysis string }
	if err := json.Unmarshal(q.Options, &options); err != nil {
		return false, err
	}
	return slices.ContainsFunc(options, func(option struct{ Analysis string }) bool { return contains(option.Analysis) }), nil
}
