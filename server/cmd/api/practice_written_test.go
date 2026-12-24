package main

import (
	"context"
	"encoding/base64"
	"strings"
	"testing"

	"binarystudy/server/exambank"
)

func TestWrittenGradeAttachesStemAndReferenceImages(t *testing.T) {
	stem, _ := exambank.Lookup("exam-2025-42")
	reference, _ := exambank.Lookup("exam-2009-41")
	images, err := writtenGradeImages(exambank.ImagePaths(stem.Stem), exambank.ImagePaths(reference.Explanation))
	if err != nil || len(images) != 3 {
		t.Fatalf("expected one stem and two reference images, got %d: %v", len(images), err)
	}
	wantNames := []string{"题干 /api/exam-assets/exam-2025-42/stem-1.png",
		"参考解析 /api/exam-assets/exam-2009-41/explanation-1.png",
		"参考解析 /api/exam-assets/exam-2009-41/explanation-2.png"}
	for i, image := range images {
		payload, ok := strings.CutPrefix(image.DataURL, "data:image/png;base64,")
		if !ok || image.Name != wantNames[i] {
			t.Fatalf("image %d has wrong type or source", i)
		}
		decoded, err := base64.StdEncoding.DecodeString(payload)
		_, path, _ := strings.Cut(image.Name, "/api/exam-assets/")
		original, readErr := exambank.ReadAsset(path)
		if err != nil || readErr != nil || string(decoded) != string(original) {
			t.Fatalf("image %d differs from the local asset", i)
		}
	}
	if !canGradeWritten("exam-2025-42") || canGradeWritten("exam-2019-46") {
		t.Fatal("standalone figures should be gradeable; linked stems should be excluded")
	}
	_, err = requestWrittenGrade(context.Background(), nil, &resolvedAIModel{}, stem, nil, nil)
	if err == nil || !strings.Contains(err.Error(), "选择支持视觉") {
		t.Fatalf("expected a model capability error before making a model request, got %v", err)
	}
}

func TestWrittenGradeEnforcesRubricAndBlankAnswers(t *testing.T) {
	answers := []string{"逆序维护极值", "", "时间 O(n)，空间 O(1)"}
	rubric := writtenRubrics["exam-2025-41"]
	mark := 3
	parts := []practiceWrittenPartGrade{
		{Number: 1, Feedback: "说明了扫描方向和极值，缺少符号分支", Score: &mark, MaxScore: 99},
		{Number: 2, Feedback: "模型误给分", Score: &mark},
		{Number: 3, Feedback: "复杂度正确", Score: &mark},
	}
	grade := practiceWrittenGrade{Parts: parts}
	maxima := []int{rubric[0].MaxScore, rubric[1].MaxScore, rubric[2].MaxScore}
	if err := validateWrittenGrade(&grade, answers, 13, maxima); err == nil {
		t.Fatal("accepted a score above the rubric maximum")
	}
	two := 2
	parts[2].Score = &two
	if err := validateWrittenGrade(&grade, answers, 13, maxima); err != nil {
		t.Fatal(err)
	}
	if parts[0].MaxScore != 4 || *parts[1].Score != 0 || parts[1].Feedback != "未作答" ||
		grade.Score == nil || *grade.Score != 5 || grade.MaxScore != 13 {
		t.Fatalf("failed to apply the trusted rubric and blank rule: %+v", parts)
	}
	parts[2].Number = 2
	if err := validateWrittenGrade(&grade, answers, 13, maxima); err == nil {
		t.Fatal("accepted a duplicate part number")
	}
}

func TestWrittenGradeAllocatesQuestionMarks(t *testing.T) {
	mark := 25
	grade := practiceWrittenGrade{Parts: []practiceWrittenPartGrade{
		{Number: 1, Feedback: "思路正确，缺少边界条件", Score: &mark, MaxScore: 40},
		{Number: 2, Feedback: "错误给分", Score: &mark, MaxScore: 60},
	}}
	answers := []string{"算法思路", " "}
	if err := validateWrittenGrade(&grade, answers, 100, nil); err != nil {
		t.Fatal(err)
	}
	if grade.Score == nil || *grade.Score != 25 || grade.MaxScore != 100 || *grade.Parts[1].Score != 0 {
		t.Fatalf("unexpected percentage grade: %+v", grade)
	}
	grade.Parts[1].MaxScore--
	if err := validateWrittenGrade(&grade, answers, 100, nil); err == nil {
		t.Fatal("accepted mismatched total marks")
	}
	grade.Parts[1].MaxScore++
	grade.Parts[0].Score = nil
	if err := validateWrittenGrade(&grade, answers, 100, nil); err == nil {
		t.Fatal("accepted missing score for a submitted answer")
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
