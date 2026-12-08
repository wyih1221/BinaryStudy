package main

import (
	"strings"
	"testing"
	"time"
)

func TestValidateFocusInput(t *testing.T) {
	now := time.Date(2026, 12, 8, 12, 0, 0, 0, time.UTC)
	cases := []struct {
		name   string
		input  focusInput
		wantOK bool
	}{
		{"valid completed", focusInput{Label: " 高数复习 ", PlannedMinutes: 25, ActualSeconds: 1500, Status: "completed"}, true},
		{"valid stopped", focusInput{Label: "", PlannedMinutes: 45, ActualSeconds: 600, Status: "stopped", StartedAt: "2026-12-08T11:50:00Z"}, true},
		{"label too long", focusInput{Label: strings.Repeat("学", 61), PlannedMinutes: 25, ActualSeconds: 1500, Status: "completed"}, false},
		{"planned out of range", focusInput{PlannedMinutes: 181, ActualSeconds: 1500, Status: "completed"}, false},
		{"actual below 60s", focusInput{PlannedMinutes: 25, ActualSeconds: 59, Status: "stopped"}, false},
		{"invalid status", focusInput{PlannedMinutes: 25, ActualSeconds: 1500, Status: "running"}, false},
		{"invalid startedAt", focusInput{PlannedMinutes: 25, ActualSeconds: 1500, Status: "completed", StartedAt: "bad-time"}, false},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			label, planned, actual, status, startedAt, err := validateFocusInput(tc.input, now)
			if (err == nil) != tc.wantOK {
				t.Fatalf("validateFocusInput error = %v, wantOK = %t", err, tc.wantOK)
			}
			if tc.wantOK {
				if planned != tc.input.PlannedMinutes || actual != tc.input.ActualSeconds || status != tc.input.Status {
					t.Fatalf("unexpected normalized values (%d, %d, %s)", planned, actual, status)
				}
				if strings.TrimSpace(tc.input.Label) != label {
					t.Fatalf("got label %q, want trimmed %q", label, strings.TrimSpace(tc.input.Label))
				}
				if startedAt.IsZero() {
					t.Fatalf("expected non-zero startedAt")
				}
			}
		})
	}
}

func TestComputeFocusStats(t *testing.T) {
	// 2026-12-08 16:30 UTC == 2026-12-09 00:30 UTC+8 (tzOffset=-480)
	nowUTC := time.Date(2026, 12, 8, 16, 30, 0, 0, time.UTC)
	tzOffset := -480 * time.Minute

	rows := []focusSummaryRow{
		{ActualSeconds: 1500, FinishedAt: time.Date(2026, 12, 8, 16, 10, 0, 0, time.UTC)}, // 2026-12-09 local (today)
		{ActualSeconds: 900, FinishedAt: time.Date(2026, 12, 8, 10, 0, 0, 0, time.UTC)},   // 2026-12-08 local (yesterday)
		{ActualSeconds: 600, FinishedAt: time.Date(2026, 12, 7, 10, 0, 0, 0, time.UTC)},   // 2026-12-07 local (2 days ago)
		{ActualSeconds: 1200, FinishedAt: time.Date(2026, 11, 20, 10, 0, 0, 0, time.UTC)}, // outside 7d window
	}

	stats := computeFocusStats(rows, nowUTC, tzOffset)
	if stats.TodayCount != 1 || stats.TodaySeconds != 1500 {
		t.Fatalf("unexpected today stats: %+v", stats)
	}
	if stats.WeekSeconds != 3000 {
		t.Fatalf("got WeekSeconds = %d, want 3000", stats.WeekSeconds)
	}
	if stats.TotalCount != 4 || stats.TotalSeconds != 4200 {
		t.Fatalf("unexpected total stats: %+v", stats)
	}
	if stats.StreakDays != 3 {
		t.Fatalf("got StreakDays = %d, want 3", stats.StreakDays)
	}
	if len(stats.Daily) != 7 || stats.Daily[6].Date != "2026-12-09" || stats.Daily[6].Seconds != 1500 {
		t.Fatalf("unexpected daily buckets: %+v", stats.Daily)
	}
}
