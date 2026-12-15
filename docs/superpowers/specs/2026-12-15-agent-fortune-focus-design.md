# 子项目 A：Agent 接入抽签与专注设计说明

**日期**：2026-12-15  
**范围**：Go Gateway (`/fortune`, `/focus`) + Python Agent (`query_fortune`, `draw_fortune`, `query_focus`, `mutate_focus`, `plan_utility`) + 前端 (`FocusTimerProvider` 编程控制、`UtilityPlanDialog` 确认弹窗、`AssistantPage` 联动)

---

## 1. 设计目标

让 AI 助手能够读取和写入用户的抽签记录与专注历史，并支持直接操控前端实时番茄钟（开始、暂停、恢复），同时对破坏性操作（删除抽签记录、删除专注记录、提前结束计时器）保留弹窗确认。

---

## 2. 后端 Gateway（Go）

在 `server/cmd/api/assistant_utility.go` 新增两个内部路由并注册到 `startAssistantNoteTools`：

### 2.1 `POST /fortune`
- `action: "list"`：校验 `owner/version`，按 `level`（校验 `fortuneLevels`）、`keyword`（匹配 `subject`/`wish`/`lot_title`）过滤并分页查询 `fortune_draw`，返回 `items`、`total`、`page`、`pageSize`。
- `action: "draw"`：调用 `validateFortuneInput` 和 `pickFortuneLot`，插入 `fortune_draw` 表并返回新抽签记录。

### 2.2 `POST /focus`
- `action: "list"`：校验 `owner/version`，支持 `range`（`all`/`today`/`7d`/`30d`）、`tzOffset`、`keyword`（匹配 `label`）分页查询 `focus_session`，并复用 `computeFocusStats` 返回 7 日专注时长与连续专注天数等统计信息。
- `action: "create"`：调用 `validateFocusInput` 校验并写入 `focus_session` 表，返回新记录。

### 2.3 错误映射与协议转发
- `assistant_notes.go`：将 `fortuneInputError` 和 `focusInputError` 映射为 `400 Bad Request`。
- `assistant.go`：`assistantReply` 增加 `UtilityPlan`、`FortuneMutated`、`FocusMutated`，在 `validateAndSaveAssistantReply` 中做互斥校验（与 `Plan`/`SchedulePlan`/`MindMapPlan` 互斥）并在持久化/SSE `done` 事件中透传。

---

## 3. Python Agent 工具

在 `agent/main.py` 新增 5 个工具：
1. `query_fortune`：只读查询抽签历史。
2. `draw_fortune`：直接写入一笔新抽签，设置 `RunState.fortune_mutated = True`。
3. `query_focus`：只读查询专注历史与统计数据。
4. `mutate_focus`：直接补记一条专注记录，设置 `RunState.focus_mutated = True`。
5. `plan_utility`：输出 `utilityPlan` 结构化动作：
   - `start_timer`（`mode`, `minutes`, `label`）、`pause_timer`、`resume_timer`：前端直接执行。
   - `end_timer`、`delete_fortune`、`delete_focus`：前端弹出 `UtilityPlanDialog` 确认后执行。

---

## 4. 前端集成

- `FocusTimerProvider.tsx`：新增并暴露 `startSession`、`pauseTimer`、`resumeTimer`，供助手直接驱动实时计时器并处理模式切换、预设/自定义时长与状态提示。
- `UtilityPlanDialog.tsx`：处理 `delete_fortune`、`delete_focus`、`end_timer`，在删除前拉取对应记录用于展示确认信息，确认后调用 `fortuneApi.remove` / `focusApi.remove` / `endTimer()` 并刷新相关缓存。
- `AssistantPage.tsx` & `assistantApi.ts`：`Transcript` 增加 `utilityPlan`/`fortuneMutated`/`focusMutated`；收到 `done` 事件时失效 `['fortune', owner]` 或 `['focus', owner]` 缓存，并对非破坏性计时器指令直接调用 `FocusTimerProvider` 方法，对破坏性指令打开 `UtilityPlanDialog`。
