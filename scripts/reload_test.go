package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestReadinessRequiresHealthyTarget(t *testing.T) {
	for _, tc := range []struct {
		agent  bool
		status int
		body   string
		want   bool
	}{
		{false, 200, `{"data":{"status":"ready"}}`, true},
		{false, 503, `{"data":{"status":"ready"}}`, false},
		{false, 200, `{"data":{"status":"starting"}}`, false},
		{true, 200, `{"status":"ok","protocolVersion":7,"buildId":"new"}`, true},
		{true, 200, `{"status":"ok","protocolVersion":6,"buildId":"old"}`, false},
		{true, 200, `{"status":"ok","protocolVersion":7}`, false},
	} {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(tc.status)
			io.WriteString(w, tc.body)
		}))
		got := healthy(server.URL, tc.agent)
		server.Close()
		if got != tc.want {
			t.Errorf("%+v: got %t", tc, got)
		}
	}
}

func TestSwitchDrainsOldRequest(t *testing.T) {
	started, finish, retired := make(chan struct{}), make(chan struct{}), make(chan struct{})
	var live gateway
	live.swap(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		close(started)
		<-finish
		w.WriteHeader(201)
	}), func() { close(retired) })
	old := httptest.NewRecorder()
	go live.ServeHTTP(old, httptest.NewRequest("GET", "/", nil))
	<-started
	live.swap(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(202) }), func() {})
	next := httptest.NewRecorder()
	live.ServeHTTP(next, httptest.NewRequest("GET", "/", nil))
	if next.Code != 202 {
		t.Fatal(next.Code)
	}
	select {
	case <-retired:
		t.Fatal("interrupted a live request")
	default:
	}
	close(finish)
	select {
	case <-retired:
	case <-time.After(time.Second):
		t.Fatal("old worker still running")
	}
	if old.Code != 201 {
		t.Fatal(old.Code)
	}
}
