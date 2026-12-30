package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

func TestRegistrationHashWorksForLogin(t *testing.T) {
	hash := hashPassword("example-password")
	if !matchesPassword("example-password", hash) || matchesPassword("wrong-password", hash) {
		t.Fatal("unexpected password verification result")
	}
}

func TestCurrentUserRejectsInvalidTokens(t *testing.T) {
	secret := []byte("test-only-secret-for-checking-tokens")
	expired, err := issueToken(1, time.Now().Add(-31*24*time.Hour), secret, 0)
	if err != nil {
		t.Fatal(err)
	}
	for _, authorization := range []string{"", "Bearer invalid", "Bearer " + expired} {
		recorder := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(recorder)
		c.Request = httptest.NewRequest(http.MethodGet, "/api/me", nil)
		c.Request.Header.Set("Authorization", authorization)
		currentUser(nil, secret)(c)
		if recorder.Code != http.StatusUnauthorized {
			t.Fatalf("got HTTP %d, want 401", recorder.Code)
		}
	}
}
