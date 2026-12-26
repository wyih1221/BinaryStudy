package main

import (
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

func TestDiaryTime(t *testing.T) {
	for _, v := range []string{"", "00:00", "23:59", "24:00", "9:00", "10:70"} {
		input := diaryInput{Date: "2026-12-15", Paper: "cream", EntryTime: v}
		valid := v == "" || v == "00:00" || v == "23:59"
		if (input.normalize() == nil) != valid {
			t.Fatal(v)
		}
	}
}

// Only run against the disposable local migration fixture.
func TestAssistantDiaryLifecycle(t *testing.T) {
	db := isolatedDB(t)
	owner, other := fixtureUser(t, db), fixtureUser(t, db)
	secret := []byte("local-fixture")
	r := gin.New()
	diaryRoutes(r, db, secret)
	call := func(owner int64, method, path, body string, status int) string {
		token, err := issueToken(owner, time.Now(), secret, 0)
		if err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest(method, "/api/diary/entries"+path, strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if w.Code != status {
			t.Fatalf("%s %s: %d %s", method, path, w.Code, w.Body.String())
		}
		return w.Body.String()
	}
	body := `{"title":"fixture","body":"sample","date":"2026-12-15","time":"09:30","paper":"blue","tags":["test"]}`
	var saved struct{ Data diaryEntry }
	if err := json.Unmarshal([]byte(call(owner, "POST", "", body, 201)), &saved); err != nil || saved.Data.EntryTime != "09:30" {
		t.Fatal(err, saved)
	}
	path := fmt.Sprintf("/%d", saved.Data.ID)
	call(other, "DELETE", path, "", 404)
	update := fmt.Sprintf(`{"baseUpdatedAt":%q,%s`, saved.Data.UpdatedAt.Format(time.RFC3339Nano), body[1:])
	call(owner, "PATCH", path, strings.Replace(update, "09:30", "21:15", 1), 200)
	call(owner, "DELETE", path, "", 200)
	call(other, "POST", path+"/restore", "", 404)
	if !strings.Contains(call(owner, "POST", path+"/restore", "", 200), "21:15") {
		t.Fatal("time lost")
	}
	call(owner, "DELETE", path, "", 200)
	call(other, "DELETE", path+"?permanent=1", "", 404)
	call(owner, "DELETE", path+"?permanent=1", "", 200)
	call(owner, "GET", path, "", 404)
}
