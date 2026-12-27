package main

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"binarystudy/server/exambank"
	"github.com/gin-gonic/gin"
)

type practiceWrittenAnswer struct {
	Parts []string              `json:"parts"`
	Grade *practiceWrittenGrade `json:"grade,omitempty"`
}

type practiceWrittenGrade struct {
	Model    string                     `json:"model"`
	Parts    []practiceWrittenPartGrade `json:"parts"`
	Score    *int                       `json:"score,omitempty"`
	MaxScore int                        `json:"maxScore,omitempty"`
	Scale    string                     `json:"scale,omitempty"`
}

type practiceWrittenPartGrade struct {
	Number   int    `json:"number"`
	Feedback string `json:"feedback"`
	Score    *int   `json:"score,omitempty"`
	MaxScore int    `json:"maxScore,omitempty"`
}

func loadComprehensivePaper(ctx context.Context, tx *sql.Tx, paper practicePaper, key string) (practicePaper, []string, error) {
	query := "SELECT question_id FROM practice_question_detail d WHERE question_type='综合题' AND "
	var args []any
	if key == "all" {
		paper.Title = "全部综合题"
		query += catalogScope
	} else {
		value, ok := strings.CutPrefix(key, "year-")
		year, err := strconv.Atoi(value)
		if !ok || err != nil || strconv.Itoa(year) != value || year < exambank.FirstYear || year > exambank.LastYear {
			return paper, nil, sql.ErrNoRows
		}
		paper.Title = fmt.Sprintf("%d 年真题 · 综合题", year)
		query += "exam_year=?"
		args = append(args, year)
	}
	var ids []string
	err := scanPracticeRows(ctx, tx, query+" ORDER BY exam_year,exam_number,question_id", func(rows *sql.Rows) error {
		var id string
		if err := rows.Scan(&id); err != nil {
			return err
		}
		if exambank.WrittenPartCount(id) > 0 {
			ids = append(ids, id)
		}
		return nil
	}, args...)
	paper.Count = len(ids)
	return paper, ids, err
}

func readPracticeWrittenAnswers(ctx context.Context, tx *sql.Tx, attemptID string) (map[string]practiceWrittenAnswer, error) {
	answers := make(map[string]practiceWrittenAnswer)
	err := scanPracticeRows(ctx, tx, "SELECT question_id,parts,grade FROM practice_written_answer WHERE attempt_id=?", func(rows *sql.Rows) error {
		var id string
		var parts, grade []byte
		if err := rows.Scan(&id, &parts, &grade); err != nil {
			return err
		}
		var answer practiceWrittenAnswer
		if err := json.Unmarshal(parts, &answer.Parts); err != nil {
			return err
		}
		if grade != nil {
			if err := json.Unmarshal(grade, &answer.Grade); err != nil {
				return err
			}
		}
		answers[id] = answer
		return nil
	}, attemptID)
	return answers, err
}

func savePracticeWrittenAnswer(c *gin.Context, ctx context.Context, tx *sql.Tx, owner int64) (any, error) {
	var input struct{ Parts, Base []string }
	if err := readStudyJSON(c, &input, false); err != nil {
		return nil, err
	}
	id, question := c.Param("id"), c.Param("question")
	count := exambank.WrittenPartCount(question)
	if count == 0 || len(input.Parts) != count {
		return nil, invalidStudy("答案与题目小问数量不一致")
	}
	ids, err := lockOpenPracticeAttempt(ctx, tx, owner, id)
	if err != nil {
		return nil, err
	}
	if !slices.Contains(ids, question) {
		return nil, invalidStudy("题目不在本轮试卷中")
	}
	blank := true
	for i, part := range input.Parts {
		input.Parts[i] = strings.TrimSpace(part)
		if utf8.RuneCountInString(part) > 4000 {
			return nil, invalidStudy("每小问答案最多 4000 个字符")
		}
		blank = blank && input.Parts[i] == ""
	}
	// lockOpenPracticeAttempt serializes saves even when this question has no row yet.
	current := []string{}
	var raw []byte
	err = tx.QueryRowContext(ctx, "SELECT parts FROM practice_written_answer WHERE attempt_id=? AND question_id=?", id, question).Scan(&raw)
	if err == nil {
		if err = json.Unmarshal(raw, &current); err != nil {
			return nil, err
		}
	} else if !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	if (input.Base == nil || !slices.Equal(current, input.Base)) && !slices.Equal(current, input.Parts) && !(blank && len(current) == 0) {
		return nil, answerConflict(current)
	}
	if blank {
		_, err = tx.ExecContext(ctx, "DELETE FROM practice_written_answer WHERE attempt_id=? AND question_id=?", id, question)
		return nil, err
	}
	body, err := json.Marshal(input.Parts)
	if err != nil {
		return nil, err
	}
	_, err = tx.ExecContext(ctx, "INSERT INTO practice_written_answer (attempt_id,question_id,parts) VALUES (?,?,?) "+
		"ON DUPLICATE KEY UPDATE parts=?", id, question, body, body)
	return practiceWrittenAnswer{Parts: input.Parts}, err
}

type writtenRubricPart struct {
	MaxScore int    `json:"maxScore"`
	Criteria string `json:"criteria"`
}

var writtenRubrics = map[string][]writtenRubricPart{
	"exam-2025-41": {
		{4, "说明逆序扫描与维护后缀最大、最小值，并根据当前元素正负选取乘数。接受同等效率的等价思路。"},
		{7, "检查极值初始化、遍历范围及更新顺序、正负分支和写回下标。根据正确完成的步骤给部分分。"},
		{2, "时间 O(n) 与额外空间 O(1) 各 1 分，空间不计题目已提供的输出数组。"},
	},
}

func practiceWrittenGradeEndpoint(db *sql.DB, secret, key []byte, enabled bool) gin.HandlerFunc {
	client := &http.Client{Timeout: 95 * time.Second}
	return func(c *gin.Context) {
		owner, version, ok := authenticate(c, secret)
		if !ok {
			unauthorized(c)
			return
		}
		ctx, cancel := context.WithTimeout(context.WithoutCancel(c.Request.Context()), 100*time.Second)
		defer cancel()
		id, questionID := c.Param("id"), c.Param("question")
		var parts, existing []byte
		var selected string
		err := db.QueryRowContext(ctx, "SELECT w.parts,w.grade,COALESCE(s.practice_grading_model,'') "+
			"FROM practice_written_answer w JOIN practice_attempt a ON a.id=w.attempt_id "+
			"JOIN "+userTable+" u ON u.id=a.user_id LEFT JOIN user_setting s ON s.user_id=u.id "+
			"WHERE a.id=? AND w.question_id=? AND a.user_id=? AND u.session_version=? AND u.deleted_at IS NULL "+
			"AND a.submitted_at IS NOT NULL AND a.result_deleted_at IS NULL", id, questionID, owner, version).Scan(&parts, &existing, &selected)
		if err != nil {
			writeStudyError(c, err)
			return
		}
		if existing != nil {
			c.JSON(http.StatusOK, response{Data: json.RawMessage(existing)})
			return
		}
		question, found := exambank.Lookup(questionID)
		if !found || !canGradeWritten(questionID) {
			writeStudyError(c, invalidStudy("本题缺少独立判题所需的题干，请对照答案解析自评"))
			return
		}
		if selected == "" {
			writeStudyError(c, invalidStudy("请先在设置中选择默认 AI 判题模型"))
			return
		}
		model, ok := resolveUserAIModel(c, ctx, db, key, owner, selected, enabled)
		if !ok {
			return
		}
		lease := time.Now().UTC().Truncate(time.Millisecond).Add(110 * time.Second)
		claimed, err := db.ExecContext(ctx, "UPDATE practice_written_answer SET grading_until=? "+
			"WHERE attempt_id=? AND question_id=? AND grade IS NULL AND (grading_until IS NULL OR grading_until<=UTC_TIMESTAMP(3))", lease, id, questionID)
		if err != nil {
			writeStudyError(c, err)
			return
		}
		if count, err := claimed.RowsAffected(); err != nil || count != 1 {
			writeStudyError(c, conflictStudy("判题状态已变化，请稍后重试"))
			return
		}
		defer func() {
			cleanup, stop := context.WithTimeout(context.Background(), 3*time.Second)
			defer stop()
			_, _ = db.ExecContext(cleanup, "UPDATE practice_written_answer SET grading_until=NULL "+
				"WHERE attempt_id=? AND question_id=? AND grading_until=?", id, questionID, lease)
		}()
		rubric := writtenRubrics[questionID]
		var answers []string
		if err := json.Unmarshal(parts, &answers); err != nil {
			writeStudyError(c, err)
			return
		}
		grade, err := requestWrittenGrade(ctx, client, model, question, answers, rubric)
		if err != nil {
			var input studyError
			if errors.As(err, &input) {
				writeStudyError(c, err)
				return
			}
			c.JSON(http.StatusBadGateway, response{Code: 50202, Message: err.Error()})
			return
		}
		if err := persistWrittenGrade(ctx, db, owner, version, id, questionID, lease, grade); err != nil {
			writeStudyError(c, err)
			return
		}
		c.JSON(http.StatusOK, response{Data: grade})
	}
}

func persistWrittenGrade(ctx context.Context, db *sql.DB, owner, version int64, id, questionID string, lease time.Time, grade practiceWrittenGrade) error {
	encoded, err := json.Marshal(grade)
	if err != nil {
		return err
	}
	tx, err := db.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return err
	}
	defer tx.Rollback()
	// Serialize with other practice writes only after the model has finished.
	var active int
	if err := tx.QueryRowContext(ctx, "SELECT 1 FROM "+userTable+" WHERE id=? AND session_version=? AND deleted_at IS NULL FOR UPDATE", owner, version).Scan(&active); err != nil {
		return err
	}
	result, err := tx.ExecContext(ctx, `UPDATE practice_written_answer w JOIN practice_attempt a ON a.id=w.attempt_id
		SET w.grade=?,w.grading_until=NULL
		WHERE w.attempt_id=? AND w.question_id=? AND a.user_id=? AND a.submitted_at IS NOT NULL AND a.result_deleted_at IS NULL
		AND w.grade IS NULL AND w.grading_until=? AND w.grading_until>UTC_TIMESTAMP(3)`, encoded, id, questionID, owner, lease)
	if err != nil {
		return err
	}
	count, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if count != 1 {
		return conflictStudy("判题状态已变化，请刷新后重试")
	}

	var latest string
	err = tx.QueryRowContext(ctx, `SELECT a.id FROM practice_attempt a JOIN practice_written_answer w ON w.attempt_id=a.id
		WHERE a.user_id=? AND w.question_id=? AND a.submitted_at IS NOT NULL AND a.result_deleted_at IS NULL
		ORDER BY a.submitted_at DESC,a.id DESC LIMIT 1`, owner, questionID).Scan(&latest)
	if err != nil {
		return err
	}
	if latest == id && grade.Score != nil && grade.MaxScore > 0 {
		if *grade.Score == grade.MaxScore {
			if _, err := deletePracticeWrong(ctx, tx, owner, questionID); err != nil {
				return err
			}
		} else {
			var auto bool
			if err := tx.QueryRowContext(ctx, "SELECT COALESCE((SELECT wrongbook_auto FROM user_setting WHERE user_id=?),1)", owner).Scan(&auto); err != nil {
				return err
			}
			if auto {
				if err := putPracticeWrong(ctx, tx, owner, questionID, "", time.Now().UTC(), &id); err != nil {
					return err
				}
			}
		}
	}
	return tx.Commit()
}

func requestWrittenGrade(ctx context.Context, client *http.Client, model *resolvedAIModel, question exambank.Question, answers []string, rubric []writtenRubricPart) (practiceWrittenGrade, error) {
	var grade practiceWrittenGrade
	stemImages := exambank.ImagePaths(question.Stem)
	referenceImages := exambank.ImagePaths(question.Explanation)
	if len(stemImages)+len(referenceImages) > 0 && !model.SupportsVision {
		return grade, invalidStudy("本题含图，请在 AI 模型设置中选择支持视觉的判题模型后重试")
	}
	images, err := writtenGradeImages(stemImages, referenceImages)
	if err != nil {
		return grade, invalidStudy(err.Error())
	}
	maxScore, partMaxScores := exambank.WrittenMarks(question.Stem, len(answers))
	if len(rubric) > 0 {
		maxScore = 0
		partMaxScores = make([]int, len(rubric))
		for i, part := range rubric {
			partMaxScores[i] = part.MaxScore
			maxScore += part.MaxScore
		}
	}
	scale := "original"
	if maxScore == 0 {
		maxScore, scale = 100, "percentage"
	}
	body, err := json.Marshal(gin.H{
		"model": model.ModelID, "baseUrl": model.BaseURL, "maxOutputTokens": model.MaxOutputTokens, "contextWindow": model.ContextWindow,
		"supportsThinking": model.SupportsThinking,
		"stem":             question.Stem, "reference": question.Explanation, "answers": answers, "rubric": rubric,
		"maxScore": maxScore, "partMaxScores": partMaxScores, "images": images,
	})
	if err != nil {
		return grade, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "http://127.0.0.1:8000/v7/practice/grade", bytes.NewReader(body))
	if err != nil {
		return grade, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+string(model.apiKey))
	res, err := client.Do(req)
	if err != nil {
		return grade, errors.New("判题或复核未完成，未保存成绩，请稍后重试")
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return grade, errors.New("判题或复核未完成，未保存成绩，请检查模型配置后重试")
	}
	var result struct {
		practiceWrittenGrade
		ImageCount    int   `json:"imageCount"`
		ReviewedParts []int `json:"reviewedParts"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 128<<10)).Decode(&result); err != nil {
		return grade, errors.New("模型返回的判题格式无效，请重试")
	}
	if len(result.ReviewedParts) != len(answers) || len(result.Parts) != len(answers) || len(answers) == 0 {
		return grade, errors.New("未完成逐问复核，未保存成绩，请重试")
	}
	for i, number := range result.ReviewedParts {
		part := result.Parts[i]
		if number != i+1 || (len(partMaxScores) > 0 && (len(partMaxScores) != len(answers) || part.MaxScore != partMaxScores[i])) ||
			(strings.TrimSpace(answers[i]) == "" && (part.Score == nil || *part.Score != 0)) {
			return grade, errors.New("小问复核结果不完整，未保存成绩，请重试")
		}
	}
	if result.ImageCount != len(images) {
		return grade, errors.New("判题服务未处理题目图片，请重启 Agent 后重试")
	}
	grade = result.practiceWrittenGrade
	grade.Model = model.Name
	grade.Scale = scale
	if err := validateWrittenGrade(&grade, answers, maxScore, partMaxScores); err != nil {
		return practiceWrittenGrade{}, err
	}
	return grade, nil
}

func canGradeWritten(id string) bool {
	return exambank.WrittenPartCount(id) > 0 && id != "exam-2019-46"
}

func writtenGradeImages(stem, reference []string) ([]assistantImage, error) {
	images := make([]assistantImage, 0, len(stem)+len(reference))
	for _, section := range []struct {
		name  string
		paths []string
	}{{"题干", stem}, {"参考解析", reference}} {
		for _, path := range section.paths {
			data, err := exambank.ReadAsset(path)
			if err != nil {
				return nil, errors.New("题目图片无法读取，请对照答案解析自评")
			}
			mime := http.DetectContentType(data)
			if mime != "image/png" && mime != "image/jpeg" {
				return nil, errors.New("题目图片格式暂不支持 AI 判题")
			}
			images = append(images, assistantImage{
				Name:    section.name + " /api/exam-assets/" + path,
				DataURL: "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(data),
			})
		}
	}
	return images, nil
}

func validateWrittenGrade(grade *practiceWrittenGrade, answers []string, maxScore int, partMaxScores []int) error {
	invalid := errors.New("模型返回的判题格式无效，请重试")
	if len(grade.Parts) != len(answers) || (len(partMaxScores) != 0 && len(partMaxScores) != len(answers)) {
		return invalid
	}
	score, allocated := 0, 0
	for i := range grade.Parts {
		part := &grade.Parts[i]
		if part.Number != i+1 || strings.TrimSpace(part.Feedback) == "" {
			return invalid
		}
		if len(partMaxScores) != 0 {
			part.MaxScore = partMaxScores[i]
		}
		if strings.TrimSpace(answers[i]) == "" {
			zero := 0
			part.Score = &zero
			part.Feedback = "未作答"
		}
		if part.MaxScore <= 0 || part.MaxScore > maxScore-allocated ||
			part.Score == nil || *part.Score < 0 || *part.Score > part.MaxScore {
			return invalid
		}
		score += *part.Score
		allocated += part.MaxScore
	}
	if allocated != maxScore {
		return invalid
	}
	grade.Score, grade.MaxScore = &score, maxScore
	return nil
}
