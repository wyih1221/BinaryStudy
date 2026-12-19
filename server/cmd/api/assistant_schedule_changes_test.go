package main

import (
	"encoding/json"
	"testing"
)

func TestSchedulePreviewComparisonIgnoresJSONKeyOrder(t *testing.T) {
	original := json.RawMessage(`{"id":"x","name":"数据结构","teacher":"王老师"}`)
	persisted := json.RawMessage(`{"id": "x", "teacher": "王老师", "name": "数据结构"}`)
	changed := json.RawMessage(`{"id":"x","name":"数据结构","teacher":"李老师"}`)
	if !scheduleValueEqual(original, persisted) || scheduleValueEqual(original, changed) {
		t.Fatal("compare should ignore storage formatting and detect actual edits")
	}
}
