package main

import (
	"cmp"
	"context"
	"database/sql"
	"encoding/json"
	"math/rand/v2"
	"slices"
)

type officialQuestionCriteria struct {
	subject    string
	topic      string
	wrongOwner int64
}

func (filter officialQuestionCriteria) query() (string, []any) {
	query := " FROM practice_question_detail d WHERE d.exam_year IS NOT NULL AND d.question_type<>'综合题'"
	var args []any
	if filter.subject != "" {
		query += " AND d.subject=?"
		args = append(args, filter.subject)
	}
	if filter.topic != "" {
		query += " AND EXISTS (SELECT 1 FROM practice_question_topic t WHERE t.question_id=d.question_id AND t.topic=?)"
		args = append(args, filter.topic)
	}
	if filter.wrongOwner > 0 {
		query += " AND EXISTS (SELECT 1 FROM wrong_book w WHERE w.user_id=? AND w.question_id=d.question_id)"
		args = append(args, filter.wrongOwner)
	}
	return query, args
}

type paperTopic struct {
	subject string
	topic   string
}

type paperCandidate struct {
	id         string
	subject    string
	difficulty int
	topics     []string
}

func selectOfficialQuestions(ctx context.Context, tx *sql.Tx, classID, userID int64, filter officialQuestionCriteria, count, points int, strategies []string) ([]paperSelection, error) {
	if len(strategies) == 0 {
		return randomOfficialQuestions(ctx, tx, filter, count, points)
	}
	enabled := make(map[string]bool, 3)
	for _, strategy := range strategies {
		if enabled[strategy] || (strategy != "coverage" && strategy != "difficulty" && strategy != "weak") {
			return nil, invalidStudy("组卷策略无效或重复")
		}
		enabled[strategy] = true
	}
	candidates, err := readPaperCandidates(ctx, tx, filter, enabled["coverage"] || enabled["weak"])
	if err != nil {
		return nil, err
	}
	if len(candidates) < count {
		return nil, invalidStudy("所选科目或知识点的题量不足")
	}
	var weakness map[paperTopic]float64
	if enabled["weak"] {
		weakness, err = readPaperTopicWeakness(ctx, tx, classID, userID)
		if err != nil {
			return nil, err
		}
	}
	rand.Shuffle(len(candidates), func(i, j int) { candidates[i], candidates[j] = candidates[j], candidates[i] })
	chosen := choosePaperCandidates(candidates, count, enabled["difficulty"], enabled["coverage"], weakness)
	items := make([]paperSelection, 0, count)
	for _, candidate := range chosen {
		items = append(items, paperSelection{OfficialID: candidate.id, Points: points})
	}
	return items, nil
}

const unlabelledDifficulty = 3

func readPaperCandidates(ctx context.Context, tx *sql.Tx, filter officialQuestionCriteria, includeTopics bool) ([]paperCandidate, error) {
	topicColumn := "JSON_ARRAY()"
	if includeTopics {
		topicColumn = "COALESCE((SELECT JSON_ARRAYAGG(t.topic) FROM practice_question_topic t WHERE t.question_id=d.question_id),JSON_ARRAY())"
	}
	pool, args := filter.query()
	rows, err := tx.QueryContext(ctx, "SELECT d.question_id,d.subject,"+
		"CASE d.difficulty WHEN '简单' THEN 0 WHEN '中等' THEN 1 WHEN '较难' THEN 2 ELSE 3 END,"+topicColumn+pool, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var candidates []paperCandidate
	for rows.Next() {
		var q paperCandidate
		var topics []byte
		if err := rows.Scan(&q.id, &q.subject, &q.difficulty, &topics); err != nil {
			return nil, err
		}
		if err := json.Unmarshal(topics, &q.topics); err != nil {
			return nil, err
		}
		candidates = append(candidates, q)
	}
	return candidates, rows.Err()
}

func readPaperTopicWeakness(ctx context.Context, tx *sql.Tx, classID, userID int64) (map[paperTopic]float64, error) {
	query := "SELECT d.subject,t.topic,COUNT(*),SUM(a.is_correct=0) " +
		"FROM answer_record a JOIN practice_question_detail d ON d.question_id=a.question_id " +
		"JOIN practice_question_topic t ON t.question_id=d.question_id "
	filter := "WHERE a.user_id=? AND "
	scopeID := userID
	if classID > 0 {
		query += "JOIN study_class_member m ON m.user_id=a.user_id JOIN " + userTable + " u ON u.id=m.user_id AND u.deleted_at IS NULL " +
			"LEFT JOIN user_setting s ON s.user_id=m.user_id "
		filter = "WHERE m.class_id=? AND COALESCE(s.stats_public,1)=1 AND "
		scopeID = classID
	}
	rows, err := tx.QueryContext(ctx, query+filter+"d.exam_year IS NOT NULL GROUP BY d.subject,t.topic", scopeID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	weakness := make(map[paperTopic]float64)
	for rows.Next() {
		var topic paperTopic
		var attempts, wrong int64
		if err := rows.Scan(&topic.subject, &topic.topic, &attempts, &wrong); err != nil {
			return nil, err
		}
		weakness[topic] = float64(wrong) / float64(attempts)
	}
	return weakness, rows.Err()
}

func choosePaperCandidates(pool []paperCandidate, count int, balance, coverage bool, weakness map[paperTopic]float64) []paperCandidate {
	chosen := make([]paperCandidate, 0, count)
	var difficultyUse [unlabelledDifficulty + 1]int
	covered := make(map[string]bool)
	newTopics := func(q paperCandidate) int {
		if !coverage {
			return 0
		}
		total := 0
		for _, topic := range q.topics {
			if !covered[topic] {
				total++
			}
		}
		return total
	}
	weaknessScore := func(q paperCandidate) float64 {
		var score float64
		for _, topic := range q.topics {
			score = max(score, weakness[paperTopic{subject: q.subject, topic: topic}])
		}
		return score
	}
	for range count {
		best := 0
		for i := 1; i < len(pool); i++ {
			a, b := pool[i], pool[best]
			if balance && (a.difficulty == unlabelledDifficulty) != (b.difficulty == unlabelledDifficulty) {
				if a.difficulty != unlabelledDifficulty {
					best = i
				}
				continue
			}
			if balance && difficultyUse[a.difficulty] != difficultyUse[b.difficulty] {
				if difficultyUse[a.difficulty] < difficultyUse[b.difficulty] {
					best = i
				}
				continue
			}
			if added, previous := newTopics(a), newTopics(b); added != previous {
				if added > previous {
					best = i
				}
				continue
			}
			if weaknessScore(a) > weaknessScore(b) {
				best = i
			}
		}
		q := pool[best]
		chosen = append(chosen, q)
		difficultyUse[q.difficulty]++
		for _, topic := range q.topics {
			covered[topic] = true
		}
		pool = slices.Delete(pool, best, best+1)
	}
	if balance {
		slices.SortStableFunc(chosen, func(a, b paperCandidate) int { return cmp.Compare(a.difficulty, b.difficulty) })
	}
	return chosen
}
