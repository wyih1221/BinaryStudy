package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"github.com/go-sql-driver/mysql"
)

var imageFollowUp = regexp.MustCompile("上[一张个]*.{0,6}图|刚才.{0,6}图|之前.{0,6}图|前面.{0,6}图|先前.{0,6}图|第.{1,3}张|最后一张|两张|两题|两道|它们|原图|这张.{0,6}图|那张.{0,6}图")
var simpleQuestion = regexp.MustCompile("^(?:请|帮我|请帮我)?(?:解释|什么是|介绍一下|讲讲)[^，。；,;！？?]{1,32}[？?。]?$")
var userContext = regexp.MustCompile("我|我的|笔记|草稿|记录|错题|试卷|题库|真题|课表|日历|导图|专注|抽签|班级|刚才|上次|之前|这个|那个|这道|这张|附件|并|然后|保存|创建|生成|删除|查询|统计|学习情况|课程|日程|番茄|收藏|做过|答错|最近|昨天|今天")

type assistantActivity struct {
	Date         string `json:"date"`
	Answers      int    `json:"answers"`
	Correct      int    `json:"correct"`
	FocusCount   int    `json:"focusCount"`
	FocusSeconds int    `json:"focusSeconds"`
}

type assistantReply struct {
	Partial          bool                       `json:"partial,omitempty"`
	InputLimit       bool                       `json:"inputLimit,omitempty"`
	PaperScope       string                     `json:"paperScope,omitempty"`
	KeepStudyAnswer  bool                       `json:"keepStudyAnswer,omitempty"`
	Plan             json.RawMessage            `json:"notePlan,omitempty"`
	SchedulePlan     json.RawMessage            `json:"schedulePlan,omitempty"`
	ScheduleMutated  bool                       `json:"scheduleMutated,omitempty"`
	MindMapPlan      json.RawMessage            `json:"mindMapPlan,omitempty"`
	MindMapMutated   bool                       `json:"mindMapMutated,omitempty"`
	UtilityPlan      json.RawMessage            `json:"utilityPlan,omitempty"`
	FortuneMutated   bool                       `json:"fortuneMutated,omitempty"`
	FocusMutated     bool                       `json:"focusMutated,omitempty"`
	ReasoningMs      int64                      `json:"reasoningMs,omitempty"`
	ToolSteps        []assistantToolStep        `json:"toolSteps,omitempty"`
	ProcessSteps     []assistantProcessStep     `json:"processSteps,omitempty"`
	Suggestions      []string                   `json:"suggestions,omitempty"`
	Summary          string                     `json:"summary"`
	SummarySkipped   bool                       `json:"summarySkipped,omitempty"`
	Title            string                     `json:"title,omitempty"`
	Message          string                     `json:"message"`
	Note             *diaryInput                `json:"note,omitempty"`
	OpenNoteID       int64                      `json:"openNoteId,omitempty"`
	EditNote         *assistantNoteEditInput    `json:"editNote,omitempty"`
	Rename           *assistantRenameInput      `json:"rename,omitempty"`
	ScheduleChanges  []assistantScheduleRequest `json:"scheduleChanges,omitempty"`
	LearningCreation *assistantLearningCreation `json:"learningCreation,omitempty"`
	PaperWrites      []assistantPaperRequest    `json:"paperWrites,omitempty"`
	NoteWrite        *assistantNoteWriteInput   `json:"-"`
}

type assistantPreparedRun struct {
	started time.Time
	turnID  string
	saved   bool
	files   assistantFiles
	through int64

	owner        int64
	version      int64
	conversation assistantConversation
	revision     int64
	apiKey       []byte
	outputAPIKey []byte
	providerName string
	message      string
	autoExecute  bool

	activity             assistantActivity
	resumeInput          []byte
	payload              []byte
	grant                *assistantNoteGrant
	revoke               func()
	localRename          *assistantRenameInput
	localScheduleChanges []assistantScheduleRequest
	references           []assistantReference
	images               []assistantImage
	imageDestination     *assistantImageDestination
}

func prepareAssistantRun(c *gin.Context, ctx context.Context, db *sql.DB, secret, key []byte, enabled bool, noteTools *assistantNoteTools) (*assistantPreparedRun, bool) {
	started := time.Now()
	owner, version, ok := authenticate(c, secret)
	if !ok {
		unauthorized(c)
		return nil, false
	}
	if err := checkAccountSession(ctx, db, owner, version); err != nil {
		accountFailure(c, err)
		return nil, false
	}
	conversation, revision, err := readAssistantConversation(ctx, db, owner, assistantConversationID(c))
	if err != nil {
		assistantConversationFailure(c, err)
		return nil, false
	}
	var input struct {
		ReadOnly             bool
		Message              string
		Draft                string                `json:"draft"`
		DraftEntryIDs        []int64               `json:"draftEntryIds"`
		Model                string                `json:"model"`
		OutputModel          string                `json:"outputModel"`
		ThinkingEffort       string                `json:"thinkingEffort"`
		DeepThinking         bool                  `json:"deepThinking"`
		AutoExecute          bool                  `json:"autoExecute"`
		References           []assistantReference  `json:"references"`
		Images               []assistantImageInput `json:"images"`
		ReplaceFromMessageID int64                 `json:"replaceFromMessageId"`
	}
	var activity assistantActivity

	var files assistantFiles
	var through, cursor int64
	var summary string

	var compact []assistantContextMessage
	history := []assistantContextMessage{}
	var references []assistantReference
	var referenceSummary []assistantReference
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 24<<20)
	if len(c.GetHeader("X-Assistant-Turn")) > 128 || c.ShouldBindJSON(&input) != nil || len(input.Draft) > 900000 {
		badAccountInput(c, "提问、图片或草稿内容过长")
		return nil, false
	}
	if input.ReplaceFromMessageID != 0 {
		badAccountInput(c, "请刷新页面，编辑后将追加消息并保留原回执")
		return nil, false
	}
	if n := utf8.RuneCountInString(input.Message); n > assistantMessageLimit {
		badAccountInput(c, fmt.Sprintf("正文为 %d 字符，上限 50000，请将长正文转为附件", n))
		return nil, false
	}
	if strings.TrimSpace(input.Message) == "" {
		input.Message = ""
	}
	if input.Message == "" && len(input.Images) > 0 {
		input.Message = "请帮我解析这张图片的内容。"
	} else if input.Message == "" {
		for _, ref := range input.References {
			if ref.Kind == "file" {
				input.Message = "请帮我解析这个文件的内容。"
				break
			}
		}
	}
	if input.Message == "" {
		badAccountInput(c, "请输入 1 至 50000 个字符")
		return nil, false
	}
	input.Model = strings.TrimSpace(input.Model)
	input.ThinkingEffort = strings.TrimSpace(input.ThinkingEffort)
	switch input.ThinkingEffort {
	case "", "auto", "low", "medium", "high":
	default:
		badAccountInput(c, "不支持的思考强度档位")
		return nil, false
	}
	if len(input.References) > 10 {
		badAccountInput(c, "单轮最多引用 10 项内容")
		return nil, false
	}
	references, err = resolveAssistantReferences(ctx, db, owner, version, input.References)
	if err != nil {
		var invalid diaryInputError
		switch {
		case errors.Is(err, sql.ErrNoRows):
			badAccountInput(c, "引用已失效或无权访问，请移除后重新选择")
		case errors.As(err, &invalid):
			badAccountInput(c, invalid.Error())
		default:
			accountFailure(c, err)
		}
		return nil, false
	}
	for _, ref := range references {
		if ref.Kind == "file" {
			// Attachment text cannot opt a turn into automatic writes.
			input.AutoExecute = false
			if !attachmentAction.MatchString(input.Message) {
				input.ReadOnly = true
			}
		}
		ref.Content, ref.ContextImages = "", nil
		referenceSummary = append(referenceSummary, ref)
	}
	if c.GetHeader("X-Assistant-Resume") == "" && !input.ReadOnly && input.Draft == "" && len(input.Images) == 0 && len(references) == 0 {
		if rename := explicitAssistantRename(input.Message); rename != nil {
			return &assistantPreparedRun{
				owner: owner, version: version, conversation: conversation, revision: revision, autoExecute: input.AutoExecute && !paperPreviewOnly(input.Message),
				message: input.Message, localRename: rename, revoke: func() {},
			}, true
		}
		if changes := explicitScheduleChanges(input.Message); len(changes) > 0 {
			return &assistantPreparedRun{
				owner: owner, version: version, conversation: conversation, revision: revision, autoExecute: input.AutoExecute && !paperPreviewOnly(input.Message),
				message: input.Message, localScheduleChanges: changes, revoke: func() {},
			}, true
		}
	}
	resolved, ok := resolveUserAIModel(c, ctx, db, key, owner, input.Model, enabled)
	if !ok {
		return nil, false
	}
	var outputModel *resolvedAIModel
	if requested := strings.TrimSpace(input.OutputModel); requested != "" {
		outputModel, ok = resolveUserAIModel(c, ctx, db, key, owner, requested, enabled)
		if !ok {
			return nil, false
		}
	}
	files, err = readAssistantFiles(ctx, db, owner)
	if err != nil {
		accountFailure(c, err)
		return nil, false
	}
	err = db.QueryRowContext(ctx, "SELECT COALESCE(context_summary,''),summary_through FROM assistant_conversation WHERE id=? AND owner_id=?", conversation.ID, owner).Scan(&summary, &cursor)
	if err != nil {
		accountFailure(c, err)
		return nil, false
	}
	history, err = readAssistantContext(ctx, db, owner, conversation.ID, cursor, 0)
	if err != nil {
		assistantConversationFailure(c, err)
		return nil, false
	}
	compact, history = splitHistoryWithBudget(history, len(files.Agents)+len(files.Memory)+len(summary)+len(input.Message)+len(input.Draft), resolved.ContextWindow)
	destination := assistantImageDestination{ConfigID: resolved.ID, BaseURL: resolved.BaseURL, ModelID: resolved.ModelID}
	images, err := resolveAssistantImages(ctx, db, owner, conversation.ID, 0, input.Images, destination)
	if err != nil {
		var inputErr assistantImageInputError
		if errors.As(err, &inputErr) {
			badAccountInput(c, inputErr.Error())
		} else {
			accountFailure(c, err)
		}
		return nil, false
	}
	var imageDestination *assistantImageDestination
	if resolved.SupportsVision && imageFollowUp.MatchString(input.Message) {
		err := attachRecentAssistantImages(history, destination, func(messageID int64) (assistantMessageImages, error) {
			return readAssistantMessageImages(ctx, db, owner, conversation.ID, messageID)
		})
		if err != nil {
			accountFailure(c, err)
			return nil, false
		}
	}
	if resolved.SupportsVision && len(images) > 0 {
		imageDestination = &destination
	}
	if len(compact) > 0 {
		through = compact[len(compact)-1].ID
	}
	activityStarted := time.Now()
	activity.Date = activityStarted.In(statsLocation).Format(time.DateOnly)
	run := gin.H{"message": input.Message, "history": history, "activity": gin.H{"date": activity.Date}}
	greeting := false
	if len(images) == 0 && len(references) == 0 && input.Draft == "" {
		switch strings.ToLower(strings.TrimRight(input.Message, "!！。？?")) {
		case "在吗", "在不在", "早安", "下午好", "晚上好", "你好", "您好", "嗨", "谢谢", "hi", "hello", "早上好", "晚安":
			greeting = true
		default:
			topic := strings.TrimPrefix(strings.TrimPrefix(input.Message, "请"), "帮我")
			greeting = simpleQuestion.MatchString(input.Message) && !userContext.MatchString(topic)
		}
	}
	if !greeting {
		activity, err = readAssistantActivity(ctx, db, owner, activityStarted)
		if err != nil {
			accountFailure(c, err)
			return nil, false
		}
		run["activity"] = activity
	}
	var grant *assistantNoteGrant
	revoke := func() {}
	run["model"] = resolved.ModelID
	run["providerName"] = resolved.Name
	run["supportsThinking"] = resolved.SupportsThinking
	run["supportsVision"] = resolved.SupportsVision
	run["contextWindow"] = resolved.ContextWindow
	run["maxOutputTokens"] = resolved.MaxOutputTokens
	run["baseUrl"] = resolved.BaseURL
	var outputAPIKey []byte
	if outputModel != nil {
		run["outputModel"] = gin.H{
			"model": outputModel.ModelID, "baseUrl": outputModel.BaseURL,
			"contextWindow": outputModel.ContextWindow, "maxOutputTokens": outputModel.MaxOutputTokens,
		}
		outputAPIKey = outputModel.apiKey
	}
	if resolved.SupportsThinking {
		if input.ThinkingEffort != "" {
			run["thinkingEffort"] = input.ThinkingEffort
		}
		if input.DeepThinking || input.ThinkingEffort == "medium" || input.ThinkingEffort == "high" {
			run["deepThinking"] = true
		}
	}
	if len(references) > 0 {
		run["references"] = references
	}
	if len(images) > 0 {
		run["images"] = images
	}
	run["draft"] = input.Draft
	run["readOnly"] = input.ReadOnly
	if input.ReadOnly {
		files.Auto = false
	}
	run["agents"] = files.Agents
	run["memory"] = files.Memory
	run["summary"] = summary
	run["needTitle"] = revision == 0
	if through > 0 {
		run["compact"] = compact
	}
	token, scope, revokeFn := noteTools.grant(owner, version, conversation.ID, input.DraftEntryIDs...)
	if !greeting {
		activityAudit := assistantAuditEvent{Source: "turn_context", Resource: "activity", Operation: "today_activity",
			ActorID: owner, ConversationID: conversation.ID, TraceID: scope.traceID}
		activityAudit.finish(http.StatusOK, activityStarted)
	}
	scope.turn, scope.readOnly = ctx, input.ReadOnly
	scope.attachments = make(map[string]assistantReference)
	for _, ref := range references {
		if ref.Kind == "file" {
			scope.attachments[ref.ID] = ref
		}
	}
	scope.previewOnly = paperPreviewOnly(input.Message)
	scope.turnID = c.GetHeader("X-Assistant-Turn")
	grant = scope
	revoke = revokeFn
	run["noteAccess"] = gin.H{"port": noteTools.port, "token": token}
	payload, err := json.Marshal(run)
	if err != nil {
		revoke()
		accountFailure(c, err)
		return nil, false
	}
	resumeInput, err := json.Marshal([]any{input.Message, input.ReadOnly, input.AutoExecute, input.Draft, input.References, input.Images})
	if err != nil {
		revoke()
		accountFailure(c, err)
		return nil, false
	}
	return &assistantPreparedRun{
		started:     started,
		resumeInput: resumeInput,
		files:       files, through: through,
		owner:            owner,
		version:          version,
		autoExecute:      input.AutoExecute && !input.ReadOnly && !paperPreviewOnly(input.Message),
		conversation:     conversation,
		revision:         revision,
		apiKey:           resolved.apiKey,
		outputAPIKey:     outputAPIKey,
		providerName:     resolved.Name,
		message:          input.Message,
		activity:         activity,
		payload:          payload,
		grant:            grant,
		revoke:           revoke,
		references:       referenceSummary,
		images:           images,
		imageDestination: imageDestination,
	}, true
}

func validateAndSaveAssistantReply(ctx context.Context, db *sql.DB, prep *assistantPreparedRun, reply assistantReply) (gin.H, string, error) {
	if !prep.started.IsZero() {
		reply.ReasoningMs = time.Since(prep.started).Milliseconds()
	}
	if reply.InputLimit {
		return nil, "当前模型的上下文窗口不足，请将长正文转为附件、减少引用或选择更大窗口的模型。", nil
	}
	if paperPreviewOnly(prep.message) {
		prep.autoExecute = false
		if len(reply.UtilityPlan)+len(reply.Plan)+len(reply.MindMapPlan)+len(reply.SchedulePlan) > 0 {
			note, err := parseAssistantNoteWrite(reply.Plan)
			if err != nil || note == nil {
				reply.Plan, reply.UtilityPlan, reply.MindMapPlan, reply.SchedulePlan = nil, nil, nil, nil
				reply.Message = "本轮仅预览，未执行设备操作。请确认目标后再发送执行指令。"
			}
		}
	}
	planCount := 0
	if len(reply.PaperWrites) > 0 {
		if len(reply.PaperWrites) > 30 {
			return nil, "一次组卷预览最多包含 30 个项目", nil
		}
		creating := reply.PaperWrites[0].Operation == "create"
		for _, p := range reply.PaperWrites {
			if (p.Operation == "create") != creating || !creating && (reply.LearningCreation != nil || newPaperRequest.MatchString(prep.message)) {
				return nil, "新建试卷不能同时修改或删除已有试卷，请分开提交", nil
			}
		}
		planCount++
	}
	if reply.Rename != nil {
		if strings.TrimSpace(reply.Rename.Prefix) == "" || len(reply.Rename.NoteIDs)+len(reply.Rename.MindMapIDs) == 0 {
			return nil, "批量改名缺少有效前缀或目标", nil
		}
		planCount++
	}
	if len(reply.ScheduleChanges) != 0 {
		planCount++
	}
	if creation := reply.LearningCreation; creation != nil {
		count := len(creation.Notes) + len(creation.MindMaps) + len(creation.Courses)
		if len(reply.PaperWrites) > 0 {
			if count == 0 || len(creation.MindMaps) > 0 || len(creation.Notes) > 1 || !reply.KeepStudyAnswer ||
				len(creation.Notes) > 0 && !strings.Contains(prep.message, "笔记") ||
				len(creation.Courses) > 0 && !strings.Contains(prep.message, "课表") && !strings.Contains(prep.message, "日程") {
				return nil, "组卷附带的创建请求超出范围", nil
			}
			count += len(reply.PaperWrites)
			prep.autoExecute = false
		}
		if count == 0 || count > 30 {
			return nil, "一次批量创建需包含 1 至 30 个项目", nil
		}
		for _, course := range creation.Courses {
			if course.Operation != "add_course" {
				return nil, "批量创建只支持新增课表课程", nil
			}
		}
		if len(reply.PaperWrites) == 0 {
			planCount++
		}
	}
	for _, raw := range []json.RawMessage{reply.Plan, reply.SchedulePlan, reply.MindMapPlan, reply.UtilityPlan} {
		if len(raw) > 0 {
			planCount++
		}
	}
	if prep.grant != nil && prep.grant.readOnly && (planCount > 0 || reply.Note != nil || reply.EditNote != nil) {
		return nil, "重新生成不能执行写入操作", nil
	}
	if planCount > 1 || (planCount > 0 && (reply.Note != nil || reply.EditNote != nil || reply.OpenNoteID != 0)) {
		return nil, "笔记、课表、导图或专注抽签操作冲突", nil
	}
	if len(reply.SchedulePlan) > 0 {
		var file struct{ Action string }
		if json.Unmarshal(reply.SchedulePlan, &file) != nil || (file.Action != "import" && file.Action != "export") {
			return nil, "课表修改需要服务端预览，请重新生成。", nil
		}
	}
	noteWrite, err := parseAssistantNoteWrite(reply.Plan)
	if err != nil {
		return nil, "助手返回了无效的笔记操作", nil
	}
	if noteWrite != nil && (noteWrite.Action == "purge" || noteWrite.Action != "create" && len(noteWrite.IDs) == 0) {
		prep.autoExecute = false
	}
	if noteWrite != nil {
		if noteWrite.Action == "edit" && (noteWrite.Body != nil || noteWrite.Tags != nil) {
			if prep.grant == nil || len(noteWrite.IDs) == 0 {
				return nil, "请先按 ID 读取要修改的笔记", nil
			}
			noteWrite.readVersions = make(map[int64]time.Time)
			for _, id := range noteWrite.IDs {
				value, _ := prep.grant.coverage.Load(id)
				coverage, _ := value.(noteCoverage)
				updated, ok := prep.grant.reads.Load(id)
				if !ok || noteWrite.Body != nil && !coverage.complete || noteWrite.Tags != nil && !coverage.tags {
					return nil, "请完整读取笔记正文或标签后再修改", nil
				}
				noteWrite.readVersions[id] = updated.(time.Time)
			}
		}
		reply.NoteWrite, reply.Plan = noteWrite, nil
	}
	var note *diaryInput
	if reply.Note != nil {
		note = &diaryInput{Title: reply.Note.Title, Body: reply.Note.Body, Paper: "cream", Date: prep.activity.Date, EntryTime: reply.Note.EntryTime, Mood: reply.Note.Mood, Tags: reply.Note.Tags}
		if reply.Note.Date != "" {
			note.Date = reply.Note.Date
		}
		setAssistantPaper(reply.Note.Paper, &note.Paper, &note.PaperColor)
		if err := note.normalize(); err != nil || note.Title == "" || strings.TrimSpace(note.Body) == "" || reply.OpenNoteID != 0 || reply.EditNote != nil {
			return nil, "助手生成的笔记有误，请重试", nil
		}
	}
	if reply.OpenNoteID != 0 {
		if _, read := prep.grant.reads.Load(reply.OpenNoteID); !read {
			return nil, "助手返回了无效的笔记引用", nil
		}
	}
	if edit := reply.EditNote; edit != nil {
		updated, read := prep.grant.reads.Load(edit.ID)
		if reply.OpenNoteID != 0 || !read || !edit.hasChanges() {
			return nil, "助手返回了无效的笔记修改，请重试", nil
		}
		value, _ := prep.grant.coverage.Load(edit.ID)
		coverage, _ := value.(noteCoverage)
		if edit.Body != nil && !coverage.complete || edit.Tags != nil && !coverage.tags {
			return nil, "请完整读取笔记正文或标签后再修改", nil
		}
		edit.readAt = updated.(time.Time)
	}
	reply.Note = note
	data, err := saveAssistantTurn(ctx, db, prep, reply)
	if err == nil && len(reply.Plan) > 0 {
		data["notePlan"] = reply.Plan
	}
	if err == nil && len(reply.SchedulePlan) > 0 {
		data["schedulePlan"] = reply.SchedulePlan
	}
	if err == nil && reply.ScheduleMutated {
		data["scheduleMutated"] = true
	}
	if err == nil && len(reply.MindMapPlan) > 0 {
		data["mindMapPlan"] = reply.MindMapPlan
	}
	if err == nil && prep.grant != nil {
		prep.grant.operations.Range(func(_, path any) bool {
			switch path {
			case "/focus":
				data["focusMutated"] = true
			case "/fortune":
				data["fortuneMutated"] = true
			case "/mindmaps":
				data["mindMapMutated"] = true
			}
			return true
		})
	}
	if err == nil && reply.MindMapMutated {
		data["mindMapMutated"] = true
	}
	if err == nil && len(reply.UtilityPlan) > 0 {
		data["utilityPlan"] = reply.UtilityPlan
	}
	if err == nil && reply.FortuneMutated {
		data["fortuneMutated"] = true
	}
	if err == nil && reply.FocusMutated {
		data["focusMutated"] = true
	}
	return data, "", err
}

func (prep *assistantPreparedRun) finish(db *sql.DB) {
	if prep.revoke == nil {
		return
	}
	prep.revoke()
	prep.revoke = nil
	if prep.grant != nil {
		prep.grant.gate.Lock()
		prep.grant.closed = true
		prep.grant.gate.Unlock()
	}
	if prep.saved || prep.grant == nil || prep.grant.receiptSummary() == "" {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	conversation, revision, err := readAssistantConversation(ctx, db, prep.owner, prep.conversation.ID)
	if err != nil {
		return
	}
	prep.revision, prep.conversation = revision, conversation

	prep.files.Auto = false
	_, err = saveAssistantTurn(ctx, db, prep, assistantReply{Message: "本轮回答未完成，请核对已执行的操作。", SummarySkipped: true})
	if err != nil {
		fmt.Println("assistant receipt persistence failed")
	}
}

func assistantRoutes(router *gin.Engine, db *sql.DB, secret []byte, keyConfig string, enabled bool) error {
	assistantConversationRoutes(router, db, secret)
	assistantFileRoutes(router, db, secret)
	assistantAttachmentRoutes(router, db, secret)
	aiModelRoutes(router, db, secret, keyConfig, enabled)
	key, _ := base64.StdEncoding.DecodeString(keyConfig)
	analysisRoutes(router, db, secret, key, enabled)
	router.POST("/api/practice/attempts/:id/written/:question/grade", practiceWrittenGradeEndpoint(db, secret, key, enabled))
	router.POST("/api/submissions/:submissionID/ai-grade", studySubmissionAIGradeEndpoint(db, secret, key, enabled))
	var noteTools *assistantNoteTools
	if enabled && len(key) == 32 {
		var err error
		noteTools, err = startAssistantNoteTools(db)
		if err != nil {
			return err
		}
		go scheduleAnalyses(db, key)
	}
	client := &http.Client{Timeout: 1810 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	}}
	streamClient := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	}}
	type turnKey struct {
		owner, conversation int64
		id                  string
	}
	type activeTurn struct {
		cancel context.CancelFunc
		done   chan struct{}
	}
	var resumes assistantResumeStore
	var turns sync.Map
	beginTurn := func(c *gin.Context) (context.Context, func()) {
		ctx, cancel := context.WithTimeout(context.WithoutCancel(c.Request.Context()), 1820*time.Second)
		if turn := c.GetHeader("X-Assistant-Turn"); turn != "" {
			owner, version, ok := authenticate(c, secret)
			if !ok || checkAccountSession(ctx, db, owner, version) != nil {
				unauthorized(c)
				cancel()
				return nil, nil
			}
			k := turnKey{owner, assistantConversationID(c), turn}
			if len(turn) > 128 {
				badAccountInput(c, "轮次标识过长")
				cancel()
				return nil, nil
			}
			res, err := db.ExecContext(ctx, `INSERT INTO assistant_turn(conversation_id,turn_id,state)
                SELECT id,?,'running' FROM assistant_conversation WHERE id=? AND owner_id=?`, turn, k.conversation, owner)
			if err != nil {
				var duplicate *mysql.MySQLError
				if errors.As(err, &duplicate) && duplicate.Number == 1062 {
					badAccountInput(c, "该轮已提交或已停止，请刷新会话")
				} else {
					accountFailure(c, err)
				}
				cancel()
				return nil, nil
			}
			if n, err := res.RowsAffected(); err != nil || n != 1 {
				badAccountInput(c, "该轮已提交或已停止，请刷新会话")
				cancel()
				return nil, nil
			}
			active := &activeTurn{cancel, make(chan struct{})}
			turns.Store(k, active)
			return ctx, func() {
				cancel()
				close(active.done)
				turns.Delete(k)
			}
		}
		return ctx, cancel
	}
	router.POST("/api/assistant/conversations/:id/messages", func(c *gin.Context) {
		ctx, release := beginTurn(c)
		if release == nil {
			return
		}
		defer release()
		prep, ok := prepareAssistantRun(c, ctx, db, secret, key, enabled, noteTools)
		if !ok {
			return
		}
		defer prep.finish(db)
		prep.turnID = c.GetHeader("X-Assistant-Turn")
		if prep.localRename != nil || len(prep.localScheduleChanges) != 0 {
			data, err := saveAssistantTurn(ctx, db, prep, assistantReply{Rename: prep.localRename, ScheduleChanges: prep.localScheduleChanges})
			if err != nil {
				assistantConversationFailure(c, err)
				return
			}
			c.JSON(http.StatusOK, response{Data: data})
			return
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, "http://127.0.0.1:8000/v7/run", bytes.NewReader(prep.payload))
		if err != nil {
			accountFailure(c, err)
			return
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+string(prep.apiKey))
		if len(prep.outputAPIKey) > 0 {
			req.Header.Set("X-Output-Model-Key", string(prep.outputAPIKey))
		}
		res, err := client.Do(req)
		if err != nil {
			c.JSON(http.StatusBadGateway, response{Code: 50201, Message: assistantTransportMessage(err)})
			return
		}
		defer res.Body.Close()
		if res.StatusCode == http.StatusNotFound {
			c.JSON(http.StatusBadGateway, response{Code: 50202, Message: "Agent 版本过旧，请重启本地 Agent 服务"})
			return
		}
		if res.StatusCode != http.StatusOK {
			message := assistantErrorMessage(res, prep.providerName)
			c.JSON(http.StatusBadGateway, response{Code: 50202, Message: message})
			return
		}
		var reply assistantReply
		if err := json.NewDecoder(io.LimitReader(res.Body, 2<<20)).Decode(&reply); err != nil || strings.TrimSpace(reply.Message) == "" {
			c.JSON(http.StatusBadGateway, response{Code: 50202, Message: "助手返回了无效结果"})
			return
		}
		data, validationErr, err := validateAndSaveAssistantReply(ctx, db, prep, reply)
		if validationErr != "" {
			c.JSON(http.StatusBadGateway, response{Code: 50202, Message: validationErr})
			return
		}
		if err != nil {
			assistantConversationFailure(c, err)
			return
		}
		c.JSON(http.StatusOK, response{Data: data})
	})
	router.POST("/api/assistant/conversations/:id/stop/:turn", accountEndpoint(db, secret, func(c *gin.Context, ctx context.Context, owner, _ int64) error {
		k := turnKey{owner, assistantConversationID(c), c.Param("turn")}
		if len(k.id) > 128 {
			return errAssistantConversationMissing
		}
		res, err := db.ExecContext(ctx, `INSERT INTO assistant_turn(conversation_id,turn_id,state)
            SELECT id,?,'stopped' FROM assistant_conversation WHERE id=? AND owner_id=?
            ON DUPLICATE KEY UPDATE state=IF(assistant_turn.state='running','stopped',assistant_turn.state)`, k.id, k.conversation, owner)
		if err != nil {
			return err
		}
		changed, err := res.RowsAffected()
		if err != nil {
			return err
		}
		value, _ := turns.Load(k)
		turn, _ := value.(*activeTurn)
		if turn != nil && changed > 0 {
			turn.cancel()
			select {
			case <-turn.done:
			case <-ctx.Done():
				return ctx.Err()
			}
		}
		c.JSON(200, response{Data: gin.H{"stopping": changed > 0}})
		return nil
	}))
	router.POST("/api/assistant/conversations/:id/messages/stream", func(c *gin.Context) {
		ctx, release := beginTurn(c)
		if release == nil {
			return
		}
		defer release()
		prep, ok := prepareAssistantRun(c, ctx, db, secret, key, enabled, noteTools)
		if !ok {
			return
		}
		defer prep.finish(db)
		prep.turnID = c.GetHeader("X-Assistant-Turn")
		if prep.localRename != nil || len(prep.localScheduleChanges) != 0 {
			data, err := saveAssistantTurn(ctx, db, prep, assistantReply{Rename: prep.localRename, ScheduleChanges: prep.localScheduleChanges})
			if err != nil {
				assistantConversationFailure(c, err)
				return
			}
			encoded, err := json.Marshal(data)
			if err != nil {
				accountFailure(c, err)
				return
			}
			c.Header("Content-Type", "text/event-stream; charset=utf-8")
			c.Header("Cache-Control", "no-cache, no-transform")
			c.Status(http.StatusOK)
			_, _ = fmt.Fprintf(c.Writer, "event: done\ndata: %s\n\n", encoded)
			return
		}
		keyID := assistantResumeKey{prep.owner, prep.version, prep.conversation.ID, prep.turnID}
		entry := &assistantResume{revision: prep.revision, fingerprint: sha256.Sum256(prep.resumeInput), stages: make(map[string]json.RawMessage)}
		if previous := c.GetHeader("X-Assistant-Resume"); previous != "" {
			source := keyID
			source.turn = previous
			entry = resumes.take(source, prep.revision, prep.resumeInput)
			if entry == nil || prep.turnID == "" {
				badAccountInput(c, "恢复记录已失效、已使用或任务发生变化，请先核对会话和操作回执")
				return
			}
			var payload map[string]json.RawMessage
			if err := json.Unmarshal(prep.payload, &payload); err != nil {
				accountFailure(c, err)
				return
			}
			payload["completed"], _ = json.Marshal(entry.stages)
			prep.payload, _ = json.Marshal(payload)
		}
		defer func() {
			if prep.turnID == "" || prep.saved || prep.grant == nil {
				return
			}
			prep.finish(db)
			if prep.saved || prep.grant.receiptSummary() != "" {
				return
			}
			cleanup, cancel := context.WithTimeout(context.Background(), 3*time.Second)
			defer cancel()
			if _, err := db.ExecContext(cleanup, "UPDATE assistant_turn SET state='stopped' WHERE conversation_id=? AND turn_id=? AND state='running' AND receipts IS NULL", keyID.conversation, keyID.turn); err != nil {
				return
			}
			var safe bool
			if db.QueryRowContext(cleanup, "SELECT state='stopped' AND receipts IS NULL FROM assistant_turn WHERE conversation_id=? AND turn_id=?", keyID.conversation, keyID.turn).Scan(&safe) == nil && safe && !entry.incomplete {
				resumes.put(keyID, entry)
			}
		}()
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, "http://127.0.0.1:8000/v7/stream", bytes.NewReader(prep.payload))
		if err != nil {
			accountFailure(c, err)
			return
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+string(prep.apiKey))
		if len(prep.outputAPIKey) > 0 {
			req.Header.Set("X-Output-Model-Key", string(prep.outputAPIKey))
		}
		res, err := streamClient.Do(req)
		if err != nil {
			if c.Request.Context().Err() == nil {
				c.JSON(http.StatusBadGateway, response{Code: 50201, Message: assistantTransportMessage(err)})
			}
			return
		}
		defer res.Body.Close()
		if res.StatusCode == http.StatusNotFound {
			c.JSON(http.StatusBadGateway, response{Code: 50202, Message: "Agent 版本过旧，请重启本地 Agent 服务"})
			return
		}
		if res.StatusCode != http.StatusOK {
			message := assistantErrorMessage(res, prep.providerName)
			c.JSON(http.StatusBadGateway, response{Code: 50202, Message: message})
			return
		}

		c.Header("Content-Type", "text/event-stream; charset=utf-8")
		c.Header("Cache-Control", "no-cache, no-transform")
		c.Header("Connection", "keep-alive")
		c.Header("X-Accel-Buffering", "no")
		c.Status(http.StatusOK)
		flusher, _ := c.Writer.(http.Flusher)

		writeSSE := func(event string, data []byte) {
			if c.Request.Context().Err() != nil {
				return
			}
			_, _ = fmt.Fprintf(c.Writer, "event: %s\ndata: %s\n\n", event, data)
			if flusher != nil {
				flusher.Flush()
			}
		}
		writeError := func(msg string) {
			if prep.grant != nil && prep.grant.receiptSummary() != "" {
				prep.finish(db)
			}
			encoded, _ := json.Marshal(gin.H{"message": msg})
			writeSSE("error", encoded)
		}

		scanner := bufio.NewScanner(res.Body)
		scanner.Buffer(make([]byte, 64*1024), 4*1024*1024)
		var eventLines []string
		for scanner.Scan() {
			line := scanner.Text()
			if line != "" {
				eventLines = append(eventLines, line)
				continue
			}
			if len(eventLines) == 0 {
				continue
			}
			eventName, eventData := parseSSEBlock(eventLines)
			eventLines = eventLines[:0]
			if eventName == "" || len(eventData) == 0 {
				continue
			}
			switch eventName {
			case "checkpoint":
				entry.checkpoint(eventData)
			case "process":
				var step assistantProcessStep
				if json.Unmarshal(eventData, &step) != nil {
					continue
				}
				if step.visible() {
					safe, _ := json.Marshal(step)
					writeSSE(eventName, safe)
				} else if step.Status == "running" && step.Tool == "write" {
					writeSSE("status", []byte(`{"text":"正在检查试卷内容"}`))
				}
			case "status", "delta":
				writeSSE(eventName, eventData)
			case "error":
				var payload struct {
					Status int                 `json:"status"`
					Detail assistantModelError `json:"detail"`
				}
				_ = json.Unmarshal(eventData, &payload)
				writeError(payload.Detail.message(payload.Status, prep.providerName))
				return
			case "done":
				var reply assistantReply
				if err := json.Unmarshal(eventData, &reply); err != nil || strings.TrimSpace(reply.Message) == "" {
					writeError("助手返回了无效结果")
					return
				}
				data, validationErr, err := validateAndSaveAssistantReply(ctx, db, prep, reply)
				if validationErr != "" {
					writeError(validationErr)
					return
				}
				if err != nil {
					writeError("保存对话失败，请稍后重试")
					return
				}
				if reply.Partial && !entry.incomplete && prep.turnID != "" && prep.grant != nil && prep.grant.receiptSummary() == "" {
					messages := data["messages"].([]assistantMessage)
					entry.delivered(messages[len(messages)-1].ScheduleChanges)
					data["resumable"] = true
					if raw := entry.stages["0"]; raw != nil {
						var draft map[string]json.RawMessage
						if json.Unmarshal(raw, &draft) == nil {
							if draft["prefix"] != nil {
								data["resumeKind"] = "continue"
							} else if draft["review"] != nil || draft["answer"] != nil {
								data["resumeKind"] = "review"
							}
						}
					}
					resumes.put(keyID, entry)
				}
				encoded, err := json.Marshal(data)
				if err != nil {
					writeError("保存对话失败，请稍后重试")
					return
				}
				writeSSE("done", encoded)
				return
			}
		}
		if ctx.Err() == context.DeadlineExceeded {
			writeError("助手执行超时，请先核对会话再重试")
		} else if c.Request.Context().Err() == nil {
			writeError("助手响应中断，未收到最终结果，请先核对会话再重试")
		}
	})
	return nil
}

func assistantTransportMessage(err error) string {
	if errors.Is(err, context.DeadlineExceeded) {
		return "等待助手服务响应超时，请先核对会话再重试"
	}
	if errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) {
		return "助手服务连接中断，请先核对会话再重试"
	}
	return "助手服务连接失败，请检查 Agent 是否已启动"
}

func parseSSEBlock(lines []string) (string, []byte) {
	var eventName string
	var dataParts []string
	for _, line := range lines {
		if strings.HasPrefix(line, "event:") {
			eventName = strings.TrimSpace(strings.TrimPrefix(line, "event:"))
		} else if strings.HasPrefix(line, "data:") {
			dataParts = append(dataParts, strings.TrimSpace(strings.TrimPrefix(line, "data:")))
		}
	}
	if eventName == "" || len(dataParts) == 0 {
		return "", nil
	}
	return eventName, []byte(strings.Join(dataParts, "\n"))
}

func mapAssistantErrorStatus(statusCode, upstreamStatus int, providerName string) string {
	label := strings.TrimSpace(providerName)
	if label == "" {
		label = "DeepSeek"
	}
	switch upstreamStatus {
	case http.StatusUnauthorized:
		return fmt.Sprintf("%s 鉴权失败（HTTP 401），请核对并重新保存 API Key", label)
	case http.StatusForbidden:
		return fmt.Sprintf("%s 请求被拒绝（HTTP 403），请检查账户权限或网络代理", label)
	case http.StatusPaymentRequired:
		return fmt.Sprintf("%s API 余额不足（HTTP 402），请检查账户余额", label)
	case http.StatusTooManyRequests:
		return fmt.Sprintf("%s 请求达到限额（HTTP 429），请稍后重试", label)
	default:
		if upstreamStatus >= 300 && upstreamStatus <= 599 {
			return fmt.Sprintf("%s 请求失败（HTTP %d）", label, upstreamStatus)
		}
	}
	if statusCode == http.StatusUnprocessableEntity {
		return "模型没有返回有效的工具调用结果，请重试"
	}
	return "模型连接失败或响应无效，请稍后重试"
}

type assistantModelError struct {
	UpstreamStatus int    `json:"upstreamStatus"`
	Failure        string `json:"failure"`
}

// Legacy Agent validation errors have string details. Only expose their HTTP category.
func (e *assistantModelError) UnmarshalJSON(raw []byte) error {
	if len(raw) > 0 && raw[0] == '"' {
		*e = assistantModelError{}
		return nil
	}
	type detail assistantModelError
	return json.Unmarshal(raw, (*detail)(e))
}

func (e assistantModelError) message(status int, provider string) string {
	if status == http.StatusGatewayTimeout && e.UpstreamStatus == 0 {
		return "助手执行超过时间限制，请缩小任务范围后重试"
	}
	switch e.Failure {
	case "connect_timeout":
		return "连接模型服务超时"
	case "write_timeout":
		return "向模型服务发送请求超时"
	case "headers_timeout":
		return "等待模型响应头超时"
	case "read_timeout":
		return "读取模型响应超时"
	case "timeout":
		return "模型请求超时"
	case "connection":
		return "无法连接模型服务，请检查网络和模型地址"
	case "disconnected":
		return "收到响应头前模型连接已断开"
	case "interrupted":
		return "模型响应中断，未收到完整结果"
	case "invalid_probe":
		return "已连接模型服务，但基础对话未按要求回复 OK，未验证工具调用"
	case "invalid_response":
		return "模型返回的数据格式无效"
	}
	return mapAssistantErrorStatus(status, e.UpstreamStatus, provider)
}

func assistantErrorMessage(res *http.Response, providerName string) string {
	var payload struct {
		Detail assistantModelError `json:"detail"`
	}
	_ = json.NewDecoder(io.LimitReader(res.Body, 4096)).Decode(&payload)
	return payload.Detail.message(res.StatusCode, providerName)
}

func readAssistantActivity(ctx context.Context, db *sql.DB, owner int64, now time.Time) (assistantActivity, error) {
	local := now.In(statsLocation)
	today := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, statsLocation)
	start, end := today.UTC(), today.AddDate(0, 0, 1).UTC()
	activity := assistantActivity{Date: today.Format(time.DateOnly)}
	err := db.QueryRowContext(ctx, "SELECT COUNT(*),COALESCE(SUM(is_correct),0) FROM answer_record WHERE user_id=? AND created_at>=? AND created_at<?",
		owner, start, end).Scan(&activity.Answers, &activity.Correct)
	if err != nil {
		return activity, err
	}
	err = db.QueryRowContext(ctx, "SELECT COUNT(CASE WHEN status='completed' THEN 1 END),COALESCE(SUM(actual_seconds),0) FROM focus_session WHERE owner_id=? AND finished_at>=? AND finished_at<?",
		owner, start, end).Scan(&activity.FocusCount, &activity.FocusSeconds)
	return activity, err
}
