package main

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"regexp"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

func TestRandomInviteCode(t *testing.T) {
	pat := regexp.MustCompile(`^[A-HJ-NP-Z2-9]{6}$`)
	seen := make(map[string]bool)
	for i := 0; i < 50; i++ {
		code, err := randomInviteCode()
		if err != nil {
			t.Fatalf("randomInviteCode error: %v", err)
		}
		if !pat.MatchString(code) {
			t.Fatalf("unexpected invite code format: %q", code)
		}
		seen[code] = true
	}
	if len(seen) < 40 {
		t.Fatalf("expected diverse invite codes, got %d unique out of 50", len(seen))
	}
}

func TestTruncateText(t *testing.T) {
	if got := truncateText("  你好世界  ", 10); got != "你好世界" {
		t.Fatalf("got %q", got)
	}
	if got := truncateText("一二三四五六", 4); got != "一二三四…" {
		t.Fatalf("got %q", got)
	}
}

func TestSubmissionViewReturnedAndFeedbacks(t *testing.T) {
	now := time.Now().UTC()
	future := now.Add(24 * time.Hour)
	subAt := now.Add(-time.Minute)
	retAt := now.Add(-10 * time.Second)
	score := 4
	aiScore := 8
	paper := studyPaper{
		ID:          1,
		Title:       "作业",
		Kind:        "homework",
		DueAt:       future,
		ReleaseMode: "after_due",
		TotalPoints: 10,
	}
	s := studySubmission{
		ID:           9,
		PaperID:      1,
		UserID:       2,
		Attempt:      1,
		StartedAt:    subAt,
		ExpiresAt:    future,
		SubmittedAt:  &subAt,
		ReturnedAt:   &retAt,
		ReturnReason: "步骤不完整，请补全",
		Answers:      map[int]string{1: "A"},
		Grades:       map[int]int{1: 4},
		Feedbacks: map[int]studyQuestionFeedback{
			1: {Comment: "再仔细一点", AIScore: &aiScore, AIFeedback: "思路正确", AIModel: "test-model"},
		},
		Score: &score,
	}
	view := submissionView(s, paper, false, now)
	if view["status"] != "returned" {
		t.Fatalf("expected returned status, got %v", view["status"])
	}
	if view["returnReason"] != "步骤不完整，请补全" {
		t.Fatalf("expected returnReason, got %v", view["returnReason"])
	}
	for _, key := range []string{"score", "grades", "feedbacks", "analysis"} {
		if _, ok := view[key]; ok {
			t.Fatalf("returned submission exposed %s before release", key)
		}
	}
	if _, ok := submissionView(s, paper, false, future)["feedbacks"]; !ok {
		t.Fatalf("expected feedbacks visible on returned submission")
	}
}

func TestStudyJSONDecodeRejectsUnknownFields(t *testing.T) {
	gin.SetMode(gin.TestMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodPost, "/api/classes/join-by-code", bytes.NewBufferString(`{"code":"ABC234","extra":1}`))
	var in struct{ Code string }
	if err := readStudyJSON(c, &in, false); err == nil {
		t.Fatal("expected error for unknown JSON field")
	}
}
