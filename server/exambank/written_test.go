package exambank

import (
	"slices"
	"testing"
)

func TestWrittenMarks(t *testing.T) {
	known, _ := Lookup("exam-2025-42")
	continued, _ := Lookup("exam-2024-47")
	for _, test := range []struct {
		stem  string
		count int
		total int
		parts []int
	}{
		{known.Stem, 4, 10, []int{3, 3, 2, 2}},
		{continued.Stem, 5, 9, []int{1, 1, 2, 3, 2}},
		{"本题满分：9 分\n（1）推导。\n（2）验证。", 2, 9, nil},
		{"（1）计算得分。（3 分）\n（2）证明。", 2, 0, nil},
		{"（1）甲（2 分）\n（1）乙（4 分）", 2, 0, nil},
	} {
		total, parts := WrittenMarks(test.stem, test.count)
		if total != test.total || !slices.Equal(parts, test.parts) {
			t.Errorf("marks = (%d, %v), want (%d, %v)", total, parts, test.total, test.parts)
		}
	}
}
