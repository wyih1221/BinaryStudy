# 二进制书房

面向 408（数据结构 / 计算机组成原理 / 操作系统 / 计算机网络）的学习系统。

把「刷题 → 看解析 → 记错题 → 补知识点 → 看统计 → 安排时间」串成一条闭环：答错自动进错题本，正确率与四科掌握度实时算，复习有反馈、有进度。

班级侧支持建班、布置作业或考试、提交与批改；学习节奏侧有笔记、课程表、日历、番茄钟与思维导图。

## 技术栈

| 层 | 选型 |
|---|---|
| 构建 | Vite 5 |
| 框架 | React 18 + TypeScript 5 |
| 路由 | React Router 6 |
| 服务端状态 | TanStack Query 5 |
| 客户端状态 | Zustand 4 |
| 表单与校验 | react-hook-form 7 + zod 3 |
| 日期计算 | date-fns 3 |
| 日历 | FullCalendar 6（月 / 列表视图） |
| 农历与节气 | lunar-typescript（农历、二十四节气、节日、法定调休） |
| 思维导图 | mind-elixir |
| 图表 | ECharts 6 |
| 富文本与公式 | marked + KaTeX（笔记 Markdown 预览） |
| 组件 | Base UI（按子路径引入）+ 自写皮肤 |
| 后端 | Go 1.23 + Gin + GORM + golang-migrate + MySQL 8 |
| 认证 | JWT（7 天）+ argon2 密码哈希 |
| 样式 | 原生 CSS + CSS Modules，浅色 / 深色 / 跟随系统 |

## 快速开始

需要 Node 18+、Go 1.23+ 和 MySQL 8。前端和后端分别启动，各开一个终端窗口。

### 1. 启动后端

在 **Windows PowerShell** 里执行：

```powershell
cd E:\code\BinaryStudy\server
.\start-dev.ps1
```

脚本会提示输入 **MySQL 的 `binarystudy_app` 密码**（输入时不显示字符），然后自动生成 JWT 密钥并运行 Go 后端。它从 8082 开始找空闲端口，如果 8082 被占用就用 8083，以此类推——**记住它打印的端口号**：

```
Check MySQL at http://127.0.0.1:8082/api/ready
```

用浏览器打开这个地址，看到 `{"status":"ok"}` 就说明后端和数据库都通了。

### 2. 启动前端

在 **Windows PowerShell** 里执行：

```powershell
cd E:\code\BinaryStudy\web
npm install          # 首次运行需要
$env:VITE_USE_MOCK="false"; npm run dev
```

打开 <http://localhost:5173>。

`npm install` 首次运行后，再用 `VITE_USE_MOCK` 控制是否读真实数据：

| 启动方式 | 数据来源 |
|---|---|
| `npm run dev` | 内置假数据，不连后端 |
| `$env:VITE_USE_MOCK="false"; npm run dev` | 真实后端，账号存在 MySQL |

`$env:` 只对当前 PowerShell 窗口有效，关掉窗口即失效。用假数据时登录框下方显示的演示账号是 `miyan@example.com` / `123456`；用真实后端时请注册或使用库中已有的账号。

如果第 1 步显示的不是 8082，要把代理指向实际端口：

```powershell
$env:VITE_USE_MOCK="false"; $env:API_PROXY_TARGET="http://127.0.0.1:8083"; npm run dev
```

保存成 `web/.env.development.local` 也能达到同样效果，改完需重启 Vite：

```
VITE_USE_MOCK=false
API_PROXY_TARGET=http://127.0.0.1:8083
VITE_API_BASE=
```

### 前端的其他命令

均在 `web/` 目录下：

| 命令 | 作用 |
|---|---|
| `npm run dev` | 开发服务器 |
| `npm run typecheck` | 只做类型检查 |
| `npm run build` | 类型检查 + 打包到 `dist/` |
| `npm run port` | 从静态站原料批量生成页面（维护用） |

真实账号模式已接通注册、登录和当前账号查询，登录后刷新页面会向后端确认会话，退出时清理登录状态。个人中心可保存用户名和邮箱；设置页可改助手名称、AI Key、密码并注销账号。真实模式从后端读取题面与解析，作答、错题、收藏按账号同步。**已入库的数据**：笔记（`diary_entry` / `diary_photo`，含照片）、课程表（`course_schedule`，整份文档以 JSON 存储并带版本号）。**仍存本地**：思维导图、番茄钟记录、抽签结果、各类界面偏好。

### 更新已有开发库（Windows）

数据库迁移 `000001` ~ `000015` 维护在 `server/migrations/`。**推荐用 golang-migrate 一次跑完**，而不是手工逐份 `source`：

```powershell
migrate -path E:/code/BinaryStudy/server/migrations -database "mysql://root:你的密码@tcp(127.0.0.1:3306)/binarystudy_dev" up
```

没装 migrate 时先装：`go install -tags 'mysql' github.com/golang-migrate/migrate/v4/cmd/migrate@latest`。执行后重跑后端，打开 [后端就绪检查](http://localhost:8082/api/ready) 确认返回 `{"status":"ok"}`。

手工执行时也按编号顺序来，常用入口如下（在 `mysql>` 后输入，`source` 加空格再接完整路径）：

| 迁移 | 作用 |
|---|---|
| `000002_account_settings` | 账号会话列与 `user_setting` 表 |
| `000003_practice` | 作答、错题、收藏四张表 |
| `000004_practice_catalog` | 题目明细表 |
| `000005_exam_topics` | 真题年份与知识点 |
| `000006_practice_round` | 「重做全部题目」的轮次 |
| `000007_custom_question` | 我的题库 |
| `000008_class_workflow` | 班级、作业、提交与评分 |
| `000009_seed_exam_questions` | 内置 2009—2026 年真题（部署时自动入库） |
| `000010_remove_builtin_questions` | 移除早期 8 道示例题 |
| `000011_create_diary` | 笔记与照片两张表 |
| `000012_course_schedule` | 课程表 |

跳过 `000011` 笔记页读不到数据，跳过 `000012` 课程表读不到数据。旧迁移 `000001`~`000004` 的逐条说明仍保留在下方，仅在需要核对历史库状态时参考。

#### 早期迁移的手工核对（历史参考）

1. 按 **Windows 键**，搜索并打开 **Windows PowerShell**。看到类似 `PS C:\Users\你的用户名>` 后，把下面这一整行粘贴进去，再按回车。

   ```powershell
   mysql --host=127.0.0.1 --port=3306 --user=root --password --database=binarystudy_dev
   ```

   如果提示找不到 `mysql`，改用完整路径：

   ```powershell
   & 'C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe' --host=127.0.0.1 --port=3306 --user=root --password --database=binarystudy_dev
   ```

2. 看到 `Enter password:` 后，输入给 **MySQL 的 `root` 账号**设置的密码，再按回车。输入时屏幕不会显示字符。密码留在本机。看到 `mysql>` 就登录成功。MySQL 的 `root` 是数据库管理员，项目在 GoLand 使用的 `binarystudy_app` 负责日常读写。
3. 如果已经执行过 `000002` 和 `000003`，在 `mysql>` 后输入下面这一行并按回车。看到 `Empty set` 表示还需要执行 `000004`。

   ```sql
   SHOW TABLES LIKE 'practice_question_detail';
   ```

   如果不确定前两份是否执行过，可以先查：

   ```sql
   SHOW COLUMNS FROM user LIKE 'session_version';
   SHOW TABLES LIKE 'user_setting';
   SHOW TABLES WHERE Tables_in_binarystudy_dev IN
     ('practice_question', 'answer_record', 'wrong_book', 'favorite');
   ```


### 真题年份与知识点

依赖迁移 `000005_exam_topics`（含在上面的 `migrate up` 里）。

题库可以按知识点和年份筛选。真题导入后，题库和练习页会并排显示年份标签（例如「2026 年」）和知识点标签（例如「栈」）。历年真题导入后，原有示例题从官方列表移除，旧作答和错题记录仍可查看。导入带有 `栈` 标签的题后，筛选框里就会出现「栈」。

批量导入入口为 `server/cmd/import-exams`。本机开发库已从 408-quiz 导入 2009—2026 年 **720 道选择题**（18 年 × 每年 40 题），仓库内的迁移 `000009_seed_exam_questions` 已内置这批题，部署时自动入库，无需再跑导入器；导入器只用于更新本地开发库。注意 `practice_question_detail` 里另有 8 道 `000004` 时期的示例题（`ds-*` / `co-*` / `cn-*`），`000010` 只从官方列表 `practice_question` 中移除，明细表仍有记录，所以本机实测是 **728 条**。导入器会强制校验题量正好 720 道才提交，字段如下：

| 字段 | 内容 |
|---|---|
| `year`、`number` | 2009—2026、每年题号 1—40 |
| `chapter`、`difficulty` | 章节、简单 / 中等 / 较难（界面显示「困难」） / 未标注 |
| `topics` | 知识点数组，例如 `["栈", "括号匹配"]`，同一知识点使用相同名称 |
| `stem`、`explanation` | 纯文本题干与总解析 |
| `options`、`answer` | 四个按 A、B、C、D 排列的对象，每项包含 `key`、`text`、`analysis`。答案为一个选项字母 |
| `sourceUrl` | 可追溯的 HTTPS 来源链接 |

用 `node server/scripts/prepare-408-quiz.mjs <原始 JSON 路径> <导入 JSON 路径>` 可转换 408-quiz 数据。原始数据未提供难度的题标为「未标注」。题干和选项的内嵌 SVG 作为附图加载，解析以纯文本显示。

### 重做全部题目

依赖迁移 `000006_practice_round`（已包含在上面的 `migrate up` 中）。点击题库页的「重做全部题目」会创建一轮练习，刷新后会继续当前轮，回到题库也可点「继续本轮」。新轮次只清空本轮答题卡，原来的答题记录和收藏会保留。

### 我的题库

依赖迁移 `000007_custom_question`。打开「题库 → 我的题库」，可以新建单选、判断或综合题。题目可以查看、编辑、复制或删除，列表支持关键词、科目、题型、章节、难度和知识点筛选，按创建时间排序，每页 10 题。字段和接口路径见 [设计文档](docs/设计.md)。

### 班级作业与考试

依赖迁移 `000008_class_workflow`。打开左侧「班级」。组织者或助教进入班级后可以点「布置作业或考试」，再从任务列表进入「提交与批改」；组织者还能把成员设为助教。成员进入同一班级后，在「作业与考试」点「打开任务」，可以开始作答、保存当前题、交卷和查看成绩。路径和字段见 [设计文档](docs/设计.md)。

## 已实现

**刷题主链路**

- **题库**：2009—2026 年 408 真题 728 道（迁移 `000009` 随部署入库），按科目 / 章节 / 知识点 / 年份 / 难度筛选，关键词搜索，「重做全部题目」开启新一轮
- **专项练习**：选中即判分、逐项解析、答题卡（每页 30 题）、上下题、收藏、加入错题本、重做
- **我的题库**：自建单选 / 判断 / 综合题，可增删改查与复制，按关键词、科目、题型、章节、难度筛选
- **错题本**：自动收录、按题型 / 科目筛选、按题库 / 题型 / 时间排序、重做、移出
- **做题记录**：累计做题、平均正确率、逐题历史与相对时间
- **个人统计 API**：按北京时间汇总今日答题量、连续答题天数、四科正确率、热力图和章节薄弱点
- **排行榜 API**：全站与班级的累计打卡天数和内置真题答题量，支持个人退出榜单
- **组卷自测**：按科目选题量随机抽题，交卷后给出得分与正确答案
- **个人模考 API**：可随机组卷、手动选题或用错题组卷，服务端保存答案、限时判分并记录成绩历史
- **工作台**：今日题量、连续打卡、总正确率、待复习错题、今日待办、今日课程、班级入口、四科正确率及全站和班级排行榜（ECharts）

**班级**

- 建班、班级大厅搜索申请、入班审批、邀请链接（7 天）、按用户 ID、注册邮箱或用户名发送站内邀请
- 组织者 / 助教 / 成员三角色，可设置或取消助教
- 布置作业或考试：随机组题或手动选题、截止时间、限时、提交次数、出分时机、显示解析、仅显示总分。选择随机组题后，可叠加知识点覆盖、难度梯度和薄弱点优先三种策略。
- 作答、保存当前题、交卷、查看答卷与提交名单、逐题评分

**工具与记录**

- **思维导图**：mind-elixir 画布，增删节点、双击编辑、撤销重做、适应画布，按账号保存在浏览器
- **课程表**：多张课表、学期周数与节次设置、放假日期、课程冲突检测、周 / 日视图、导出 ICS、JSON 备份与导入
- **日历**：月 / 列表 / 年三视图，农历、二十四节气、节日与法定调休，日期跳转，课程沿用课表配色，月视图只在本月日期格显示课程和笔记条目
- **笔记**：Markdown 正文与实时预览、心情、标签、四种纸色、照片插图与裁剪、草稿、回收站
- **番茄钟**：15 / 25 / 45 与自定义时长、暂停继续、今日专注统计
- **抽签**：选择心愿方向抽签

**系统**

- **账号**：注册登录、找回密码、7 天登录态、修改资料与密码、注销
- **设置**：助手名称、AI Key、主题（浅色 / 深色 / 跟随系统）
- **外壳**：侧栏悬停展开、移动端抽屉、全局轻提示与弹窗

**尚未接入**：智能助手页目前是占位界面（提示「对话服务待接入」），练习页的「AI 讲题」为演示动画；知识框架、可视化动画、计算工具集、模考、Excel / Markdown 题库导入仍在需求文档中排期。

演示模式（不设 `VITE_USE_MOCK`）在浏览器保存学习进度、错题、收藏、今日待办、笔记与班级数据。

## 目录结构

```
二进制书房/
├─ README.md
├─ AGENTS.md                协作约定（字号、布局、验收、提交）
├─ .github/workflows/       自动部署（前端构建 + Go 后端 + 迁移 + 重启）
├─ docs/                    需求、设计、测试、复盘
├─ server/                  Go 后端
│  ├─ cmd/api/              服务入口
│  ├─ cmd/import-exams/     真题批量导入器（仅更新本地库）
│  ├─ migrations/           数据库迁移 000001 ~ 000015
│  ├─ scripts/              数据转换脚本
│  └─ start-dev.ps1         本地启动（找空闲端口、生成 JWT 密钥）
└─ web/
   ├─ index.html
   ├─ scripts/              页面生成与工具类校验脚本
   └─ src/
      ├─ api/               请求层与内置 mock
      ├─ components/        Button / Field / Modal / Toaster / AppShell
      ├─ data/              题库与演示数据（TS 模块）
      ├─ layouts/           登录注册页外框
      ├─ lib/               主题、时间、轻提示、本地列表 hook
      ├─ pages/             每个页面一个目录
      ├─ stores/            登录态、刷题记录
      └─ styles/            设计 token 与全局样式
```

## 文档

| 文档 | 内容 |
|---|---|
| `docs/需求.md` | 做什么、不做什么、怎么算做完 |
| `docs/设计.md` | 数据模型、接口清单、架构决策 |
| `docs/测试.md` | 用例与执行记录 |
| `docs/复盘.md` | 每轮迭代的三条结论 |

## 部署

推送到 `main` 即自动上线（`.github/workflows/deploy.yml`），不需要手动操作：

1. GitHub Actions 检出代码，前端执行 `npm ci` 与 `npm run build`（失败即停止，线上保持上一版）
2. 构建 Go 服务端，得到 `binarystudy-api` 二进制
3. 通过 SSH 把 `web/dist/` 同步到站点根目录，把二进制与迁移文件传到服务器
4. 服务器执行 `migrate -path /www/wwwroot/api/migrations up` 应用数据库迁移
5. `systemctl restart binarystudy-api` 重启 API，随后做健康检查，失败则输出服务状态

线上地址：<https://miyan.me>

服务器结构：MySQL 8 库 `binarystudy`（应用账号 `binarystudy_app`）、API 监听 `127.0.0.1:8082`（systemd 单元 `binarystudy-api`，环境变量在其 `.env`）、Nginx 把 `/api` 反代到该端口，其余路径静态托管并用 `try_files $uri $uri/ /index.html` 回退到 `index.html` 交给前端路由。

## 约定

- 提交信息用 `feat:` / `fix:` / `docs:` / `chore:` 开头
- 范围变化时先改 `docs/需求.md` 的验收标准，再改代码
- 页面样式改动后跑一遍 `node web/scripts/check-classes.mjs`，确认用到的工具类都存在

## 说明

- 站点图标、头像等图片资源来自早期视觉稿，如需商用请替换为自有素材。
- `web/scripts/port-wenguo.mjs` 用于把静态 HTML 批量转成 JSX（早期迁移遗留），日常开发不需要它。
