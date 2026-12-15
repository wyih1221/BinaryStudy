# Agent 接入课程表与日历设计（子项目 B）

- 日期：2026-12-15
- 范围：课程表全量读写、导出/导入触发、日历综合日程（主课表 + 笔记 + 农历/节气/调休/黄历）

## 1. 架构

1. **Go 本机工具网关**（`server/cmd/api/assistant_notes.go` + `server/cmd/api/assistant_schedule.go`）
   - 复用单次会话临时 Bearer token，绑定 `owner_id`、`session_version` 与账号有效性。
   - 新增内部端点 `POST /schedule` 与 `POST /calendar`。
   - 所有写入复用 `validateSchedule()` 与 `course_schedule` 表的 `revision` 乐观锁（`WHERE owner_id=? AND revision=?`）；发生并发冲突返回 HTTP `409`，由 Agent 提示用户刷新后重试，绝不覆盖。
2. **Python Agent（协议 v7）**（`agent/main.py`）
   - 升级 `PROTOCOL_VERSION = 7`（保留 `/v6/run`、`/v6/stream` 兼容）。
   - 引入纯 Python 历法库 `lunar-python`（与前端 `lunar-typescript` 同源，MIT，离线计算），在服务端提供农历、节气、节日、法定调休与黄历宜忌查询。
   - 注册 4 个聚合工具：`query_schedule`、`mutate_schedule`、`plan_schedule`、`query_calendar`。
3. **前端确认与文件动作弹窗**（`web/src/pages/assistant/SchedulePlanDialog.tsx`）
   - 接收 `schedulePlan` 并渲染交互弹窗；`scheduleMutated` 为真时自动刷新 `['schedule', owner]` 查询缓存。

## 2. 工具边界与确认策略

| 工具 | 职责 | 执行方式 |
| --- | --- | --- |
| `query_schedule` | 查课表列表、详情、按日期/范围/周次查排课、搜课程、查时间冲突 | 服务端直读 |
| `mutate_schedule` | 新建/重命名/切换/设为主课表、改开学日或总周数、增删停课日、加课、改课 | **非破坏性写入，服务端直写**（返回冲突课程列表） |
| `plan_schedule` | 删除课程、删除课表、修改节次时间表、导出 `.ics`/`.xlsx`/`.md`/`.json`、导入 `.xlsx`/`.md`/`.json` | **前端弹窗确认或触发文件选择/下载** |
| `query_calendar` | 按单日或 ≤31 天范围聚合主课表排课、非删除笔记、农历/节气/调休及可选黄历 | 服务端直读 |

## 3. 验证计划

- **Go 单元测试**（`server/cmd/api/assistant_schedule_test.go`）：覆盖周次与排课展开（含 `startDate` 边界与 `daysOff` 停课日）、冲突检测、非破坏性变更逻辑与参数校验。
- **Python 单元测试**（`agent/test_main.py`）：模型替身覆盖 `query_schedule`、`mutate_schedule`（含 `scheduleMutated` 透传）、`plan_schedule`（含 422 校验）与 `query_calendar`（含真实 `lunar-python` 数据）。
- **前端构建与静态检查**：`npm run typecheck`、`npm run build`、`node scripts/check-classes.mjs` 及现有草稿回归脚本。
