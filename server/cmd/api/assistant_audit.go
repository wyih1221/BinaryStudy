package main

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

type assistantAuditContextKey struct{}

type assistantAuditTarget struct {
	Kind   string `json:"kind"`
	ID     string `json:"id"`
	Result string `json:"result,omitempty"`
}

type assistantAuditEvent struct {
	Source         string                 `json:"source"`
	Resource       string                 `json:"resource"`
	Operation      string                 `json:"operation,omitempty"`
	ActorID        int64                  `json:"actorId,omitempty"`
	ConversationID int64                  `json:"conversationId,omitempty"`
	MessageID      int64                  `json:"messageId,omitempty"`
	TraceID        string                 `json:"traceId,omitempty"`
	Status         int                    `json:"status"`
	Result         string                 `json:"result"`
	DurationMs     int64                  `json:"durationMs"`
	Targets        []assistantAuditTarget `json:"targets,omitempty"`
}

func assistantAuditFromContext(ctx context.Context) *assistantAuditEvent {
	event, _ := ctx.Value(assistantAuditContextKey{}).(*assistantAuditEvent)
	return event
}

func auditAssistantOperation(ctx context.Context, operation string, allowed ...string) {
	if event := assistantAuditFromContext(ctx); event != nil && slices.Contains(allowed, operation) {
		event.Operation = operation
	}
}

func (event *assistantAuditEvent) targetID(kind string, id int64, result string) {
	if id > 0 {
		event.Targets = append(event.Targets, assistantAuditTarget{Kind: kind, ID: strconv.FormatInt(id, 10), Result: result})
	}
}

var assistantAuditUUID = regexp.MustCompile(`^[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$`)
var assistantAuditQuestion = regexp.MustCompile(`^(?:exam-[0-9]{4}-[0-9]{2}|[0-9]{7})$`)
var assistantAuditTable = regexp.MustCompile(`^(?:[a-fA-F0-9]{16}|[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12})$`)
var assistantAuditPaper = regexp.MustCompile(`^(?:mine-[1-9][0-9]*|(?:mixed-|comprehensive-)?(?:year-[0-9]{4}|all))$`)

func (event *assistantAuditEvent) targetKey(kind, key, result string) {
	if len(key) > 64 {
		return
	}
	if kind == "attempt" && assistantAuditUUID.MatchString(key) ||
		(kind == "schedule_table" || kind == "course") && assistantAuditTable.MatchString(key) ||
		kind == "question" && assistantAuditQuestion.MatchString(key) ||
		kind == "paper" && assistantAuditPaper.MatchString(key) {
		event.Targets = append(event.Targets, assistantAuditTarget{Kind: kind, ID: key, Result: result})
	}
}

func (event *assistantAuditEvent) finish(status int, started time.Time) {
	event.Status = status
	event.DurationMs = time.Since(started).Milliseconds()
	if event.Result == "" {
		switch status {
		case http.StatusUnauthorized, http.StatusForbidden:
			event.Result = "denied"
		case http.StatusNotFound:
			event.Result = "not_found_or_denied"
		case http.StatusConflict:
			event.Result = "conflict"
		default:
			if status >= 500 {
				event.Result = "error"
			} else if status >= 400 {
				event.Result = "invalid"
			} else {
				event.Result = "succeeded"
			}
		}
	}
	encoded, err := json.Marshal(event)
	if err == nil {
		log.Printf("assistant_audit %s", encoded)
	}
}

func auditAssistantConfirmation(resource string, next gin.HandlerFunc) gin.HandlerFunc {
	return func(c *gin.Context) {
		id, _ := strconv.ParseInt(c.Param("messageId"), 10, 64)
		auditAssistantHTTP(c, &assistantAuditEvent{Source: "confirmation", Resource: resource, ConversationID: assistantConversationID(c), MessageID: id}, next)
	}
}

func auditAssistantBusinessWrite(resource, operation string, next gin.HandlerFunc) gin.HandlerFunc {
	return func(c *gin.Context) {
		event := &assistantAuditEvent{Source: "business", Resource: resource, Operation: operation}
		id, _ := strconv.ParseInt(c.Param("id"), 10, 64)
		event.targetID(resource, id, "")
		auditAssistantHTTP(c, event, next)
	}
}

func auditAssistantHTTP(c *gin.Context, event *assistantAuditEvent, next gin.HandlerFunc) {
	started, status := time.Now(), http.StatusInternalServerError
	defer func() { event.finish(status, started) }()
	c.Request = c.Request.WithContext(context.WithValue(c.Request.Context(), assistantAuditContextKey{}, event))
	next(c)
	status = c.Writer.Status()
}

func auditAssistantPlan(event *assistantAuditEvent, message assistantMessage, result string) {
	if event == nil {
		return
	}
	event.Result = result
	var outcomes []string
	if message.NoteID != nil {
		event.targetID("note", *message.NoteID, "")
	}
	if plan := message.RenamePlan; plan != nil {
		for _, item := range plan.Items {
			outcomes = append(outcomes, item.Status)
			event.targetID(item.Kind, item.ID, item.Status)
		}
	}
	if plan := message.ScheduleChanges; plan != nil {
		for _, item := range plan.Items {
			outcomes = append(outcomes, item.Status)
			switch {
			case item.NoteTarget != nil:
				event.targetID("note", item.NoteTarget.ID, item.Status)
			case item.PaperTarget != nil:
				if item.PaperTarget.Before != nil {
					event.targetKey("paper", item.PaperTarget.Before.Paper.Key, item.Status)
				}
				if key, ok := strings.CutPrefix(item.URL, "/practice/papers/"); ok {
					event.targetKey("paper", key, item.Status)
				}
			case item.Request.Operation != "":
				tableID, courseID := item.Request.TableID, item.Request.CourseID
				for _, patch := range item.Patches {
					if tableID == "" {
						tableID = patch.Part.TableID
					}
					if courseID == "" {
						courseID = patch.Part.CourseID
					}
				}
				event.targetKey("schedule_table", tableID, item.Status)
				event.targetKey("course", courseID, item.Status)
			default:
				for path, kind := range map[string]string{"/notes/": "note", "/mind-map/": "mindmap"} {
					if key, ok := strings.CutPrefix(item.URL, path); ok {
						id, _ := strconv.ParseInt(key, 10, 64)
						event.targetID(kind, id, item.Status)
					}
				}
			}
		}
	}
	if result == "processed" {
		switch {
		case event.Operation == "cancel":
			event.Result = "cancelled"
		case event.Operation == "retry" || event.Operation == "reduce-note-tags":
			event.Result = "previewed"
		case slices.Contains(outcomes, "failed") && slices.Contains(outcomes, "succeeded"):
			event.Result = "partially_applied"
		case slices.Contains(outcomes, "failed"):
			event.Result = "failed"
		case slices.Contains(outcomes, "succeeded"):
			event.Result = "applied"
		default:
			event.Result = "no_change"
		}
	}
}
