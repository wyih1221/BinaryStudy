package main

import (
	"bytes"
	"encoding/json"
	"log"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

var assistantGatewayResources = []string{
	"notes", "schedule", "calendar", "mindmaps", "fortune", "focus", "practice-mistakes",
	"practice-coach", "classes", "questions", "practice", "note-list", "stats", "write-receipt",
}

func captureAssistantAudit(t *testing.T) func() ([]assistantAuditEvent, string) {
	t.Helper()
	var buffer bytes.Buffer
	previous := log.Writer()
	log.SetOutput(&buffer)
	t.Cleanup(func() { log.SetOutput(previous) })
	return func() ([]assistantAuditEvent, string) {
		t.Helper()
		var events []assistantAuditEvent
		var auditLines []string
		for _, line := range strings.Split(buffer.String(), "\n") {
			_, raw, found := strings.Cut(line, "assistant_audit ")
			if !found {
				continue
			}
			var event assistantAuditEvent
			if err := json.Unmarshal([]byte(raw), &event); err != nil {
				t.Fatalf("invalid structured audit event: %v", err)
			}
			events = append(events, event)
			auditLines = append(auditLines, raw)
		}
		return events, strings.Join(auditLines, "\n")
	}
}

func TestAssistantGatewayAuditRejectsAnonymous(t *testing.T) {
	readAudit := captureAssistantAudit(t)
	gateway := new(assistantNoteTools).handler(nil)
	for _, resource := range assistantGatewayResources {
		req := httptest.NewRequest(http.MethodPost, "/"+resource, strings.NewReader(`{"query":"fixture-private-input"}`))
		req.Header.Set("Authorization", "Bearer fixture-unverified-token")
		res := httptest.NewRecorder()
		gateway.ServeHTTP(res, req)
		if res.Code != http.StatusUnauthorized {
			t.Fatalf("%s returned %d", resource, res.Code)
		}
	}
	events, raw := readAudit()
	if len(events) != len(assistantGatewayResources) || strings.Contains(raw, "fixture-") || strings.Contains(raw, "actorId") {
		t.Fatalf("incomplete or unsafe anonymous audit: %s", raw)
	}
	for i, event := range events {
		if event.Source != "tool" || event.Resource != assistantGatewayResources[i] || event.Status != http.StatusUnauthorized || event.Result != "denied" || len(event.Targets) != 0 {
			t.Errorf("unexpected event: %+v", event)
		}
	}
}

func hasAssistantAuditTarget(event assistantAuditEvent, kind, id, result string) bool {
	for _, target := range event.Targets {
		if target.Kind == kind && target.ID == id && (result == "" || target.Result == result) {
			return true
		}
	}
	return false
}
