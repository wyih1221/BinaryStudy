package main

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"reflect"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

type schedulePart struct {
	Field    string `json:"field"`
	TableID  string `json:"tableId,omitempty"`
	CourseID string `json:"courseId,omitempty"`
}

type schedulePatch struct {
	Part   schedulePart    `json:"part"`
	Before json.RawMessage `json:"before"`
	After  json.RawMessage `json:"after"`
}

type assistantScheduleItem struct {
	Index       int                        `json:"index"`
	Request     assistantScheduleRequest   `json:"request"`
	Label       string                     `json:"label"`
	Before      string                     `json:"before,omitempty"`
	After       string                     `json:"after,omitempty"`
	Status      string                     `json:"status,omitempty"`
	Reason      string                     `json:"reason,omitempty"`
	Patches     []schedulePatch            `json:"patches,omitempty"`
	Note        *diaryInput                `json:"newNote,omitempty"`
	NewMap      *assistantMapDraft         `json:"newMap,omitempty"`
	NoteTarget  *assistantNoteWriteTarget  `json:"noteTarget,omitempty"`
	PaperTarget *assistantPaperWriteTarget `json:"paperTarget,omitempty"`
	Detail      string                     `json:"detail,omitempty"`
	URL         string                     `json:"url,omitempty"`
}

type assistantScheduleChanges struct {
	Kind        string                   `json:"kind"`
	Status      string                   `json:"status"`
	Revision    int                      `json:"revision"`
	Items       []assistantScheduleItem  `json:"items"`
	Retry       []assistantScheduleItem  `json:"retry,omitempty"`
	Creation    bool                     `json:"creation,omitempty"`
	SingleNote  bool                     `json:"singleNote,omitempty"`
	WriteKind   string                   `json:"writeKind,omitempty"`
	StudyAnswer string                   `json:"studyAnswer,omitempty"`
	NoteWrite   *assistantNoteWriteInput `json:"noteWrite,omitempty"`
}

const scheduleChangesKind = "schedule"

func (plan *assistantScheduleChanges) canAutoExecute() bool {
	return len(plan.Items) > 0
}

func scheduleValueEqual(a, b json.RawMessage) bool {
	if bytes.Equal(a, b) {
		return true
	}
	// MySQL JSON can reorder object keys when the preview is persisted.
	var left, right any
	return json.Unmarshal(a, &left) == nil && json.Unmarshal(b, &right) == nil && reflect.DeepEqual(left, right)
}

var explicitScheduleCourseRename = regexp.MustCompile(`^将课表「([^」]+)」里的课程「([^」]+)」改名为「([^」]+)」$`)

func explicitScheduleChanges(message string) []assistantScheduleRequest {
	parts := strings.FieldsFunc(strings.TrimRight(strings.TrimSpace(message), "。！!."), func(c rune) bool { return c == '；' || c == ';' })
	var requests []assistantScheduleRequest
	for _, part := range parts {
		m := explicitScheduleCourseRename.FindStringSubmatch(strings.TrimSpace(part))
		if m == nil {
			return nil
		}
		requests = append(requests, assistantScheduleRequest{Operation: "update_course", TableName: m[1], Query: m[2], CourseName: m[3]})
	}
	return requests
}

func scheduleTableByID(doc *scheduleDocument, id string) *courseTable {
	for i := range doc.Tables {
		if doc.Tables[i].ID == id {
			return &doc.Tables[i]
		}
	}
	return nil
}

func scheduleCourseByID(table *courseTable, id string) *scheduleCourse {
	for i := range table.Courses {
		if table.Courses[i].ID == id {
			return &table.Courses[i]
		}
	}
	return nil
}

func readSchedulePart(doc *scheduleDocument, part schedulePart) (json.RawMessage, error) {
	var value any
	switch part.Field {
	case "active":
		value = doc.Active
	case "primary":
		value = doc.Primary
	default:
		table := scheduleTableByID(doc, part.TableID)
		if table != nil {
			switch part.Field {
			case "table":
				value = table
			case "settings":
				settings := *table
				settings.Courses = nil
				value = settings
			case "course":
				value = scheduleCourseByID(table, part.CourseID)
			}
		}
	}
	return json.Marshal(value)
}

func diffSchedule(before, after *scheduleDocument) ([]schedulePatch, error) {
	parts := []schedulePart{{Field: "active"}, {Field: "primary"}}
	for _, table := range before.Tables {
		next := scheduleTableByID(after, table.ID)
		if next == nil {
			parts = append(parts, schedulePart{Field: "table", TableID: table.ID})
			continue
		}
		parts = append(parts, schedulePart{Field: "settings", TableID: table.ID})
		for _, course := range table.Courses {
			parts = append(parts, schedulePart{Field: "course", TableID: table.ID, CourseID: course.ID})
		}
		for _, course := range next.Courses {
			if scheduleCourseByID(&table, course.ID) == nil {
				parts = append(parts, schedulePart{Field: "course", TableID: table.ID, CourseID: course.ID})
			}
		}
	}
	for _, table := range after.Tables {
		if scheduleTableByID(before, table.ID) == nil {
			parts = append(parts, schedulePart{Field: "table", TableID: table.ID})
		}
	}
	var changes []schedulePatch
	for _, part := range parts {
		oldValue, err := readSchedulePart(before, part)
		if err != nil {
			return nil, err
		}
		newValue, err := readSchedulePart(after, part)
		if err != nil {
			return nil, err
		}
		if !bytes.Equal(oldValue, newValue) {
			changes = append(changes, schedulePatch{Part: part, Before: oldValue, After: newValue})
		}
	}
	return changes, nil
}

func writeSchedulePart(doc *scheduleDocument, patch schedulePatch) error {
	part, after := patch.Part, patch.After
	switch part.Field {
	case "active":
		return json.Unmarshal(after, &doc.Active)
	case "primary":
		return json.Unmarshal(after, &doc.Primary)
	case "table":
		if string(after) == "null" {
			for i := range doc.Tables {
				if doc.Tables[i].ID == part.TableID {
					doc.Tables = append(doc.Tables[:i], doc.Tables[i+1:]...)
					break
				}
			}
			return nil
		}
		var table courseTable
		if err := json.Unmarshal(after, &table); err != nil {
			return err
		}
		doc.Tables = append(doc.Tables, table)
	case "settings", "course":
		table := scheduleTableByID(doc, part.TableID)
		if table == nil {
			return sql.ErrNoRows
		}
		if part.Field == "settings" {
			var settings courseTable
			if err := json.Unmarshal(after, &settings); err != nil {
				return err
			}
			settings.Courses = table.Courses
			*table = settings
			return nil
		}
		if string(after) == "null" {
			for i := range table.Courses {
				if table.Courses[i].ID == part.CourseID {
					table.Courses = append(table.Courses[:i], table.Courses[i+1:]...)
					break
				}
			}
			return nil
		}
		var course scheduleCourse
		if err := json.Unmarshal(after, &course); err != nil {
			return err
		}
		if existing := scheduleCourseByID(table, part.CourseID); existing != nil {
			*existing = course
		} else {
			table.Courses = append(table.Courses, course)
		}
	}
	return nil
}

func cloneSchedule(payload schedulePayload) (schedulePayload, error) {
	raw, err := json.Marshal(payload.Document)
	if err != nil {
		return schedulePayload{}, err
	}
	copy := schedulePayload{Revision: payload.Revision}
	err = json.Unmarshal(raw, &copy.Document)
	return copy, err
}

func schedulePartText(part schedulePart, value json.RawMessage, doc *scheduleDocument) string {
	if string(value) == "null" {
		return "无"
	}
	switch part.Field {
	case "course":
		var course scheduleCourse
		_ = json.Unmarshal(value, &course)
		details := []string{course.Name}
		if course.Teacher != "" {
			details = append(details, course.Teacher)
		}
		details = append(details, course.Color)
		for _, m := range course.Meetings {
			details = append(details, fmt.Sprintf("周%d 第%d–%d节（第%v周） %s", m.Day, m.Start, m.End, m.Weeks, m.Room))
		}
		return strings.Join(details, "，")
	case "table", "settings":
		var table courseTable
		_ = json.Unmarshal(value, &table)
		details := []string{table.Name, fmt.Sprintf("%s 开学，%d 周", table.StartDate, table.Weeks)}
		if part.Field == "table" {
			details = append(details, fmt.Sprintf("%d 门课", len(table.Courses)))
		}
		if len(table.DaysOff) > 0 {
			details = append(details, "停课："+strings.Join(table.DaysOff, "、"))
		}
		if part.Field == "settings" {
			for i, period := range table.Periods {
				details = append(details, fmt.Sprintf("第%d节 %s–%s", i+1, period.Start, period.End))
			}
		}
		return strings.Join(details, "，")
	default:
		var id string
		_ = json.Unmarshal(value, &id)
		if table := scheduleTableByID(doc, id); table != nil {
			return table.Name
		}
		return "无"
	}
}

var scheduleChangeLabels = map[string]string{
	"create_table": "创建课表", "rename_table": "重命名课表", "switch_active": "切换课表", "set_primary": "设为主课表",
	"update_term": "调整学期", "add_days_off": "添加停课", "remove_days_off": "恢复上课",
	"add_course": "添加课程", "update_course": "修改课程", "delete_course": "删除课程",
	"delete_table": "删除课表", "edit_periods": "修改节次时间",
}

func prepareScheduleItem(base schedulePayload, req assistantScheduleRequest, index int, today string) (assistantScheduleItem, schedulePayload, error) {
	item := assistantScheduleItem{Index: index, Request: req, Label: scheduleChangeLabels[req.Operation]}
	if item.Label == "" {
		item.Label = "课表改动"
	}
	// Bind a target once so a switch of the active table cannot redirect a retry.
	if req.Operation != "create_table" && !(req.Operation == "add_course" && len(base.Document.Tables) == 0) {
		name := req.TableName
		if req.Operation == "rename_table" {
			name = ""
		}
		idx, err := resolveScheduleTableIndex(base.Document, req.TableID, name)
		if err != nil {
			item.Status, item.Reason = "failed", "目标课表找不到或不唯一"
			return item, base, nil
		}
		table := base.Document.Tables[idx]
		req.TableID = table.ID
		item.Label += " · " + table.Name
		if req.Operation == "update_course" && req.CourseID == "" {
			name := req.CourseName
			if req.Query != "" {
				name = req.Query
			}
			count := 0
			for _, course := range table.Courses {
				if strings.EqualFold(course.Name, strings.TrimSpace(name)) {
					req.CourseID = course.ID
					count++
				}
			}
			if count != 1 {
				item.Status, item.Reason = "failed", "目标课程找不到或不唯一"
				return item, base, nil
			}
		}
	}
	item.Request = req
	working, err := cloneSchedule(base)
	if err != nil {
		return item, base, err
	}
	next, meta, err := mutateScheduleDocument(working, req, today)
	if errors.Is(err, sql.ErrNoRows) {
		item.Status, item.Reason = "failed", "目标记录已不可用"
		return item, base, nil
	}
	if err != nil {
		item.Status, item.Reason = "failed", err.Error()
		return item, base, nil
	}
	if problem := validateSchedule(next.Document); problem != "" {
		item.Status, item.Reason = "failed", problem
		return item, base, nil
	}
	item.Patches, err = diffSchedule(&base.Document, &next.Document)
	if err != nil {
		return item, base, err
	}
	if len(item.Patches) == 0 {
		item.Status, item.Reason = "skipped", "课表已符合要求，无需修改"
		return item, base, nil
	}
	var before, after []string
	for _, patch := range item.Patches {
		before = append(before, schedulePartText(patch.Part, patch.Before, &base.Document))
		after = append(after, schedulePartText(patch.Part, patch.After, &next.Document))
	}
	item.Before, item.After = strings.Join(before, "；"), strings.Join(after, "；")
	if conflicts, ok := meta["conflicts"].([]string); ok && len(conflicts) > 0 {
		item.Reason = "时间冲突：" + strings.Join(conflicts, "；")
	}
	return item, next, nil
}

func previewScheduleChanges(ctx context.Context, tx *sql.Tx, owner int64, requests []assistantScheduleRequest) (*assistantScheduleChanges, error) {
	base, err := readAssistantSchedule(ctx, tx, owner, false)
	if err != nil {
		return nil, err
	}
	plan := &assistantScheduleChanges{Kind: scheduleChangesKind, Status: "pending"}
	today := time.Now().In(statsLocation).Format(time.DateOnly)
	for _, target := range requests {
		if target.Operation == "delete_course" && target.CourseID == "" {
			return nil, diaryInputError("删除课程前请先选定具体课程")
		}
		item, next, err := prepareScheduleItem(base, target, len(plan.Items), today)
		if err != nil {
			return nil, err
		}
		// Never bind following course additions to an old active table after a failed creation.
		if target.Operation == "create_table" && item.Status == "failed" {
			return nil, diaryInputError("建表失败，未准备后续课程：" + item.Reason)
		}
		plan.Items = append(plan.Items, item)
		base = next
	}
	return plan, nil
}

func applyScheduleItem(ctx context.Context, tx *sql.Tx, owner int64, current schedulePayload, item *assistantScheduleItem) (schedulePayload, error) {
	if item.Status == "failed" || item.Status == "deferred" {
		return current, nil
	}
	if item.Note != nil || item.NewMap != nil {
		return current, applyLearningCreationItem(ctx, tx, owner, item)
	}
	if len(item.Patches) == 0 {
		if item.Status == "skipped" {
			latest, _, err := prepareScheduleItem(current, item.Request, item.Index, time.Now().In(statsLocation).Format(time.DateOnly))
			if err != nil {
				return current, err
			}
			if latest.Status != "skipped" {
				item.Status, item.Reason = "failed", "课表在预览后已改变，请重新预览"
			}
		}
		return current, nil
	}
	allApplied := true
	for _, patch := range item.Patches {
		actual, err := readSchedulePart(&current.Document, patch.Part)
		if err != nil {
			return current, err
		}
		if !scheduleValueEqual(actual, patch.After) {
			allApplied = false
			if !scheduleValueEqual(actual, patch.Before) {
				item.Status, item.Reason = "failed", "目标在预览后已改变，请重新预览"
				return current, nil
			}
		}
	}
	if allApplied {
		item.Status, item.Reason = "skipped", "回读确认已符合目标"
		return current, nil
	}
	next, err := cloneSchedule(current)
	if err != nil {
		return current, err
	}
	for _, patch := range item.Patches {
		actual, err := readSchedulePart(&next.Document, patch.Part)
		if err != nil {
			return current, err
		}
		if scheduleValueEqual(actual, patch.After) {
			continue
		}
		if err := writeSchedulePart(&next.Document, patch); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				item.Status, item.Reason = "failed", "目标课表已不可用"
				return current, nil
			}
			return current, err
		}
	}
	if problem := validateSchedule(next.Document); problem != "" {
		item.Status, item.Reason = "failed", problem
		return current, nil
	}
	if _, err := saveAssistantSchedule(ctx, tx, owner, next); err != nil {
		return current, err
	}
	saved, err := readAssistantSchedule(ctx, tx, owner, true)
	if err != nil {
		return current, err
	}
	for _, patch := range item.Patches {
		actual, err := readSchedulePart(&saved.Document, patch.Part)
		if err != nil || !scheduleValueEqual(actual, patch.After) {
			return current, fmt.Errorf("课表写入后回读不一致：%s", item.Label)
		}
	}
	item.Status = "succeeded"
	for _, patch := range item.Patches {
		if patch.Part.Field != "course" {
			continue
		}
		if table := scheduleTableByID(&saved.Document, patch.Part.TableID); table != nil {
			if course := scheduleCourseByID(table, patch.Part.CourseID); course != nil {
				item.Reason = ""
				if conflicts := scheduleCourseConflicts(*table, *course); len(conflicts) > 0 {
					item.Reason = "时间冲突：" + strings.Join(conflicts, "；")
				}
			}
		}
	}
	return saved, nil
}

func assistantScheduleChangeAction(db *sql.DB) accountAction {
	return func(c *gin.Context, ctx context.Context, owner, version int64) error {
		var input struct {
			Action   string
			Revision int
		}
		if !bindAccountInput(c, &input) {
			return nil
		}
		if input.Action != "confirm" && input.Action != "cancel" && input.Action != "retry" && input.Action != "reduce-note-tags" && !strings.HasPrefix(input.Action, "skip:") {
			badAccountInput(c, "请选择确认、取消或重新预览课表修改")
			return nil
		}
		auditAssistantOperation(ctx, input.Action, "confirm", "cancel", "retry", "reduce-note-tags")
		messageID, _ := strconv.ParseInt(c.Param("messageId"), 10, 64)
		conversationID := assistantConversationID(c)
		tx, err := db.BeginTx(ctx, nil)
		if err != nil {
			return err
		}
		defer tx.Rollback()
		var active int
		if err = tx.QueryRowContext(ctx, "SELECT 1 FROM "+userTable+" WHERE id=? AND session_version=? AND deleted_at IS NULL FOR UPDATE", owner, version).Scan(&active); err != nil {
			return err
		}
		message := assistantMessage{ID: messageID, Role: "assistant"}
		var raw []byte
		err = tx.QueryRowContext(ctx, `SELECT m.content,m.note_edit,m.note_id,m.note_title
			FROM assistant_message m JOIN assistant_conversation s ON s.id=m.conversation_id
			WHERE m.id=? AND s.id=? AND s.owner_id=? AND (
				(m.note_id IS NULL AND JSON_UNQUOTE(JSON_EXTRACT(m.note_edit,'$.kind'))='schedule')
				OR (m.created_note=1 AND m.note_id IS NOT NULL AND m.note_edit IS NULL AND ?='confirm')
			) FOR UPDATE`, messageID, conversationID, owner, input.Action).Scan(&message.Content, &raw, &message.NoteID, &message.NoteTitle)
		if errors.Is(err, sql.ErrNoRows) {
			c.JSON(http.StatusNotFound, response{Code: 40431, Message: "课表修改预览不存在"})
			return nil
		}
		if err != nil {
			return err
		}
		if message.NoteID != nil {
			message.CreatedNote = true
			auditAssistantPlan(assistantAuditFromContext(ctx), message, "stale_or_replayed")
			c.JSON(http.StatusOK, response{Data: message})
			return nil
		}
		var plan assistantScheduleChanges
		if err := json.Unmarshal(raw, &plan); err != nil {
			return err
		}
		message.ScheduleChanges = &plan
		auditResult := "no_change"
		if plan.Revision == input.Revision {
			studyAnswer, hasStudyAnswer := strings.CutSuffix(message.Content, "\n\n"+pendingNoteStatus)
			changed, err := advanceScheduleChanges(ctx, tx, owner, input.Action, &message)
			if err != nil {
				return err
			}
			if changed {
				auditResult = "processed"
				plan.Revision++
				encoded, err := json.Marshal(plan)
				if err != nil {
					return err
				}
				var edit any = string(encoded)
				if plan.SingleNote && plan.Status == "applied" && len(plan.Items) == 1 && plan.Items[0].Status == "succeeded" {
					item := plan.Items[0]
					id, parseErr := strconv.ParseInt(strings.TrimPrefix(item.URL, "/notes/"), 10, 64)
					if parseErr != nil || id <= 0 || item.Note == nil {
						return errors.New("invalid saved note result")
					}
					message.NoteID, message.NoteTitle = &id, &item.Note.Title
					message.CreatedNote = true
					message.Content = "已保存学习笔记。"
					edit = nil
				}
				if plan.SingleNote && hasStudyAnswer {
					message.Content = studyAnswer + "\n\n" + message.Content
				}
				if _, err = tx.ExecContext(ctx, "UPDATE assistant_message SET content=?,note_edit=?,note_id=?,note_title=?,created_note=? WHERE id=?",
					message.Content, edit, message.NoteID, message.NoteTitle, message.NoteID != nil, messageID); err != nil {
					return err
				}
				if err = assistantMessageChanged(ctx, tx, conversationID, owner, messageID); err != nil {
					return err
				}
			}
		} else {
			auditResult = "stale_or_replayed"
		}
		if err := tx.Commit(); err != nil {
			return err
		}
		auditAssistantPlan(assistantAuditFromContext(ctx), message, auditResult)
		c.JSON(http.StatusOK, response{Data: message})
		return nil
	}
}

func advanceScheduleChanges(ctx context.Context, tx *sql.Tx, owner int64, action string, message *assistantMessage) (bool, error) {
	plan := message.ScheduleChanges
	pending := plan.Status == "pending" || len(plan.Retry) != 0
	switch {
	case plan.Creation && plan.Status == "pending" && strings.HasPrefix(action, "skip:"):
		index, err := strconv.Atoi(strings.TrimPrefix(action, "skip:"))
		if err != nil || index < 0 || index >= len(plan.Items) || plan.Items[index].Status != "" {
			return false, nil
		}
		plan.Items[index].Status, plan.Items[index].Reason = "skipped", "已取消此项"
		return true, nil
	case action == "reduce-note-tags":
		changed := previewReducedLearningNotes(plan)
		if changed && plan.Status == "pending" {
			message.Content = "已减少笔记标签，请核对新的预览。确认后才会创建。"
		}
		return changed, nil
	case pending && action == "cancel":
		if len(plan.Retry) != 0 {
			plan.Retry = nil
		} else {
			plan.Status, message.Content = "cancelled", "已取消"+plan.operationLabel()+"。"
			if plan.Creation {
				message.Content = "已取消批量创建。"
			}
			if plan.StudyAnswer != "" {
				message.Content = plan.studyReceipt() + "\n\n" + message.Content
			}
		}
		return true, nil
	case pending && action == "confirm":
		var current schedulePayload
		var err error
		if plan.WriteKind == "" {
			current, err = readAssistantSchedule(ctx, tx, owner, true)
			if err != nil {
				return false, err
			}
		}
		items := plan.Items
		if len(plan.Retry) != 0 {
			items = plan.Retry
		}
		var catalog paperCatalog
		for _, item := range items {
			if item.Status != "" && (plan.WriteKind != "" || plan.Creation) {
				continue
			}
			switch {
			case item.NoteTarget != nil:
				err = applyAssistantNoteWrite(ctx, tx, owner, plan.NoteWrite, &item)
			case item.PaperTarget != nil:
				err = applyAssistantPaperWrite(ctx, tx, owner, &item, &catalog)
			default:
				current, err = applyScheduleItem(ctx, tx, owner, current, &item)
			}
			if err != nil {
				return false, err
			}
			plan.Items[item.Index] = item
		}
		plan.Status, plan.Retry = "applied", nil
		var success, failure, skipped, deferred int
		for _, item := range plan.Items {
			switch item.Status {
			case "succeeded":
				success++
			case "failed":
				failure++
			case "skipped":
				skipped++
			case "deferred":
				deferred++
			}
		}
		message.Content = fmt.Sprintf("%s已逐项回读核对。成功 %d 项，失败 %d 项，无需修改 %d 项。", plan.operationLabel(), success, failure, skipped)
		if plan.Creation {
			message.Content = fmt.Sprintf("创建结果已逐项回读。成功 %d 项，失败 %d 项，无需修改 %d 项。", success, failure, skipped)
			if noteMessage := deferredLearningNoteMessage(plan); noteMessage != "" {
				message.Content += fmt.Sprintf("待调整 %d 项。\n\n%s", deferred, noteMessage)
			}
		}
		if plan.StudyAnswer != "" {
			message.Content = plan.studyReceipt() + "\n\n" + message.Content
		}
		return true, nil
	case !pending && plan.Status == "applied" && action == "retry" && plan.WriteKind == "":
		base, err := readAssistantSchedule(ctx, tx, owner, false)
		if err != nil {
			return false, err
		}
		today := time.Now().In(statsLocation).Format(time.DateOnly)
		for _, failed := range plan.Items {
			if failed.Status != "failed" || failed.Request.Operation == "" {
				continue
			}
			item, next, err := prepareScheduleItem(base, failed.Request, failed.Index, today)
			if err != nil {
				return false, err
			}
			plan.Retry = append(plan.Retry, item)
			base = next
		}
		return len(plan.Retry) > 0, nil
	}
	return false, nil
}

func (plan *assistantScheduleChanges) studyReceipt() string {
	if !strings.Contains(plan.StudyAnswer, "已准备预览，尚未保存。") && !strings.Contains(plan.StudyAnswer, "已生成预览，待确认") {
		return plan.StudyAnswer
	}
	label := "已取消"
	if plan.Status == "applied" {
		label = "已创建"
		for _, item := range plan.Items {
			if item.Status != "succeeded" {
				label = "已处理，逐项结果见回执"
				break
			}
		}
	}
	return strings.NewReplacer("已准备预览，尚未保存。", label+"。", "已生成预览，待确认", label).Replace(plan.StudyAnswer)
}

func (plan *assistantScheduleChanges) operationLabel() string {
	switch plan.WriteKind {
	case "notes":
		return "笔记改动"
	case "papers":
		return "练习组卷"
	default:
		return "课表修改"
	}
}
