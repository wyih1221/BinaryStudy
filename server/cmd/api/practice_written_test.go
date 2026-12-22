package main

import "testing"

func TestWrittenGradeEnforcesRubricAndBlankAnswers(t *testing.T) {
	answers := []string{"逆序维护极值", "", "时间 O(n)，空间 O(1)"}
	rubric := writtenRubrics["exam-2025-41"]
	mark := 3
	parts := []practiceWrittenPartGrade{
		{Number: 1, Feedback: "说明了扫描方向和极值，缺少符号分支", Score: &mark, MaxScore: 99},
		{Number: 2, Feedback: "模型误给分", Score: &mark},
		{Number: 3, Feedback: "复杂度正确", Score: &mark},
	}
	if err := validateWrittenGrade(parts, answers, rubric); err == nil {
		t.Fatal("accepted a score above the rubric maximum")
	}
	two := 2
	parts[2].Score = &two
	if err := validateWrittenGrade(parts, answers, rubric); err != nil {
		t.Fatal(err)
	}
	if parts[0].MaxScore != 4 || *parts[1].Score != 0 || parts[1].Feedback != "未作答" {
		t.Fatalf("failed to apply the trusted rubric and blank rule: %+v", parts)
	}
	if err := validateWrittenGrade(parts, answers, nil); err != nil {
		t.Fatal(err)
	}
	for _, part := range parts {
		if part.Score != nil || part.MaxScore != 0 {
			t.Fatal("emitted an invented score without a rubric")
		}
	}
	parts[2].Number = 2
	if err := validateWrittenGrade(parts, answers, nil); err == nil {
		t.Fatal("accepted a duplicate part number")
	}
}

func TestWrittenGradeStatus(t *testing.T) {
	pick, ok, hasScore := writtenGradeStatus(nil)
	if pick != "已作答" || !ok || hasScore {
		t.Fatalf("unexpected nil status: pick=%q ok=%v hasScore=%v", pick, ok, hasScore)
	}
	pick, ok, hasScore = writtenGradeStatus([]byte(`{"model":"m","parts":[{"number":1,"feedback":"good"}]}`))
	if pick != "已作答" || !ok || hasScore {
		t.Fatalf("unexpected unscored status: pick=%q ok=%v hasScore=%v", pick, ok, hasScore)
	}
	pick, ok, hasScore = writtenGradeStatus([]byte(`{"model":"m","parts":[{"number":1,"feedback":"partial","score":3,"maxScore":4},{"number":2,"feedback":"full","score":2,"maxScore":2}]}`))
	if pick != "5/6" || ok || !hasScore {
		t.Fatalf("unexpected partial status: pick=%q ok=%v hasScore=%v", pick, ok, hasScore)
	}
	pick, ok, hasScore = writtenGradeStatus([]byte(`{"model":"m","parts":[{"number":1,"feedback":"full","score":4,"maxScore":4},{"number":2,"feedback":"full","score":2,"maxScore":2}]}`))
	if pick != "6/6" || !ok || !hasScore {
		t.Fatalf("unexpected full status: pick=%q ok=%v hasScore=%v", pick, ok, hasScore)
	}
}
