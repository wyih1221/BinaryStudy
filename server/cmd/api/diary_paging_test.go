package main

import (
	"fmt"
	"net/url"
	"strings"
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

func TestDiaryCombinedFiltersAndSummary(t *testing.T) {
	db := isolatedDB(t)
	owner, other := fixtureUser(t, db), fixtureUser(t, db)
	call := fixtureAPI(t, db)
	insert := func(user int64, date, tag, body string, deleted bool) int64 {
		t.Helper()
		result, err := db.Exec("INSERT INTO diary_entry(owner_id,title,body,entry_date,tags,photos,deleted_at) VALUES (?,'test',?,?,JSON_ARRAY(?),JSON_ARRAY(),IF(?,UTC_TIMESTAMP(),NULL))", user, body, date, tag, deleted)
		if err != nil {
			t.Fatal(err)
		}
		id, err := result.LastInsertId()
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	const day = "2026-12-26"
	body := strings.Repeat("甲", 1024) + "Tcp_100%"
	foreign := insert(other, day, "网络", body, false)
	grant := &assistantNoteGrant{owner: owner}
	var first int64
	for _, scope := range []string{"active", "deleted"} {
		deleted := scope == "deleted"
		for i := 0; i < 7; i++ {
			id := insert(owner, day, "网络", body, deleted)
			if i == 0 {
				first = id
			}
		}
		insert(owner, "2026-12-25", "网络", body, deleted)
		insert(owner, day, "其它", body, deleted)
		insert(owner, day, "网络", "tcpX1001", deleted)
		if !deleted {
			grant.draftEntryIDs = []int64{insert(owner, day, "网络", body, false)}
		}
		for page, want := range []int{6, 1, 0} {
			data, err := queryLearningNotes(t.Context(), db, grant, learningQuery{Page: page + 1, Day: day, Tag: "网络", Keyword: "TCP_100%", Scope: scope})
			if err != nil {
				t.Fatal(err)
			}
			result := data.(map[string]any)
			items := result["items"].([]map[string]any)
			if result["total"] != 7 || len(items) != want || result["hasMore"] != (page == 0) || (page == 1 && items[0]["id"] != first) {
				t.Fatalf("%s page %d: %v", scope, page+1, result)
			}
		}
	}
	var cards []map[string]any
	call(owner, "GET", fmt.Sprintf("/diary/cards?ids=%d,%d", first, foreign), "", 200, &cards)
	if len(cards) != 1 || cards[0]["body"] != nil || cards[0]["photos"] != nil || cards[0]["excerpt"] != strings.Repeat("甲", 512) {
		t.Fatalf("bad cards: %v", cards)
	}
	var index []map[string]any
	call(owner, "GET", "/diary/index", "", 200, &index)
	if len(index) != 21 || len(index[0]) != 4 || index[0]["body"] != nil {
		t.Fatalf("bad index: %v", index)
	}
	var matches []int64
	call(owner, "GET", "/diary/matches?q=tcp_100%25", "", 200, &matches)
	if len(matches) != 19 {
		t.Fatalf("matches: %v", matches)
	}
	call(owner, "GET", "/diary/cards?ids=0", "", 400, nil)
	call(owner, "GET", "/diary/cards?ids=1,2,3,4,5,6,7", "", 400, nil)
}
