# Agent 接入思维导图设计（子项目 C）

- 日期：2026-12-15
- 范围：官方 408 导图只读检索/复制与个人导图全量读写（查询、创建/克隆、树节点增改移复制、画布设置、删图/删节点确认、导出 `.md`/`.json`）

## 1. 架构

1. **Go 本机工具网关**（`server/cmd/api/assistant_notes.go` + `server/cmd/api/assistant_mindmap.go`）
   - 复用单次会话临时 Bearer token（绑定 `owner_id`、`session_version`），新增内部端点 `POST /mindmaps`。
   - 文档编辑采用无损 `map[string]any` 操作，保留原有的 `style`、`line`、`offset`、`links`、`image`、`extraRoots`、`meta` 等前端画布字段，写回前走 `validateMindMapData`、`validateMindMapMeta`、`validateMindMapTags`。
   - 官方 408 导图（`is_official=1`）严格只读，任何修改返回 HTTP `403` 并提示可先 `source_id` 复制为个人导图。
2. **Python Agent（协议 v7）**（`agent/main.py`）
   - 新增 3 个工具：`query_mindmap`、`mutate_mindmap`、`plan_mindmap`。
   - 返回 `mindMapMutated` 与 `mindMapPlan`，由 Go 网关转发至前端。
3. **前端确认与导出弹窗**（`web/src/pages/assistant/MindMapPlanDialog.tsx`）
   - 接收 `mindMapPlan` 并处理 `delete_map`、`delete_nodes`、`export`（`.md` / `.json`）；`mindMapMutated` 为真时刷新 `['mind-maps', owner]` 与 `['mind-map', owner]` 缓存。

## 2. 工具边界与确认策略

| 工具 | 职责 | 执行方式 |
| --- | --- | --- |
| `query_mindmap` | 查导图列表（官方/个人/全部）、读树结构大纲（支持深度/节点上限与子树缩放）、全文检索节点 | 服务端直读 |
| `mutate_mindmap` | 新建/复制导图、修改标题/科目/章节/标签、新增多层子节点、更新节点文本/备注/链接/样式/展开态、移动节点（含环路检测）、复制子树、设置画布背景与底纹 | **非破坏性写入，服务端直写** |
| `plan_mindmap` | 删除整张导图（`delete_map`）、删除节点/子树（`delete_nodes`）、导出 Markdown 大纲或 JSON 备份（`export`） | **前端弹窗确认 / 触发下载** |
