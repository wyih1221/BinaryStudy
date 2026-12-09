package main

import (
	"encoding/json"
	"testing"
)

func TestScheduleValidation(t *testing.T) {
	cases := []struct {
		name   string
		change func(*scheduleDocument)
		valid  bool
	}{
		{"multiple and odd weeks", func(d *scheduleDocument) {
			d.Tables[0].Courses[0].Meetings = append(d.Tables[0].Courses[0].Meetings, courseMeeting{Day: 4, Start: 1, End: 1, Weeks: []int{2}})
		}, true},
		{"invalid active table", func(d *scheduleDocument) { d.Active = "missing" }, false},
		{"overlapping periods", func(d *scheduleDocument) { d.Tables[0].Periods[1].Start = "08:30" }, false},
		{"wrong week", func(d *scheduleDocument) { d.Tables[0].Courses[0].Meetings[0].Weeks = []int{19} }, false},
		{"duplicate week", func(d *scheduleDocument) { d.Tables[0].Courses[0].Meetings[0].Weeks = []int{1, 1} }, false},
		{"invalid date", func(d *scheduleDocument) { d.Tables[0].StartDate = "2026-02-29" }, false},
		{"cleared primary", func(d *scheduleDocument) { empty := ""; d.Primary = &empty }, true},
		{"missing primary", func(d *scheduleDocument) { bad := "nope"; d.Primary = &bad }, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			d := scheduleDocument{Active: "t1", Tables: []courseTable{
				{ID: "t1", Name: "学期", StartDate: "2026-12-07", Weeks: 18, DaysOff: []string{}, Periods: []coursePeriod{{Start: "08:00", End: "08:45"}, {Start: "09:00", End: "09:45"}}, Courses: []scheduleCourse{
					{ID: "c1", Name: "数据结构", Color: "#123456", Meetings: []courseMeeting{{Day: 1, Start: 1, End: 2, Weeks: []int{1, 3, 5}}}},
				}},
			}}
			tc.change(&d)
			if err := validateSchedule(d); (err == "") != tc.valid {
				t.Fatalf("validateSchedule returned %q, want valid=%t", err, tc.valid)
			}
		})
	}
}

func TestSchedulePrimaryCancelJSON(t *testing.T) {
	var doc scheduleDocument
	if err := json.Unmarshal([]byte(`{"active":"t1","primary":"","tables":[]}`), &doc); err != nil {
		t.Fatal(err)
	}
	if doc.Primary == nil || *doc.Primary != "" {
		t.Fatalf("expected non-nil empty primary, got %v", doc.Primary)
	}
	raw, err := json.Marshal(doc)
	if err != nil {
		t.Fatal(err)
	}
	var roundTrip scheduleDocument
	if err := json.Unmarshal(raw, &roundTrip); err != nil {
		t.Fatal(err)
	}
	if roundTrip.Primary == nil || *roundTrip.Primary != "" {
		t.Fatalf("expected round-tripped empty primary, got %v", roundTrip.Primary)
	}
}
