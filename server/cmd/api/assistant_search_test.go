package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
	"unicode/utf8"
)

func TestAssistantExactNoteSearch(t *testing.T) {
	db := isolatedDB(t)
	owner, other := fixtureUser(t, db), fixtureUser(t, db)
	grant := &assistantNoteGrant{owner: owner}
	const term = "第42题 T(n) = n_%"
	prefix := strings.Repeat("😀", 9000)
	insert := func(user int64, title, body, tags string, deleted bool) {
		t.Helper()
		_, err := db.Exec("INSERT INTO diary_entry(owner_id,title,body,entry_date,tags,photos,deleted_at) VALUES(?,?,?,'2026-12-01',?,'[]',IF(?,UTC_TIMESTAMP(3),NULL))", user, title, body, tags, deleted)
		if err != nil {
			t.Fatal(err)
		}
	}
	for range 7 {
		insert(owner, "长文", prefix+term+"末", "[]", false)
	}
	insert(owner, "😀"+term, "", "[]", false)
	insert(owner, "标签", "", "[\"前\",\"😀"+term+"\"]", false)
	insert(owner, "大小写", strings.ToLower(term), "[]", false)
	insert(owner, "回收站", term, "[]", true)
	insert(other, "其他用户", term, "[]", false)
	type row struct {
		ID                               int64
		Title, Field, Snippet            string
		Start, End, MatchStart, MatchEnd int
	}
	search := func(query assistantNoteQuery) ([]row, int64) {
		t.Helper()
		result, err := grant.search(t.Context(), db, query)
		if err != nil {
			t.Fatal(err)
		}
		data, err := json.Marshal(result)
		if err != nil {
			t.Fatal(err)
		}
		var page struct {
			Notes  []row
			Before int64 `json:"before_id"`
		}
		if err := json.Unmarshal(data, &page); err != nil {
			t.Fatal(err)
		}
		return page.Notes, page.Before
	}
	first, before := search(assistantNoteQuery{Query: term})
	if len(first) != 8 || before == 0 || first[0].Field != "tag" || first[1].Field != "title" {
		t.Fatalf("first: %+v", first)
	}
	second, after := search(assistantNoteQuery{Query: term, BeforeID: before})
	if len(second) != 1 || after != 0 || second[0].ID >= before {
		t.Fatalf("second: %+v", second)
	}
	for _, v := range append(first, second...) {
		text := []rune(v.Snippet)
		if v.Field == "body" && v.MatchStart != 9000 || v.Field != "body" && v.MatchStart != 1 || v.End-v.Start != len(text) || len(text) > 96+utf8.RuneCountInString(term) || string(text[v.MatchStart-v.Start:v.MatchEnd-v.Start]) != term {
			t.Fatalf("incorrect position %+v", v)
		}
	}
	if _, ok := grant.coverage.Load(first[0].ID); ok {
		t.Fatal("snippet granted full coverage")
	}
	for _, q := range []assistantNoteQuery{{Query: "["}, {Query: term, From: "2026-12-02"}} {
		if rows, _ := search(q); len(rows) != 0 {
			t.Fatal(rows)
		}
	}
	if rows, _ := search(assistantNoteQuery{}); len(rows) != 8 || rows[0].Snippet != "" {
		t.Fatal(rows)
	}
	if _, err := grant.search(t.Context(), db, assistantNoteQuery{Query: strings.Repeat("题", 129)}); err == nil {
		t.Fatal("oversized term")
	}
}

func TestAssistantExactAttachmentSearch(t *testing.T) {
	db := isolatedDB(t)
	owner, other := fixtureUser(t, db), fixtureUser(t, db)
	var raw [16]byte
	rand.Read(raw[:])
	id := hex.EncodeToString(raw[:])
	const term = "ABC\nX"
	text := term + strings.Repeat("😀", 8100) + term + "末"
	size := utf8.RuneCountInString(text)
	if _, err := db.Exec("INSERT INTO assistant_attachment VALUES(?,?, '资料.txt',?,?,'ready',UTC_TIMESTAMP(3))", id, owner, text, size); err != nil {
		t.Fatal(err)
	}
	grant := &assistantNoteGrant{owner: owner, attachments: map[string]assistantReference{id: {ID: id, Chars: size}}}
	query := attachmentQuery{ID: id, Query: term, Offset: 1, Limit: 5}
	read := func() map[string]any {
		t.Helper()
		data, _ := json.Marshal(query)
		result, err := attachmentReader(db)(t.Context(), grant, httptest.NewRequest("POST", "/attachments", strings.NewReader(string(data))))
		if err != nil {
			t.Fatal(err)
		}
		data, _ = json.Marshal(result)
		var got map[string]any
		if err := json.Unmarshal(data, &got); err != nil {
			t.Fatal(err)
		}
		return got
	}
	got := read()
	if got["text"] != term || got["found"] != true || got["matchStart"] != 8105.0 || got["matchEnd"] != 8110.0 {
		t.Fatal(got)
	}
	query.Offset = 8110
	if miss := read(); len(miss) != 3 || miss["found"] != false || miss["id"] != id || miss["total"] != float64(size) {
		t.Fatal(miss)
	}
	query.Offset = 0
	if hit := read(); hit["matchStart"] != 0.0 {
		t.Fatal(hit)
	}
	query.Limit = 4
	if _, err := grant.readAttachment(t.Context(), db, query); err == nil {
		t.Fatal("truncated keyword")
	}
	query.Limit = 5
	grant.owner = other
	if _, err := grant.readAttachment(t.Context(), db, query); err == nil {
		t.Fatal("cross-account attachment")
	}
}
