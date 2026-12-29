package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"math/rand/v2"
	"regexp"
	"slices"
	"strings"
)

type assistantPaperRequest struct {
	practicePaperUpdate
	Operation   string `json:"operation"`
	Key         string `json:"key,omitempty"`
	RandomCount int    `json:"randomCount,omitempty"`
	Coach       bool   `json:"coach,omitempty"`
}

type assistantPaperState struct {
	Paper       practicePaper `json:"paper"`
	QuestionIDs []string      `json:"questionIds"`
	Attempts    int           `json:"attempts"`
}

type assistantPaperWriteTarget struct {
	Operation string               `json:"operation"`
	Before    *assistantPaperState `json:"before,omitempty"`
	After     *assistantPaperState `json:"after,omitempty"`
	Coach     bool                 `json:"coach,omitempty"`
}

func readAssistantPaperState(ctx context.Context, tx *sql.Tx, owner int64, key string) (assistantPaperState, error) {
	if _, ok := personalPracticePaperID(key); !ok {
		return assistantPaperState{}, sql.ErrNoRows
	}
	paper, ids, err := loadPracticePaper(ctx, tx, owner, key)
	if err != nil {
		return assistantPaperState{}, err
	}
	state := assistantPaperState{Paper: paper, QuestionIDs: ids}
	err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM practice_attempt WHERE user_id=? AND paper_key=?", owner, key).Scan(&state.Attempts)
	return state, err
}

var newPaperRequest = regexp.MustCompile("生成|新建|创建|组卷|出一套|定制|制作试卷")
var holdAssistantWrite = regexp.MustCompile(`预览|只看方案|(?:先别|别|不|不用|不要|无需|禁止|暂缓|暂不|不必|不允许|不想)(?:再|直接|立即|自动|帮我|马上)*(?:保存|存|执行|操作|提交|写入|修改|改|删除|启动|开始|清空)|(?:等|待|需|先|经).{0,8}(?:确认|同意)|确认.{0,4}再`)

func paperPreviewOnly(message string) bool {
	message = strings.NewReplacer("不用预览", "", "无需预览", "", "不要预览", "", "不需要预览", "", "跳过预览", "", " ", "").Replace(message)
	return holdAssistantWrite.MatchString(message)
}

func paperPreviewMessage(plan *assistantScheduleChanges) string {
	total := 0
	for _, item := range plan.Items {
		target := item.PaperTarget
		if item.Status == "failed" || target == nil || target.Operation != "create" || target.After == nil {
			return "请核对试卷改动和各项状态，确认后才会执行。"
		}
		total += len(target.After.QuestionIDs)
	}
	if len(plan.Items) == 1 && plan.Items[0].PaperTarget.Coach {
		return fmt.Sprintf("按近 30 个自然日的作答，选取最近一次仍答错的题目最多的知识点，已准备 %d 道原题（最多 6 道）。确认后即可保存。", total)
	}
	return fmt.Sprintf("已为你准备了 %d 套练习，共 %d 题。确认后即可保存。", len(plan.Items), total)
}

func previewAssistantPaperWrites(ctx context.Context, tx *sql.Tx, owner int64, requests []assistantPaperRequest) (*assistantScheduleChanges, error) {
	plan := &assistantScheduleChanges{Kind: scheduleChangesKind, Status: "pending", WriteKind: "papers"}
	var catalog paperCatalog
	seen := make(map[string]bool)
	for _, request := range requests {
		item := assistantScheduleItem{Index: len(plan.Items), Label: "试卷 · " + request.Key}
		if request.Key != "" && seen[request.Key] {
			item.Status, item.Reason = "failed", "同一试卷在一张预览中只能操作一次"
		} else {
			seen[request.Key] = true
			if err := prepareAssistantPaperWrite(ctx, tx, owner, request, &item, &catalog); err != nil {
				var validation studyError
				switch {
				case errors.Is(err, sql.ErrNoRows):
					item.Status, item.Reason = "failed", "试卷不存在或不属于当前账号"
				case errors.As(err, &validation):
					item.Status, item.Reason = "failed", validation.message
				default:
					return nil, err
				}
			}
		}
		plan.Items = append(plan.Items, item)
	}
	return plan, nil
}

func prepareAssistantPaperWrite(ctx context.Context, tx *sql.Tx, owner int64, request assistantPaperRequest, item *assistantScheduleItem, catalog *paperCatalog) error {
	switch request.Operation {
	case "create", "edit", "delete":
	default:
		return invalidStudy("该试卷操作不可用")
	}
	if request.Coach && (request.Operation != "create" || request.RandomCount != 0) {
		return invalidStudy("复练只能使用指定原题新建试卷")
	}
	target := &assistantPaperWriteTarget{Operation: request.Operation, Coach: request.Coach}
	if request.Operation != "create" && request.RandomCount != 0 {
		return invalidStudy("抽题数量只用于新建试卷")
	}
	if request.Operation != "create" {
		before, err := readAssistantPaperState(ctx, tx, owner, request.Key)
		if err != nil {
			return err
		}
		target.Before = &before
		item.Before = fmt.Sprintf("%s，%d 题，%d 轮作答", before.Paper.Title, before.Paper.Count, before.Attempts)
	}
	switch request.Operation {
	case "create":
		if request.Title == nil || request.Key != "" || request.Count != nil {
			return invalidStudy("请提供新试卷名称和选题")
		}
		ids := slices.Clone(request.QuestionIDs)
		if err := catalog.validateNew(ctx, tx, strings.TrimSpace(*request.Title), ids, request.RandomCount); err != nil {
			return err
		}
		minutes, settings, err := practicePaperOptions(request.TimeLimitMinutes, request.Settings)
		if err != nil {
			return err
		}
		if err := validatePaperSections(settings, ids, request.RandomCount); err != nil {
			return err
		}
		if request.RandomCount > 0 {
			rand.Shuffle(len(ids), func(i, j int) { ids[i], ids[j] = ids[j], ids[i] })
			ids = ids[:request.RandomCount]
		}
		target.After = &assistantPaperState{Paper: practicePaper{
			Title: strings.TrimSpace(*request.Title), Count: len(ids), TimeLimitMinutes: minutes, Settings: settings,
		}, QuestionIDs: ids}
		item.Label = "新建试卷 · " + target.After.Paper.Title
	case "edit":
		paper, ids, err := catalog.resolveUpdate(ctx, tx, owner, request.Key, request.practicePaperUpdate)
		if err != nil {
			return err
		}
		target.After = &assistantPaperState{Paper: paper, QuestionIDs: ids}
		item.Label = "编辑试卷 · " + target.Before.Paper.Title
	case "delete":
		item.Label = "删除试卷 · " + target.Before.Paper.Title
		item.After = "从我的试卷移除，已存在的作答记录保留"
	}
	if target.After != nil {
		paper := target.After.Paper
		limit := "不限时"
		if paper.TimeLimitMinutes != nil {
			limit = fmt.Sprintf("限时 %d 分钟", *paper.TimeLimitMinutes)
		}
		item.After = fmt.Sprintf("%s，%d 题，%s", paper.Title, paper.Count, limit)
		if paper.Settings != nil {
			grading := "即时判分"
			if paper.Settings.GradingMode == "after_submit" {
				grading = "交卷后判分"
			}
			item.After += "，" + grading
		}
		item.Detail = "题目：" + strings.Join(target.After.QuestionIDs, "、")
		if paper.Settings != nil {
			item.Detail += "\n" + describeAssistantPaperSettings(paper.Settings, target.After.QuestionIDs)
		}
	}
	item.PaperTarget = target
	return nil
}

func describeAssistantPaperSettings(settings *practicePaperSettings, ids []string) string {
	parts := []string{}
	if settings.Description != "" {
		parts = append(parts, "说明："+settings.Description)
	}
	if len(settings.Tags) != 0 {
		parts = append(parts, "标签："+strings.Join(settings.Tags, "、"))
	}
	if settings.PassPercent > 0 {
		parts = append(parts, fmt.Sprintf("及格线：%d%%", settings.PassPercent))
	}
	if settings.DefaultPoints > 0 {
		parts = append(parts, fmt.Sprintf("默认每题 %d 分", settings.DefaultPoints))
	}
	for _, id := range ids {
		if points, has := settings.Points[id]; has {
			parts = append(parts, fmt.Sprintf("%s：%d 分", id, points))
		}
	}
	for _, section := range settings.Sections {
		parts = append(parts, section.Title+"："+strings.Join(section.QuestionIDs, "、"))
	}
	if settings.ShuffleQuestions {
		parts = append(parts, "打乱题目顺序")
	}
	if settings.ShuffleOptions {
		parts = append(parts, "打乱选项顺序")
	}
	if settings.ShowQuestionTags != nil && !*settings.ShowQuestionTags {
		parts = append(parts, "隐藏题目标签")
	}
	return strings.Join(parts, "\n")
}

func sameAssistantPaperState(a, b assistantPaperState) bool {
	left, _ := json.Marshal(a.Paper.Settings)
	right, _ := json.Marshal(b.Paper.Settings)
	return a.Paper.Title == b.Paper.Title && a.Attempts == b.Attempts && slices.Equal(a.QuestionIDs, b.QuestionIDs) &&
		scheduleValueEqual(left, right) && samePaperTimeLimit(a.Paper.TimeLimitMinutes, b.Paper.TimeLimitMinutes)
}

func samePaperTimeLimit(a, b *int) bool {
	return a == nil && b == nil || a != nil && b != nil && *a == *b
}

func applyAssistantPaperWrite(ctx context.Context, tx *sql.Tx, owner int64, item *assistantScheduleItem, catalog *paperCatalog) error {
	target := item.PaperTarget
	switch target.Operation {
	case "create", "edit", "delete":
	default:
		// Old conversations can still contain previews of retired operations.
		item.Status, item.Reason = "failed", "该试卷操作不可用"
		return nil
	}
	if previous := target.Before; previous != nil {
		id, ok := personalPracticePaperID(previous.Paper.Key)
		if !ok {
			return sql.ErrNoRows
		}
		var locked int64
		err := tx.QueryRowContext(ctx, "SELECT id FROM practice_paper WHERE id=? AND user_id=? FOR UPDATE", id, owner).Scan(&locked)
		if errors.Is(err, sql.ErrNoRows) {
			item.Status, item.Reason = "failed", "试卷已不可访问"
			return nil
		}
		if err != nil {
			return err
		}
		current, err := readAssistantPaperState(ctx, tx, owner, previous.Paper.Key)
		if err != nil {
			return err
		}
		if !sameAssistantPaperState(current, *previous) {
			item.Status, item.Reason = "failed", "试卷或练习记录在预览后已改变，请重新发起"
			return nil
		}
	}
	if target.Operation == "delete" {
		if err := removePersonalPracticePaper(ctx, tx, owner, target.Before.Paper.Key); err != nil {
			return err
		}
		if _, err := readAssistantPaperState(ctx, tx, owner, target.Before.Paper.Key); !errors.Is(err, sql.ErrNoRows) {
			return errors.New("删除试卷回读不一致")
		}
		item.Status = "succeeded"
		return nil
	}
	if err := validatePaperSections(target.After.Paper.Settings, target.After.QuestionIDs, 0); err != nil {
		item.Status, item.Reason = "failed", err.Error()
		return nil
	}
	var key string
	if target.Operation == "edit" {
		if err := storePracticePaperUpdate(ctx, tx, owner, target.After.Paper, target.After.QuestionIDs); err != nil {
			return err
		}
		key = target.After.Paper.Key
	} else {
		p := target.After.Paper
		if err := catalog.validate(ctx, tx, target.After.QuestionIDs); err != nil {
			var validation studyError
			if errors.As(err, &validation) {
				item.Status, item.Reason = "failed", validation.message
				return nil
			}
			return err
		}
		var coach *coachTarget
		if target.Coach {
			snapshot, err := readCoachSnapshot(ctx, tx, owner)
			if err != nil {
				return err
			}
			coach = snapshot.Target
			if coach == nil || !slices.Equal(coach.Questions, target.After.QuestionIDs) {
				item.Status, item.Reason = "failed", "复练记录已更新，请重新生成。"
				return nil
			}
		}
		saved, err := insertPracticePaperWithOptions(ctx, tx, owner, p.Title, target.After.QuestionIDs, p.TimeLimitMinutes, p.Settings)
		if err != nil {
			return err
		}
		key = saved.Key
		if coach != nil {
			if err := saveCoachBaseline(ctx, tx, key, coach); err != nil {
				return err
			}
		}
	}
	saved, err := readAssistantPaperState(ctx, tx, owner, key)
	if err != nil {
		return err
	}
	if !sameAssistantPaperState(saved, *target.After) {
		return errors.New("组卷回读不一致")
	}
	item.Status, item.URL = "succeeded", "/practice/papers/"+key
	return nil
}
