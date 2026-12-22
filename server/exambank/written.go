package exambank

import (
	"strconv"
	"strings"
)

// The columns correspond to questions 41 through 47 in the source papers.
var writtenPartCounts = map[int][7]int{
	2009: {1, 3, 2, 1, 1, 2, 3},
	2010: {2, 3, 3, 3, 3, 3, 2},
	2011: {3, 3, 4, 4, 1, 2, 4},
	2012: {2, 3, 4, 4, 4, 2, 3},
	2013: {3, 2, 4, 4, 1, 3, 3},
	2014: {3, 3, 3, 4, 3, 2, 1},
	2015: {4, 3, 6, 4, 1, 3, 3},
	2016: {4, 2, 3, 2, 4, 2, 4},
	2017: {2, 3, 5, 4, 3, 1, 4},
	2018: {3, 3, 3, 4, 3, 3, 2},
	2019: {3, 4, 1, 3, 5, 3, 4},
	2020: {3, 3, 4, 3, 1, 3, 2},
	2021: {3, 3, 5, 4, 3, 3, 3},
	2022: {2, 2, 5, 3, 4, 1, 4},
	2023: {2, 2, 4, 4, 2, 4, 4},
	2024: {2, 3, 5, 3, 2, 3, 5},
	2025: {3, 4, 4, 2, 1, 3, 3},
	2026: {2, 4, 4, 4, 2, 2, 4},
	2027: {2, 4, 5, 3, 3, 1, 3},
}

func WrittenPartCount(id string) int {
	if len(id) != len("exam-2009-41") || !strings.HasPrefix(id, "exam-") || id[9] != '-' {
		return 0
	}
	year, yearErr := strconv.Atoi(id[5:9])
	number, numberErr := strconv.Atoi(id[10:])
	if yearErr != nil || numberErr != nil || number < 41 || number > 47 {
		return 0
	}
	return writtenPartCounts[year][number-41]
}
