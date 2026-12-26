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

func TestFocusRetryPreservesCompletionTime(t *testing.T) {
	db := isolatedDB(t)
	owner, other := fixtureUser(t, db), fixtureUser(t, db)
	call := fixtureAPI(t, db)
	const path = "/focus/sessions"
	const input = `{"label":"review","plannedMinutes":5,"actualSeconds":120,"status":"stopped","startedAt":"2026-01-01T23:50:00+08:00","finishedAt":"2026-01-01T23:55:00+08:00"}`
	var first, retry, separate struct{ Session focusSession }
	call(owner, "POST", path, input, 201, &first)
	call(owner, "POST", path, input, 201, &retry)
	call(other, "POST", path, input, 201, &separate)
	if first.Session.ID == 0 || first.Session.ID != retry.Session.ID || first.Session.ID == separate.Session.ID {
		t.Errorf("retry created duplicate or crossed accounts: %d %d %d", first.Session.ID, retry.Session.ID, separate.Session.ID)
	}
	if got := retry.Session.FinishedAt.UTC().Format(time.RFC3339); got != "2026-01-01T15:55:00Z" {
		t.Errorf("using retry time instead of completion time: %s", got)
	}
	for _, change := range [][2]string{{"review", "other"}, {"Minutes\":5", "Minutes\":6"}, {"120", "121"}, {"stopped", "completed"}, {"23:55", "23:56"}} {
		var conflict struct{ Session focusSession }
		call(owner, "POST", path, strings.Replace(input, change[0], change[1], 1), 409, &conflict)
		if conflict.Session != first.Session {
			t.Fatalf("conflict didn't return original session: %+v", conflict)
		}
	}
	for _, invalid := range []string{"2026-01-01T23:49:00+08:00", "2026-01-01T23:51:00+08:00", "wrong-date"} {
		call(owner, "POST", path, strings.Replace(input, "2026-01-01T23:55:00+08:00", invalid, 1), 400, nil)
	}
	var list struct{ Total int }
	call(owner, "GET", path, "", 200, &list)
	if list.Total != 1 {
		t.Fatalf("unexpected total: %d", list.Total)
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
