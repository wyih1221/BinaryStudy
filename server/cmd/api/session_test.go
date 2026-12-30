package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
)

func TestSessionLifetime(t *testing.T) {
	secret := []byte("test-only-session-signing-secret-32")
	now := time.Now().UTC().Truncate(time.Second)
	check := func(age time.Duration, wantValid, wantRenew bool) {
		t.Helper()
		raw, err := issueToken(42, now.Add(-age), secret, 5)
		if err != nil {
			t.Fatal(err)
		}
		rec := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(rec)
		c.Request = httptest.NewRequest(http.MethodGet, "/api/me", nil)
		c.Request.Header.Set("Authorization", "Bearer "+raw)
		_, _, valid := authenticate(c, secret)
		renewed := rec.Header().Get("X-BinaryStudy-Session")
		if valid != wantValid || (renewed != "") != wantRenew {
			t.Fatalf("age %v: valid=%v renewed=%v", age, valid, renewed != "")
		}
		if !wantRenew {
			return
		}
		claims := new(sessionClaims)
		_, err = jwt.ParseWithClaims(renewed, claims, func(*jwt.Token) (any, error) { return secret, nil })
		if err != nil || claims.Subject != "42" || claims.Version != 5 || claims.IssuedAt.Time.Before(now) || claims.ExpiresAt.Sub(claims.IssuedAt.Time) != 30*24*time.Hour {
			t.Fatalf("unexpected renewal: %v", err)
		}
	}
	if localSessions {
		check(29*24*time.Hour, true, true)
		check(30*24*time.Hour, false, false)
	} else {
		check(6*24*time.Hour, true, false)
		check(7*24*time.Hour, false, false)
	}
}
