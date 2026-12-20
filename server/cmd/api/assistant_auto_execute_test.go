package main

import "testing"

func TestSchedulePlanAutoExecuteAllowsAllNonEmptyPlans(t *testing.T) {
	for _, tt := range []struct {
		name string
		plan assistantScheduleChanges
		want bool
	}{
		{name: "empty"},
		{name: "learning creation", plan: assistantScheduleChanges{
			Creation: true,
			Items: []assistantScheduleItem{
				{Note: &diaryInput{}},
				{Status: "failed"},
				{Request: assistantScheduleRequest{Operation: "add_course"}},
			},
		}, want: true},
		{name: "deletion", plan: assistantScheduleChanges{Items: []assistantScheduleItem{
			{Request: assistantScheduleRequest{Operation: "delete_course"}},
		}}, want: true},
		{name: "mixed edit and deletion", plan: assistantScheduleChanges{Items: []assistantScheduleItem{
			{Request: assistantScheduleRequest{Operation: "delete_table"}},
			{Request: assistantScheduleRequest{Operation: "update_course"}},
		}}, want: true},
	} {
		t.Run(tt.name, func(t *testing.T) {
			if got := tt.plan.canAutoExecute(); got != tt.want {
				t.Fatalf("canAutoExecute()=%t, want %t", got, tt.want)
			}
		})
	}
}
