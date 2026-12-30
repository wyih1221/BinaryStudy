package main

import (
	"encoding/json"
	"io"
	"net/http/httptest"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

func TestAssistantStudyPeriod(t *testing.T) {
	db := isolatedDB(t)
	owner, other := fixtureUser(t, db), fixtureUser(t, db)
	now := time.Date(2026, 12, 27, 9, 0, 0, 0, statsLocation)
	first := time.Date(2026, 11, 28, 0, 0, 0, 0, statsLocation)
	add := func(user int64, id string, at time.Time, correct bool) {
		t.Helper()
		if _, err := db.Exec(`INSERT INTO answer_record(user_id,question_id,submission_id,chosen,is_correct,created_at)
			VALUES (?,?,UUID(),'A',?,?)`, user, id, correct, at.UTC()); err != nil {
			t.Fatal(err)
		}
	}
	for _, id := range []string{"01", "02", "03", "04", "05", "06"} {
		add(owner, "exam-2009-"+id, first, false)
	}
	add(owner, "exam-2009-01", now, false)
	add(owner, "exam-2009-07", first.Add(-time.Millisecond), false)
	add(owner, "exam-2009-08", now.Add(time.Millisecond), false)
	add(owner, "exam-2009-09", now, true)
	add(other, "exam-2009-10", now, false)
	result, err := handleAssistantPracticeMistakes(t.Context(), db, &assistantNoteGrant{owner: owner},
		io.NopCloser(strings.NewReader(`{"period":"last30"}`)), now)
	if err != nil {
		t.Fatal(err)
	}
	data := result.(map[string]any)
	total := 0
	for _, n := range data["distinctBySubject"].(map[string]int) {
		total += n
	}
	items := data["items"].([]assistantPracticeMistake)
	if total != 6 || len(items) != 5 || items[0].ID != "exam-2009-01" {
		t.Fatalf("wrong period or owner: total %d, samples %d", total, len(items))
	}
	next, err := handleAssistantPracticeMistakes(t.Context(), db, &assistantNoteGrant{owner: owner},
		io.NopCloser(strings.NewReader(`{"period":"range","from_date":"2026-11-28","to_date":"2026-12-27","page":2,"limit":5}`)), now)
	if err != nil {
		t.Fatal(err)
	}
	page := next.(map[string]any)
	if data["hasMore"] != true || page["total"] != 6 || page["hasMore"] != false || len(page["items"].([]assistantPracticeMistake)) != 1 {
		t.Fatal("invalid distinct pagination")
	}
	if _, err := db.Exec("INSERT INTO wrong_book(user_id,question_id,chosen,created_at) VALUES (?,'exam-2009-10','A',UTC_TIMESTAMP(3))", owner); err != nil {
		t.Fatal(err)
	}
	result, err = queryAssistantLearning(t.Context(), db, &assistantNoteGrant{owner: owner},
		"practice", io.NopCloser(strings.NewReader(`{"operation":"paper_profile"}`)))
	if err != nil {
		t.Fatal(err)
	}
	p := result.(*assistantPaperProfile)
	if h := p.History; len(h) != 10 || h["exam-2009-01"].Attempts != 2 || h["exam-2009-01"].Wrong != 2 ||
		h["exam-2009-09"].Wrong != 0 || !h["exam-2009-10"].Saved || h["exam-2009-10"].Attempts != 0 ||
		p.Catalog["exam-2009-01"] == nil {
		t.Fatalf("unexpected personal paper data: %+v", h)
	}
}

func TestPersonalPaperCatalog(t *testing.T) {
	db := isolatedDB(t)
	owner, other := fixtureUser(t, db), fixtureUser(t, db)
	for _, user := range []int64{owner, other} {
		number := 1
		if user == other {
			number = 2
		}
		if _, err := db.Exec("INSERT INTO practice_paper(user_id,title,question_ids) VALUES (?, 'fixture', JSON_ARRAY(?))",
			user, "exam-2009-0"+strconv.Itoa(number)); err != nil {
			t.Fatal(err)
		}
	}
	result, err := queryAssistantLearning(t.Context(), db, &assistantNoteGrant{owner: owner},
		"practice", io.NopCloser(strings.NewReader(`{"operation":"paper_profile"}`)))
	if err != nil {
		t.Fatal(err)
	}
	p := result.(*assistantPaperProfile)
	for id, q := range p.Catalog {
		if len(q.Topics) == 0 {
			t.Fatalf("%s has no topics", id)
		}
	}
	for id, want := range map[string][2]string{
		"exam-2009-01": {"数据结构", "队列"},
		"exam-2009-11": {"计算机组成原理", "计算机体系结构"},
		"exam-2009-41": {"数据结构", "最短路径"},
		"exam-2009-42": {"数据结构", "链表"},
		"exam-2009-44": {"计算机组成原理", "数据通路"},
		"exam-2014-43": {"计算机网络", "路由表"},
		"exam-2016-41": {"计算机网络", "TCP滑动窗口"},
		"exam-2019-43": {"操作系统", "信号量"},
		"exam-2019-46": {"计算机组成原理", "cache映射方式"},
		"exam-2025-42": {"数据结构", "关键路径"},
	} {
		if q := p.Catalog[id]; q == nil || q.Subject != want[0] || !slices.Contains(q.Topics, want[1]) {
			t.Fatalf("incorrect classification of %s: %+v", id, q)
		}
	}
	if !slices.Equal(p.Recent, []string{"exam-2009-01"}) || len(p.History) != 0 {
		t.Fatalf("recent papers must be owner-scoped and separate from attempts: %+v", p.Recent)
	}
}

func TestPersonalPaperRotationHistory(t *testing.T) {
	db := isolatedDB(t)
	owner, other := fixtureUser(t, db), fixtureUser(t, db)
	for i := 0; i < 52; i++ {
		user := owner
		if i == 51 {
			user = other
		}
		if _, err := db.Exec("INSERT INTO practice_paper(user_id,title,question_ids) VALUES (?, 'rotation', JSON_ARRAY(?,?))",
			user, "q"+strconv.Itoa(i), "shared"); err != nil {
			t.Fatal(err)
		}
	}
	result, err := queryAssistantLearning(t.Context(), db, &assistantNoteGrant{owner: owner},
		"practice", io.NopCloser(strings.NewReader(`{"operation":"paper_profile"}`)))
	if err != nil {
		t.Fatal(err)
	}
	p := result.(*assistantPaperProfile)
	if len(p.History) != 0 || len(p.Recent) != 20 || slices.Contains(p.Recent, "q40") || len(p.RecentPapers) != 50 {
		t.Fatal("expected separate last-ten and last-fifty paper windows, without adding attempts")
	}
	for i, ids := range p.RecentPapers {
		if !slices.Equal(ids, []string{"q" + strconv.Itoa(50-i), "shared"}) {
			t.Fatalf("wrong owner, order or paper boundary at %d: %v", i, ids)
		}
	}
}

func TestAssistantNoteDeliveryStatus(t *testing.T) {
	db := isolatedDB(t)
	for _, auto := range []bool{false, true} {
		owner := fixtureUser(t, db)
		result, err := db.Exec("INSERT INTO assistant_conversation(owner_id,title,updated_at) VALUES (?,'fixture',UTC_TIMESTAMP(3))", owner)
		if err != nil {
			t.Fatal(err)
		}
		id, err := result.LastInsertId()
		if err != nil {
			t.Fatal(err)
		}
		prep := &assistantPreparedRun{owner: owner, autoExecute: auto, conversation: assistantConversation{ID: id},
			message: "生成并保存复习笔记", activity: assistantActivity{Date: "2026-12-27"}}
		reply := assistantReply{KeepStudyAnswer: true, Message: "七天计划正文", Note: &diaryInput{Title: "复习笔记", Body: "慢启动", Paper: "cream"}}
		reply.ProcessSteps = []assistantProcessStep{
			{Kind: "phase", Tool: "review", Label: "发现 1 项待核对问题", Status: "warning", DurationMs: 103},
			{Kind: "phase", Tool: "repair", Label: "已修订回答，等待复查", Status: "done", DurationMs: 230},
			{Kind: "phase", Tool: "recheck", Label: "复查通过", Status: "done", DurationMs: 120},
		}
		data, warning, err := validateAndSaveAssistantReply(t.Context(), db, prep, reply)
		if err != nil || warning != "" {
			t.Fatalf("save: %v %s", err, warning)
		}
		answer := data["messages"].([]assistantMessage)[1]
		if auto {
			if answer.NoteID == nil || answer.Content != "七天计划正文\n\n已保存学习笔记。" {
				t.Fatal("missing saved note")
			}
		} else if answer.NoteID != nil || answer.ScheduleChanges == nil || answer.ScheduleChanges.Status != "pending" ||
			answer.Content != "七天计划正文\n\n笔记已生成，保存待确认。" {
			t.Fatal("missing pending preview")
		}
		var count int
		if !auto {
			if err := db.QueryRow("SELECT COUNT(*) FROM diary_entry WHERE owner_id=?", owner).Scan(&count); err != nil || count != 0 {
				t.Fatalf("preview saved unexpectedly: %d %v", count, err)
			}
			res := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(res)
			c.Params = gin.Params{{Key: "id", Value: strconv.FormatInt(id, 10)}, {Key: "messageId", Value: strconv.FormatInt(answer.ID, 10)}}
			c.Request = httptest.NewRequest("POST", "/", strings.NewReader(`{"action":"confirm","revision":0}`))
			if err := assistantScheduleChangeAction(db)(c, t.Context(), owner, 0); err != nil || res.Code != 200 {
				t.Fatalf("confirm: %d %v", res.Code, err)
			}
			replay := httptest.NewRecorder()
			again, _ := gin.CreateTestContext(replay)
			again.Params = c.Params
			again.Request = httptest.NewRequest("POST", "/", strings.NewReader(`{"action":"confirm","revision":0}`))
			if err := assistantScheduleChangeAction(db)(again, t.Context(), owner, 0); err != nil || replay.Code != 200 ||
				!strings.Contains(replay.Body.String(), "已保存学习笔记。") {
				t.Fatalf("replay: %s %v", replay.Body, err)
			}
			var content string
			if err := db.QueryRow("SELECT content FROM assistant_message WHERE id=?", answer.ID).Scan(&content); err != nil || content != "七天计划正文\n\n已保存学习笔记。" {
				t.Fatalf("history: %s %v", content, err)
			}
		}
		if err := db.QueryRow("SELECT COUNT(*) FROM diary_entry WHERE owner_id=?", owner).Scan(&count); err != nil || count != 1 {
			t.Fatalf("saved notes: %d %v", count, err)
		}
		checkStaleNote(t, db, owner)
		var meta assistantMessageMeta
		var raw []byte
		if err := db.QueryRow("SELECT meta FROM assistant_message WHERE id=?", answer.ID).Scan(&raw); err != nil {
			t.Fatal(err)
		}
		if err := json.Unmarshal(raw, &meta); err != nil || len(meta.ProcessSteps) != 0 {
			t.Fatalf("process history: %+v %v", meta.ProcessSteps, err)
		}
	}
}

func TestPublicAssistantProgress(t *testing.T) {
	display := assistantProcessStep{Kind: "reasoning", Thinking: "先核对题量", DurationMs: 500}
	if got := publicProcessSteps([]assistantProcessStep{display}); len(got) != 1 || got[0] != display {
		t.Fatal("missing model thinking step")
	}
	parts := []assistantProcessStep{{Kind: "reasoning", Content: "甲"}, {Kind: "tool"}, {Kind: "reasoning", Content: "乙"}}
	if got := publicProcessSteps(parts); len(got) != 1 || got[0].Kind != "tool" {
		t.Fatal("raw reasoning exposed")
	}
	steps := []assistantProcessStep{
		{Kind: "phase", Tool: "selection", Label: "替换近期用过的 14 题"},
		{Kind: "phase", Tool: "write", Status: "warning"},
		{Kind: "phase", Tool: "repair", Status: "done"},
		{Kind: "tool", Tool: "query_schedule"},
		{Kind: "phase", Tool: "write", Status: "blocked"},
		{Kind: "phase", Tool: "scope", Status: "skipped"},
		{Kind: "tool", Status: "skipped"},
		{Kind: "phase", Tool: "write", Status: "failed"},
	}
	if got := publicProcessSteps(steps); !slices.Equal(got, steps[3:]) {
		t.Fatal(got)
	}
	plan := &assistantScheduleChanges{}
	for i := 0; i < 5; i++ {
		plan.Items = append(plan.Items, assistantScheduleItem{PaperTarget: &assistantPaperWriteTarget{
			Operation: "create", After: &assistantPaperState{QuestionIDs: make([]string, 5)},
		}})
	}
	if got := paperPreviewMessage(plan); got != "已为你准备了 5 套练习，共 25 题。确认后即可保存。" {
		t.Fatal(got)
	}
	plan.Items[0].Status = "failed"
	if strings.Contains(paperPreviewMessage(plan), "25") {
		t.Fatal("counted failed paper")
	}
}

func TestPaperStudyAnswerSurvivesDecision(t *testing.T) {
	if !paperPreviewOnly("帮我按错题生成试卷，只预览") || !paperPreviewOnly("不用保存") || paperPreviewOnly("生成试卷") {
		t.Fatal("explicit preview must override automatic execution")
	}
	for _, action := range []string{"cancel", "confirm"} {
		message := assistantMessage{ScheduleChanges: &assistantScheduleChanges{
			Status: "pending", WriteKind: "papers", StudyAnswer: "七天复习内容",
			Items: []assistantScheduleItem{{Status: "failed"}},
		}}
		changed, err := advanceScheduleChanges(t.Context(), nil, 1, action, &message)
		if err != nil || !changed || !strings.HasPrefix(message.Content, "七天复习内容\n\n") {
			t.Fatalf("%s: %s %v", action, message.Content, err)
		}
	}
}

func TestMistakeDateBounds(t *testing.T) {
	now := time.Date(2026, 3, 1, 10, 30, 0, 0, statsLocation)
	for _, tc := range []struct {
		q           mistakeQuery
		first, last string
	}{
		{mistakeQuery{Period: "range", From: "2026-02-23", To: "2026-02-28"}, "2026-02-23", "2026-02-28"},
		{mistakeQuery{Period: "last30"}, "2026-01-31", "2026-03-01"},
		{mistakeQuery{Period: "today"}, "2026-03-01", "2026-03-01"},
	} {
		start, end, err := tc.q.bounds(now)
		if err != nil || start.Hour() != 0 || start.Format(time.DateOnly) != tc.first || end.Format(time.DateOnly) != tc.last || end.After(now) {
			t.Fatal(start, end, err)
		}
	}
	if _, _, err := (mistakeQuery{Period: "range", From: "2026-03-01", To: "2026-02-01"}).bounds(now); err == nil {
		t.Fatal("reversed dates")
	}
}

func TestStudyScheduleBatch(t *testing.T) {
	base := schedulePayload{Revision: 1, Document: scheduleDocument{Tables: []courseTable{}}}
	apply := func(req assistantScheduleRequest) {
		t.Helper()
		item, next, err := prepareScheduleItem(base, req, 0, "2026-09-07")
		if err != nil || item.Status == "failed" {
			t.Fatal(err, item.Reason)
		}
		base = next
	}
	for _, name := range []string{"旧一", "旧二", "秋季"} {
		apply(assistantScheduleRequest{Operation: "create_table", TableName: name})
	}
	for i, name := range []string{"数据结构", "计组", "操作系统", "计算机网络", "数据结构实验", "网络实验"} {
		m := courseMeeting{Day: i + 1, Start: 1, End: 2, Weeks: []int{1, 2}, Room: "A"}
		if i >= 4 {
			m.Day = 5
			m.Weeks = nil
			for w := i - 1; w <= 16; w += 2 {
				m.Weeks = append(m.Weeks, w)
			}
		}
		apply(assistantScheduleRequest{Operation: "add_course", TableName: "秋季", CourseName: name, Meetings: []courseMeeting{m}})
	}
	tables := base.Document.Tables
	if len(tables[0].Courses)+len(tables[1].Courses) != 0 || len(tables[2].Courses) != 6 {
		t.Fatal("wrong table")
	}
	for i := 4; i <= 5; i++ {
		weeks := tables[2].Courses[i].Meetings[0].Weeks
		if len(weeks) != 7 || weeks[0] != i-1 {
			t.Fatal(weeks)
		}
	}
	tables[0].Name = "秋季"
	if _, err := resolveScheduleTableIndex(base.Document, "", "秋季"); err == nil {
		t.Fatal("ambiguous name")
	}
}
