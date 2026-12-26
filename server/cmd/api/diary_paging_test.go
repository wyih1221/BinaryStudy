package main

import (
	"fmt"
	"net/url"
	"testing"
)

func TestDiaryPagingAndOlderNotes(t *testing.T) {
	db := isolatedDB(t)
	owner := fixtureUser(t, db)
	call := fixtureAPI(t, db)
	if _, err := db.Exec(`INSERT INTO diary_entry(owner_id,title,body,entry_date,tags,photos)
		WITH RECURSIVE seq AS (SELECT 1 AS n UNION ALL SELECT n+1 FROM seq WHERE n<1000)
		SELECT ?,CONCAT('note ',n),'body','2026-01-01',JSON_ARRAY(),JSON_ARRAY() FROM seq`, owner); err != nil {
		t.Fatal(err)
	}
	const path = "/diary/entries"
	var older diaryEntry
	call(owner, "POST", path, `{"date":"2024-02-29","title":"leap day","body":"archived","paper":"cream"}`, 201, &older)
	seen := map[int64]bool{}
	cursor := ""
	for page := 0; ; page++ {
		var result struct {
			Items      []diaryEntry
			NextCursor string
		}
		call(owner, "GET", path+"?scope=all&limit=100&cursor="+url.QueryEscape(cursor), "", 200, &result)
		if len(result.Items) > 100 || page > 10 {
			t.Fatalf("unexpected diary page size %d at %d", len(result.Items), page)
		}
		for _, entry := range result.Items {
			if seen[entry.ID] {
				t.Fatalf("repeated %d", entry.ID)
			}
			seen[entry.ID] = true
		}
		if result.NextCursor == "" {
			break
		}
		cursor = result.NextCursor
	}
	if len(seen) != 1001 || !seen[older.ID] {
		t.Fatalf("missing old entry: %d", len(seen))
	}
	for _, query := range []string{"limit=0", "limit=1001", "cursor=2025-02-29:1", "cursor=2024-02-29:0"} {
		call(owner, "GET", path+"?"+query, "", 400, nil)
	}
	call(owner, "POST", path, `{"date":"0001-01-01","title":"invalid","paper":"cream"}`, 400, nil)
	check := func(scope string, total int) {
		t.Helper()
		data, err := queryLearningNotes(t.Context(), db, &assistantNoteGrant{owner: owner}, learningQuery{Page: 1, Scope: scope, Keyword: "archived"})
		if err != nil || data.(map[string]any)["total"] != total {
			t.Fatalf("filtered notes in %s: %v, %v", scope, data, err)
		}
	}
	check("active", 1)
	tx, err := db.BeginTx(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	plan, err := previewAssistantNoteWrite(t.Context(), tx, owner, assistantNoteWriteInput{Scope: "active", Action: "edit", Append: "verified", MatchDate: "2024-02-29"}, "2026-01-01")
	tx.Rollback()
	if err != nil || plan == nil || len(plan.Items) != 1 || plan.Items[0].NoteTarget.ID != older.ID {
		t.Fatalf("wrong preview for old entry: %v (%v)", plan, err)
	}
	call(owner, "DELETE", fmt.Sprintf("%s/%d", path, older.ID), "", 200, nil)
	check("active", 0)
	check("deleted", 1)
}
