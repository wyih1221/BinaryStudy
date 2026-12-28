package main

import (
	"crypto/rand"
	"encoding/json"
	"fmt"
	"io"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

func TestPaperSectionCoverage(t *testing.T) {
	ids := []string{"1", "2", "3"}
	for _, tc := range []struct {
		sections [][]string
		random   int
		valid    bool
	}{
		{[][]string{{"1", "2"}, {"3"}}, 0, true},
		{[][]string{{"1", "2"}, {"3"}}, 2, false},
		{[][]string{{"1", "2"}, {"2", "3"}}, 0, false},
		{[][]string{{"1", "2"}}, 0, false},
		{[][]string{{"1", "2", "3", "4"}}, 0, false},
		{[][]string{{"2", "1", "3"}}, 0, false},
		{[][]string{{}, {"1", "2", "3"}}, 0, false},
	} {
		s := new(practicePaperSettings)
		for _, group := range tc.sections {
			s.Sections = append(s.Sections, practicePaperSection{QuestionIDs: group})
		}
		if (validatePaperSections(s, ids, tc.random) == nil) != tc.valid {
			t.Fatal(tc)
		}
	}
	for _, q := range []learningQuery{
		{Scope: "custom", Years: []int{2020}},
		{Scope: "custom", FavoritesOnly: true},
		{Scope: "custom", Types: []string{"judge", "choice"}},
		{Scope: "official", Sort: "oldest"},
	} {
		q.Operation = "list"
		if _, err := queryLearningQuestions(t.Context(), nil, 1, q); err == nil {
			t.Fatal(q)
		}
	}
}

func TestPaperBatchCatalogQueries(t *testing.T) {
	db := isolatedDB(t)
	owner := fixtureUser(t, db)
	tx, err := db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	selects := func() int {
		var name string
		var count int
		if err := tx.QueryRow("SHOW SESSION STATUS LIKE 'Com_select'").Scan(&name, &count); err != nil {
			t.Fatal(err)
		}
		return count
	}
	ids := []string{}
	for i := 1; i <= 10; i++ {
		ids = append(ids, fmt.Sprintf("exam-2009-%02d", i))
	}
	settings, err := json.Marshal(practicePaperSettings{Sections: []practicePaperSection{{Title: "前半", QuestionIDs: ids[:5]}, {Title: "后半", QuestionIDs: ids[5:]}}})
	if err != nil {
		t.Fatal(err)
	}
	req := assistantPaperRequest{Operation: "create", practicePaperUpdate: practicePaperUpdate{Title: new("fixture"), QuestionIDs: ids, Settings: settings}}
	for _, n := range []int{1, 5, 30} {
		requests := make([]assistantPaperRequest, n)
		for i := range requests {
			requests[i] = req
		}
		before := selects()
		started := time.Now()
		plan, err := previewAssistantPaperWrites(t.Context(), tx, owner, requests)
		elapsed := time.Since(started)
		if err != nil {
			t.Fatal(err)
		}
		reads := selects() - before
		t.Logf("%d papers preview SELECT=%d elapsed=%v", n, reads, elapsed)
		if reads != 1 {
			t.Fatal(reads)
		}
		before = selects()
		started = time.Now()
		var catalog paperCatalog
		for i := range plan.Items {
			item := &plan.Items[i]
			if item.PaperTarget == nil {
				t.Fatal(item.Reason)
			}
			if err := applyAssistantPaperWrite(t.Context(), tx, owner, item, &catalog); err != nil || item.Status != "succeeded" {
				t.Fatal(err, item.Reason)
			}
		}
		elapsed = time.Since(started)
		reads = selects() - before
		t.Logf("%d papers save SELECT=%d INSERT=%d elapsed=%v", n, reads, n, elapsed)
		if reads != 1+2*n {
			t.Fatal(reads)
		}
		if n == 1 {
			c, _ := gin.CreateTestContext(httptest.NewRecorder())
			c.Request = httptest.NewRequest("POST", "/", nil)
			c.Params = gin.Params{{Key: "key", Value: strings.TrimPrefix(plan.Items[0].URL, "/practice/papers/")}}
			opened, err := openPracticeAttempt(c, t.Context(), tx, owner)
			if err != nil {
				t.Fatal(err)
			}
			id := opened.(gin.H)["id"].(string)
			c.Params = gin.Params{{Key: "id", Value: id}}
			for _, submitted := range []bool{false, true} {
				if submitted {
					if _, err := finishPracticeAttempt(c, t.Context(), tx, owner); err != nil {
						t.Fatal(err)
					}
				}
				a, err := readPracticeAttempt(t.Context(), tx, owner, id)
				if err != nil || a.Submitted != submitted || !slices.Equal(a.QuestionIDs, ids) || len(a.Paper.Settings.Sections) != 2 || validatePaperSections(a.Paper.Settings, a.QuestionIDs, 0) != nil {
					t.Fatal(err, a)
				}
			}
		}
	}
	req.RandomCount = 5
	random := req
	random.Settings = nil
	plan, err := previewAssistantPaperWrites(t.Context(), tx, owner, []assistantPaperRequest{req, random})
	if err != nil || plan.Items[0].Status != "failed" || len(plan.Items[1].PaperTarget.After.QuestionIDs) != 5 {
		t.Fatal(err, plan)
	}
}

func TestAssistantMixedMistakes(t *testing.T) {
	db := isolatedDB(t)
	owner := fixtureUser(t, db)
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := db.Exec(sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec("INSERT INTO favorite(user_id,question_id) VALUES (?,'exam-2009-01'),(?,'exam-2009-04')", owner, owner)
	exec("INSERT INTO wrong_book(user_id,question_id,chosen,created_at) VALUES (?,'exam-2009-02','A',UTC_TIMESTAMP(3)),(?,'exam-2009-04','A',UTC_TIMESTAMP(3))", owner, owner)
	round := rand.Text()
	exec("INSERT INTO practice_attempt(id,user_id,paper_key,paper_title,question_ids,submitted_at) VALUES (?,?,'test','fixture',JSON_ARRAY('exam-2025-41','exam-2025-42'),UTC_TIMESTAMP(3))", round, owner)
	exec("INSERT INTO practice_written_answer(attempt_id,question_id,parts,grade) VALUES (?,'exam-2025-41',JSON_ARRAY('a'),JSON_OBJECT('score',2,'maxScore',3)),(?,'exam-2025-42',JSON_ARRAY('b'),NULL)", round, round)
	deleted := rand.Text()
	exec("INSERT INTO practice_attempt(id,user_id,paper_key,paper_title,question_ids,submitted_at,result_deleted_at) VALUES (?,?,'test','fixture',JSON_ARRAY('exam-2009-05'),UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))", deleted, owner)
	for _, r := range []struct {
		id    string
		ok    bool
		round any
	}{{"03", false, nil}, {"03", true, nil}, {"04", false, nil}, {"05", false, deleted}} {
		exec("INSERT INTO answer_record(user_id,question_id,submission_id,chosen,is_correct,created_at,practice_round_id) VALUES (?,?,UUID(),'A',?,UTC_TIMESTAMP(3),?)", owner, "exam-2009-"+r.id, r.ok, r.round)
	}
	grant := &assistantNoteGrant{owner: owner}
	for _, tc := range []struct {
		filter string
		total  int
	}{
		{`"years":[2009],"types":["选择题"],"favorites_only":true`, 2},
		{`"years":[2010],"favorites_only":true`, 0},
		{`"types":["综合题"],"favorites_only":true`, 0},
		{`"years":[2009],"types":["选择题"],"page":2`, 40},
	} {
		data, err := queryAssistantLearning(t.Context(), db, grant, "questions", io.NopCloser(strings.NewReader(`{"operation":"list","scope":"official",`+tc.filter+"}")))
		if err != nil {
			t.Fatal(err)
		}
		page := data.(map[string]any)
		if page["total"] != tc.total || len(page["items"].([]learningQuestionRow)) != min(tc.total, 10) {
			t.Fatal(tc, page)
		}
	}
	profile, err := queryAssistantLearning(t.Context(), db, grant, "practice", io.NopCloser(strings.NewReader(`{"operation":"paper_profile"}`)))
	if err != nil {
		t.Fatal(err)
	}
	if q := profile.(*assistantPaperProfile).Catalog["exam-2009-01"]; q.Type != "" || q.Level != "" {
		t.Fatal("unexpected attributes")
	}
	detailed, err := queryAssistantLearning(t.Context(), db, grant, "practice", io.NopCloser(strings.NewReader(`{"operation":"paper_profile","include_attributes":true}`)))
	if err != nil {
		t.Fatal(err)
	}
	if q := detailed.(*assistantPaperProfile).Catalog["exam-2009-01"]; q.Type != "单选题" || q.Level != "中等" {
		t.Fatal(q)
	}
	h := profile.(*assistantPaperProfile).History
	if len(h) != 6 || *h["exam-2009-01"] != (paperHistory{Favorite: true}) || *h["exam-2009-02"] != (paperHistory{Saved: true}) || *h["exam-2009-03"] != (paperHistory{Attempts: 2, Wrong: 1}) || *h["exam-2009-04"] != (paperHistory{Attempts: 1, Wrong: 1, Saved: true, Favorite: true}) || h["exam-2025-41"].Wrong != 1 || h["exam-2025-42"].Ungraded != 1 {
		t.Fatal(h)
	}
	result, err := handleAssistantPracticeMistakes(t.Context(), db, grant, io.NopCloser(strings.NewReader(`{"period":"recent"}`)), time.Now().Add(time.Second))
	if err != nil {
		t.Fatal(err)
	}
	data := result.(map[string]any)
	if data["total"] != 3 || data["ungradedWrittenAttempts"] != 1 {
		t.Fatal(data)
	}
	for _, item := range data["items"].([]assistantPracticeMistake) {
		if h[item.ID] == nil || h[item.ID].Wrong != 1 || item.LatestCorrect == nil || *item.LatestCorrect != (item.ID == "exam-2009-03") {
			t.Fatal(item)
		}
	}
}
