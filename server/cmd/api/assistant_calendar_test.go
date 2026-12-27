package main

import (
	"encoding/json"
	"io"
	"strings"
	"testing"
)

func TestScheduleRangeIncludesBothEndpoints(t *testing.T) {
	db := isolatedDB(t)
	owner := fixtureUser(t, db)
	if _, err := db.Exec(`INSERT INTO course_schedule (owner_id,content) VALUES (?,?)`, owner,
		`{"active":"t1","tables":[{"id":"t1","name":"spring","startDate":"2026-01-05","weeks":12,"courses":[]}]}`); err != nil {
		t.Fatal(err)
	}
	for _, end := range []string{"2026-03-03", "2026-03-04"} {
		body := `{"operation":"slots","table_id":"t1","from":"2026-01-01","to":"` + end + `"}`
		_, err := handleAssistantSchedule(t.Context(), db, &assistantNoteGrant{owner: owner}, io.NopCloser(strings.NewReader(body)))
		if (err == nil) != (end == "2026-03-03") {
			t.Errorf("unexpected result for range ending %s: %v", end, err)
		}
	}
}

func TestCalendarNotePages(t *testing.T) {
	db := isolatedDB(t)
	owner := fixtureUser(t, db)
	grant := &assistantNoteGrant{owner: owner}
	query := func(body string) (any, error) {
		return handleAssistantCalendar(t.Context(), db, grant, io.NopCloser(strings.NewReader(body)))
	}
	if _, err := query(`{"from":"2026-01-01","to":"2026-02-01"}`); err == nil {
		t.Error("accepted 32 calendar days")
	}
	if _, err := db.ExecContext(t.Context(), `INSERT INTO diary_entry (owner_id,title,body,entry_date,tags,photos)
		WITH RECURSIVE seq AS (SELECT 1 AS n UNION ALL SELECT n+1 FROM seq WHERE n<100)
		SELECT ?,CONCAT('note ',n),'','2026-01-01',JSON_ARRAY(),JSON_ARRAY() FROM seq`, owner); err != nil {
		t.Fatal(err)
	}
	check := func(body string, count int, more bool, pages int) {
		t.Helper()
		result, err := query(body)
		if err != nil {
			t.Fatal(err)
		}
		raw, err := json.Marshal(result)
		if err != nil {
			t.Fatal(err)
		}
		var page struct {
			Notes          []struct{ Date string }
			NotesHasMore   *bool
			NotesPageCount int
		}
		if err := json.Unmarshal(raw, &page); err != nil || len(page.Notes) != count || page.NotesHasMore == nil || *page.NotesHasMore != more || page.NotesPageCount != pages {
			t.Fatalf("wrong calendar page: %d notes, hasMore=%v, error=%v", len(page.Notes), page.NotesHasMore, err)
		}
		if count == 1 && page.Notes[0].Date != "2026-01-31" {
			t.Error("last day's note not returned")
		}
	}
	const month = `{"from":"2026-01-01","to":"2026-01-31"}`
	check(month, 100, false, 1)
	if _, err := db.ExecContext(t.Context(), `INSERT INTO diary_entry (owner_id,title,body,entry_date,tags,photos)
		VALUES (?,'last','','2026-01-31',JSON_ARRAY(),JSON_ARRAY())`, owner); err != nil {
		t.Fatal(err)
	}
	grant = &assistantNoteGrant{owner: owner}
	check(month, 100, true, 2)
	const page2 = `{"from":"2026-01-01","to":"2026-01-31","page":2}`
	if _, err := db.Exec(`INSERT INTO diary_entry(owner_id,title,body,entry_date,tags,photos) VALUES (?,'new','','2026-01-01',JSON_ARRAY(),JSON_ARRAY())`, owner); err != nil {
		t.Fatal(err)
	}
	check(page2, 1, false, 2)
	if _, err := db.Exec("UPDATE diary_entry SET deleted_at=UTC_TIMESTAMP(3) WHERE owner_id=? AND title IN ('note 3','note 4')", owner); err != nil {
		t.Fatal(err)
	}
	check(page2, 1, false, 2)
	if _, err := db.Exec("UPDATE diary_entry SET deleted_at=UTC_TIMESTAMP(3) WHERE owner_id=? AND title='last'", owner); err != nil {
		t.Fatal(err)
	}
	check(page2, 0, false, 2)
	grant = &assistantNoteGrant{owner: owner}
	check(month, 99, false, 1)
	if _, err := db.Exec(`INSERT INTO diary_entry (owner_id,title,body,entry_date,tags,photos)
		WITH RECURSIVE seq AS (SELECT 1 AS n UNION ALL SELECT n+1 FROM seq WHERE n<102)
		SELECT ?,CONCAT('more ',n),'','2026-01-31',JSON_ARRAY(),JSON_ARRAY() FROM seq`, owner); err != nil {
		t.Fatal(err)
	}
	grant = &assistantNoteGrant{owner: owner}
	check(month, 100, true, 3)
	check(`{"from":"2026-01-01","to":"2026-01-31","page":3}`, 1, false, 3)
	check(page2, 100, true, 3)
}
