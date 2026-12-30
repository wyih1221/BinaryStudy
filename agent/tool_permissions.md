# Agent 工具权限验收矩阵

协议 v7。以下动作表与模型可见的工具定义一起验收。服务端写入均受当前账号、确认和自动执行策略约束。

| 名称 | 范围 | 动作 | 执行端 |
| --- | --- | --- | --- |
| plan_notes | active | list,create,edit,delete | 服务端预览，列表及图片操作交客户端 |
| plan_notes | deleted | list,restore,purge | 服务端预览，永久删除必须手动确认，列表交客户端 |
| plan_notes | draft | list,create,edit,delete,publish | 客户端 |
| plan_schedule | 文件 | export,import | 客户端 |
| plan_schedule_changes | 课表 | create_table,rename_table,switch_active,set_primary,update_term,add_days_off,remove_days_off,add_course,update_course,delete_course,delete_table,edit_periods | 服务端预览 |
| /practice-coach | 复练 | inspect | 服务端只读 |

旧 plan_schedule 的 delete_course、delete_table、edit_periods 只兼容解码，转换为服务端课表预览。复练网关拒绝旧 create，建卷统一走 paperWrites 预览。连接探测 test_connection 不属于业务工具。


| 工具 | 允许与边界 | 回归证据 |
| --- | --- | --- |
| `read_attachment` | 当前账号和本轮已引用的不可变文件，只读字符区间，文件正文不授予操作权限 | Go `TestAssistantAttachmentAccess`；Python `AttachmentTest` |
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
| 学习教练复练 | 复评与准备复练仅查询本人记录。新建使用与普通组卷相同的预览和自动执行设置。确认时重新检查待练题目，建卷和写入复评基线在同一事务中完成。已有未交卷的复练时复用原卷。 | Python 复练预览及复评用例，Go TestPracticeCoachLifecycle（需隔离 MySQL） |
