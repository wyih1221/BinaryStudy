# AI 助手权限验收与留痕

本页覆盖生产对话注册的助手工具和学习教练固定指令。授权以 [AI 助手权限清单](AI助手权限清单.md) 为准。页面操作、未接功能和部分接入条目中尚未开放的能力继续按清单标注。

## 验收矩阵

| 工具 | 允许与边界 | 回归证据 |
| --- | --- | --- |
| `today_activity` | Go 按当前会话提供本人统计。未登录或会话失效时既无法发起对话，也无法调用业务网关 | Go `TestAssistantToolAuthorization`；Python `test_tool_then_stream_emits_status_delta_and_done` |
| `query_questions`、`query_practice`、`query_learning_stats`、`review_practice_mistakes` | 登录可查官方题和全站榜。私有题、试卷、轮次及做题数据按账号读取。别人的私有 ID 返回拒绝或不存在，同条件列表只返回调用者自己的数据。班级榜需是该班成员 | Go `TestAssistantLearningQueries`、`TestAssistantToolAuthorization`；Python `test_learning_queries_share_the_authorized_gateway`、`test_practice_review_can_save_a_note_from_actual_mistakes` |
| `search_notes`、`read_note`、`recent_note`、`open_saved_note`、`query_notes` | 本人可搜索和查看已授权笔记；最近笔记依赖本对话，打开入口依赖当前已授权读取。跨账号 ID、会话和回收站详情拒绝，列表不返回别人的笔记 | Go `TestAssistantToolAuthorization`、`TestAssistantLearningQueries`；Python RecentNoteTest、PersonalNoteTest |
| `create_note`、`preview_note_edit`、`plan_notes` | 正式笔记只在当前账号下写入。删除和批量改动遵循自动执行设置。外部修改过的目标、跨账号预览或确认均不得落库，重复确认返回已有结果。草稿与附件在客户端按设置执行，并通过业务 API 鉴权 | Go `TestAssistantNoteAndPaperWriteLifecycle`；前端 `test-draft-isolation.mjs`、`test-draft-scope.mjs`；Python 笔记预览和草稿用例 |
| `plan_title_rename`、`plan_learning_creation` | 批量操作先对账并绑定目标，确认消息归本人；包含笔记的批量创建遵循自动执行设置，改名失败项重新预览时不重做成功项 | Go `TestAssistantRenameRetryUsesCurrentTitle`、`TestLearningCreationDefersOverLimitNote`；Python `test_learning_creation_preview_bundles_note_maps_and_courses` |
| `plan_practice_papers` | 本人可创建、编辑和删除个人卷。创建、编辑、删除和批量改动均遵循自动执行设置。跨账号试卷和确认请求被拒绝，已有作答记录时遵循网页编辑限制，重复确认不会多一份试卷 | Go `TestAssistantNoteAndPaperWriteLifecycle`；Python `test_practice_paper_tool_only_returns_a_confirmation_request` |
| `query_schedule`、`plan_schedule_changes`、`plan_schedule`、`query_calendar` | 读取和保存限本人课表。其他账号的课表 ID 找不到；日历只合并本人的课程和笔记。编辑按确认卡绑定的目标与修订核对。导入、导出由客户端按已有流程执行 | Go `TestAssistantToolAuthorization`、`TestMutateScheduleDocument`、`TestSchedulePreviewComparisonIgnoresJSONKeyOrder`；Python 课表计划、日历查询用例 |
| `query_mindmap`、`mutate_mindmap`、`plan_mindmap` | 登录可读官方图，可改自己的个人图；跨账号读改删拒绝。官方图可作为复制来源，正文和节点修改限个人图。删除与导出计划经客户端读取当前目标，再调用业务 API | Go `TestAssistantToolAuthorization`、`TestAssistantMindMapLosslessMutationsAndOutline`；Python `test_mindmap_query_creation_preview_and_plan` |
| `query_fortune`、`draw_fortune`、`query_focus`、`mutate_focus`、`plan_utility` | 抽签和专注读写归本人，跨账号列表不漏记录，跨账号删除拒绝。会话过期时不报告写入成功；计时器控制留在当前浏览器 | Go `TestAssistantToolAuthorization` 和专注、抽签工具测试；Python `test_fortune_and_focus_tools_and_utility_plan`、`test_expired_login_does_not_report_fortune_or_focus_writes` |
| `query_class` | 成员可看班级和名单，组织者、助教可看待审核申请。非成员拒绝；角色下降后，下一次使用之前获得的工具授权也按新角色判断 | Go `TestAssistantToolAuthorization` 四角色矩阵；Python `test_class_tool_uses_the_authenticated_gateway_in_both_v7_modes` |

学习教练的复练固定指令单独通过 `/practice-coach`。`TestPracticeCoachLifecycle` 验证同一账号重复生成沿用同一套练习、交卷后可以复评，而另一账号拿不到训练记录。`test_connection` 是模型配置的专用连接探针，由设置入口鉴权，与上述对话工具注册分开。

## 执行留痕

Go 日志中 `assistant_audit` 后是一条 JSON。工具请求记录账号、会话、当轮追踪 ID、业务操作、已识别的资源 ID、HTTP 状态、业务结果和耗时。无法认证的请求没有 `actorId`。404 在日志中保留 `not_found_or_denied`，对应客户端共用的隐藏资源存在性策略。

服务器确认记录另带 `messageId` 和逐项结果。收到重复确认或者过时的修订号时使用 `stale_or_replayed`；一张卡中仅部分目标成功时使用 `partially_applied`。创建计划、自动写入和客户端计划生成另有 `turn` 记录，可用 `traceId` 与当轮工具请求关联。能够从请求取得的后台资源 ID 按类型校验后记录，列表查询和未绑定单个资源时用业务集合标识。

客户端计划调用的笔记、导图、课表和专注、抽签业务写接口记录 `business` 事件。这些接口也服务普通网页交互，其记录表示相应账号调用了业务接口。文件选择、草稿本机改动和计时器本机状态留在浏览器；日志中的客户端计划只说明已生成，不能当作本机执行成功的凭据。

审计字段采用明确允许的动作和资源标识。授权凭据、原始请求体、搜索关键词、正文、附件内容和模型回复不写入这些记录。日志由已有的 Go 进程输出和部署环境收集。[OWASP 日志指南](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html)

## 后续新增能力

1. 同步更新[权限清单](AI助手权限清单.md)和本页，标出读写性质、授权主体、目标所属、确认要求和客户端边界。
2. 给同账号的允许场景、无有效授权、跨账号或跨班级场景补回归。写操作再验证拒绝后数据不变；确认卡还需覆盖重发，按目标类型验证变更后的旧预览无法提交。
3. 在已迁移的隔离 MySQL 上设置 `BS_ASSISTANT_AUTH_TEST_DSN` 并运行 `go test -count=1 ./...`。在 Agent 目录运行 `python -m unittest test_main.py`，工具矩阵测试会检查每个正式注册的对话工具是否在本页。涉及本机草稿再运行 `node scripts/test-draft-isolation.mjs` 和 `node scripts/test-draft-scope.mjs`。将运行环境和具体证据更新至[测试记录](测试.md)。
