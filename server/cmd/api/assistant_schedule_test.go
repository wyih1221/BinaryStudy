package main

import (
	"testing"
)

func TestAssistantScheduleSlotsAndConflicts(t *testing.T) {
	// 2026-12-09 is Wednesday; week 1 Monday is 2026-12-07.
	table := courseTable{
		ID:        "t1",
		Name:      "大三上",
		StartDate: "2026-12-09",
		Weeks:     4,
		Periods: []coursePeriod{
			{Start: "08:00", End: "08:45"},
			{Start: "08:55", End: "09:40"},
			{Start: "10:00", End: "10:45"},
		},
		DaysOff: []string{"2026-12-16"},
		Courses: []scheduleCourse{
			{
				ID:      "c1",
				Name:    "数据结构",
				Teacher: "张老师",
				Color:   "#6657de",
				Meetings: []courseMeeting{
					{Day: 1, Start: 1, End: 2, Weeks: []int{1, 2}, Room: "A101"}, // Week 1 Mon (2026-12-07) < startDate, skipped; Week 2 Mon (2026-12-14) kept
					{Day: 3, Start: 1, End: 2, Weeks: []int{1, 2}, Room: "A102"}, // Week 1 Wed (2026-12-09) kept; Week 2 Wed (2026-12-16) in daysOff, skipped
				},
			},
			{
				ID:      "c2",
				Name:    "操作系统",
				Teacher: "李老师",
				Color:   "#227c76",
				Meetings: []courseMeeting{
					{Day: 1, Start: 2, End: 3, Weeks: []int{2}, Room: "B201"}, // Overlaps with c1 on 2026-12-14 period 2
				},
			},
		},
	}

	if problem := validateSchedule(scheduleDocument{Active: "t1", Tables: []courseTable{table}}); problem != "" {
		t.Fatalf("unexpected validation error: %s", problem)
	}

	slots, err := scheduleSlotsInRange(table, "2026-12-07", "2026-12-20")
	if err != nil {
		t.Fatalf("scheduleSlotsInRange failed: %v", err)
	}
	if len(slots) != 3 {
		t.Fatalf("expected 3 slots (2026-12-09 c1, 2026-12-14 c1, 2026-12-14 c2), got %d: %+v", len(slots), slots)
	}
	if slots[0].Date != "2026-12-09" || slots[0].CourseID != "c1" {
		t.Fatalf("unexpected first slot: %+v", slots[0])
	}
	if slots[1].Date != "2026-12-14" || slots[2].Date != "2026-12-14" {
		t.Fatalf("expected week 2 Mon slots on 2026-12-14, got %+v", slots[1:])
	}

	conflicts := scheduleCourseConflicts(table, table.Courses[0])
	if len(conflicts) != 1 || conflicts[0] != "操作系统" {
		t.Fatalf("expected conflict with 操作系统, got %v", conflicts)
	}
	allConflicts := scheduleAllConflicts(table)
	if len(allConflicts) != 1 {
		t.Fatalf("expected 1 conflict pair, got %v", allConflicts)
	}
}

func TestMutateScheduleDocument(t *testing.T) {
	base := schedulePayload{
		Revision: 1,
		Document: scheduleDocument{Tables: []courseTable{}},
	}

	// 1. create_table
	next, meta, err := mutateScheduleDocument(base, assistantScheduleRequest{
		Operation: "create_table",
		TableName: "秋季课表",
		StartDate: "2026-09-07",
	}, "2026-12-15")
	if err != nil {
		t.Fatalf("create_table failed: %v", err)
	}
	if p := validateSchedule(next.Document); p != "" {
		t.Fatalf("created table invalid: %s", p)
	}
	tableID := next.Document.Tables[0].ID
	if next.Document.Active != tableID || meta["active"] != tableID {
		t.Fatalf("expected active=%s", tableID)
	}

	// 2. add_course
	teacher := "王老师"
	next, meta, err = mutateScheduleDocument(next, assistantScheduleRequest{
		Operation:  "add_course",
		CourseName: "计算机网络",
		Teacher:    &teacher,
		Meetings: []courseMeeting{
			{Day: 2, Start: 3, End: 4, Weeks: []int{1, 3, 5}, Room: "C302"},
		},
	}, "2026-12-15")
	if err != nil {
		t.Fatalf("add_course failed: %v", err)
	}
	if p := validateSchedule(next.Document); p != "" {
		t.Fatalf("after add_course invalid: %s", p)
	}
	if len(next.Document.Tables[0].Courses) != 1 {
		t.Fatalf("expected 1 course, got %d", len(next.Document.Tables[0].Courses))
	}
	if len(meta["conflicts"].([]string)) != 0 {
		t.Fatalf("expected no conflicts, got %v", meta["conflicts"])
	}

	// 3. update_course (append meeting)
	next, _, err = mutateScheduleDocument(next, assistantScheduleRequest{
		Operation:  "update_course",
		CourseName: "计算机网络",
		AddMeetings: []courseMeeting{
			{Day: 4, Start: 1, End: 2, Weeks: []int{2, 4}, Room: "C305"},
		},
	}, "2026-12-15")
	if err != nil {
		t.Fatalf("update_course failed: %v", err)
	}
	if len(next.Document.Tables[0].Courses[0].Meetings) != 2 {
		t.Fatalf("expected 2 meetings after update, got %d", len(next.Document.Tables[0].Courses[0].Meetings))
	}

	// 4. add_days_off & remove_days_off
	next, _, err = mutateScheduleDocument(next, assistantScheduleRequest{
		Operation: "add_days_off",
		DaysOff:   []string{"2026-10-01", "2026-10-02", "2026-10-01"},
	}, "2026-12-15")
	if err != nil {
		t.Fatalf("add_days_off failed: %v", err)
	}
	if len(next.Document.Tables[0].DaysOff) != 2 {
		t.Fatalf("expected deduplicated 2 daysOff, got %v", next.Document.Tables[0].DaysOff)
	}
	next, _, err = mutateScheduleDocument(next, assistantScheduleRequest{
		Operation: "remove_days_off",
		DaysOff:   []string{"2026-10-01"},
	}, "2026-12-15")
	if err != nil {
		t.Fatalf("remove_days_off failed: %v", err)
	}
	if len(next.Document.Tables[0].DaysOff) != 1 || next.Document.Tables[0].DaysOff[0] != "2026-10-02" {
		t.Fatalf("expected only 2026-10-02 remaining, got %v", next.Document.Tables[0].DaysOff)
	}

	// 5. Reject invalid date in add_days_off
	if _, _, err := mutateScheduleDocument(next, assistantScheduleRequest{
		Operation: "add_days_off",
		DaysOff:   []string{"not-a-date"},
	}, "2026-12-15"); err == nil {
		t.Fatalf("expected error for invalid daysOff date")
	}
}
