# 二进制书房

面向 408（数据结构 / 计算机组成原理 / 操作系统 / 计算机网络）的学习系统。

把「刷题 → 看解析 → 记错题 → 补知识点 → 看统计 → 问 AI」串成一条闭环：答错自动进错题本，正确率与四科掌握度实时算，复习有反馈、有进度。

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
| 样式 | 原生 CSS + CSS Modules，深色/浅色双主题 |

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

真实账号模式已接通注册、登录和当前账号查询。登录后刷新页面会向后端确认会话，退出时清理浏览器中的登录状态。个人中心可保存登录用户名和邮箱。设置页可同步主题、助手名称、错题收录和隐私偏好，并可修改密码和注销账号。真实模式从后端读取题面和解析，作答、错题和收藏按账号同步。手账也已接入后端，正文、标签、心情和照片按账号存在 `diary_entry` / `diary_photo` 两张表里。待办等其他学习数据仍保存在浏览器本地。

### 更新已有开发库（Windows）

1. 按 **Windows 键**，搜索并打开 **Windows PowerShell**。看到类似 `PS C:\Users\你的用户名>` 后，把下面这一整行粘贴进去，再按回车。

   ```powershell
   mysql --host=127.0.0.1 --port=3306 --user=root --password --database=binarystudy_dev
   ```

   如果提示找不到 `mysql`，改用完整路径：

   ```powershell
   & 'C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe' --host=127.0.0.1 --port=3306 --user=root --password --database=binarystudy_dev
   ```

2. 看到 `Enter password:` 后，输入给 **MySQL 的 `root` 账号**设置的密码，再按回车。输入时屏幕不会显示字符。密码留在本机。看到 `mysql>` 就登录成功。MySQL 的 `root` 是数据库管理员，项目在 GoLand 使用的 `binarystudy_app` 负责日常读写。
3. 如果已经执行过 `000002` 和 `000003`，在 `mysql>` 后输入下面这一行并按回车。看到 `Empty set` 表示还需要执行 `000004`。如果已经有这张表，可以跳到第 5 步。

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

   没有账号列和设置表时先执行 [000002](server/migrations/000002_account_settings.up.sql)。没有四张练习表时，再执行 [000003](server/migrations/000003_practice.up.sql)。在 `mysql>` 后输入 `source`，加一个空格，再接 SQL 文件的完整路径。某组只查到一部分时先停下，记录缺少的列或表。

4. 在 `mysql>` 后粘贴下面这一行并按回车，执行 [000004](server/migrations/000004_practice_catalog.up.sql)。出现 `Query OK` 且没有 `ERROR` 就成功了。遇到报错请先停下并保留报错文字。

   ```text
   source E:/code/BinaryStudy/server/migrations/000004_practice_catalog.up.sql
   ```

   可以运行下面的查询复查，预计会看到 `8` 和 `1`。迁移保留已有账号、作答记录和用户表的自增计数。

   ```sql
   SELECT COUNT(*) FROM practice_question_detail;
   SELECT id FROM user WHERE id = 1;
   ```

5. 已经有手账功能时，再执行一次 [000011](server/migrations/000011_create_diary.up.sql)，建 `diary_entry` 和 `diary_photo` 两张表。命令和第 4 步一样，把文件名换成 `000011_create_diary.up.sql`。跳过这一步，手账页会读不到数据。

6. 输入 `exit` 按回车。在 GoLand 右上角选中原来的 Go 后端运行配置，点红色方块停止，再点绿色三角形运行。打开 [后端就绪检查](http://localhost:8082/api/ready) 和 [题库接口](http://localhost:8082/api/questions)，确认有响应，再刷新 [前端](http://localhost:5173)。

### 真题年份与知识点

已有 `000004` 的开发库，在 MySQL 的 `mysql>` 提示符下执行下列命令，再在 GoLand 重启后端。首次搭建时先按编号应用 `000001` 到 `000004`。

```text
source E:/code/BinaryStudy/server/migrations/000005_exam_topics.up.sql
```

题库可以按知识点和年份筛选。真题导入后，题库和练习页会并排显示年份标签（例如「2026 年」）和知识点标签（例如「栈」）。历年真题导入后，原有 8 道练习题从官方列表移除，旧作答和错题记录仍可查看。导入带有 `栈` 标签的题后，筛选框里就会出现「栈」。

批量导入入口为 `server/cmd/import-exams`。本机开发库已从 408-quiz 导入 2009—2026 年 720 道选择题，题库原始数据保存在本机临时目录。仓库内的迁移 `000009_seed_exam_questions` 已内置这 720 道题，部署时自动入库，无需再跑导入器；导入器只用于更新本地开发库。项目仓库包含转换器和导入程序。使用有权复用的 UTF-8 JSON 数据，在 GoLand 新建一个 **Go Build** 配置，包路径填写 `binarystudy/server/cmd/import-exams`，工作目录选项目的 `server`，程序参数填写 JSON 文件的绝对路径，并在环境变量中使用现有的本机开发库 `MYSQL_DSN`。导入器要求 18 年每年 40 题，所有检查通过后统一提交。一题一条 JSON 记录，字段如下：

| 字段 | 内容 |
|---|---|
| `year`、`number` | 2009—2026、每年题号 1—40 |
| `chapter`、`difficulty` | 章节、简单 / 中等 / 较难 / 未标注 |
| `topics` | 知识点数组，例如 `["栈", "括号匹配"]`，同一知识点使用相同名称 |
| `stem`、`explanation` | 纯文本题干与总解析 |
| `options`、`answer` | 四个按 A、B、C、D 排列的对象，每项包含 `key`、`text`、`analysis`。答案为一个选项字母 |
| `sourceUrl` | 可追溯的 HTTPS 来源链接 |

用 `node server/scripts/prepare-408-quiz.mjs <原始 JSON 路径> <导入 JSON 路径>` 可转换 408-quiz 数据。原始数据未提供难度的题标为「未标注」。题干和选项的内嵌 SVG 作为附图加载，解析以纯文本显示。

### 重做全部题目

真实模式需要在 `000005` 之后应用 `000006`。在 PowerShell 登录本机 MySQL 后，等出现 `mysql>`，再执行这一行：

```text
source E:/code/BinaryStudy/server/migrations/000006_practice_round.up.sql
```

看到 `Query OK` 且没有 `ERROR` 后，在 GoLand 停止并重新运行原来的后端配置。点击题库页的「重做全部题目」会创建一轮练习。刷新后会继续当前轮，回到题库也可点「继续本轮」。新轮次只清空本轮答题卡，原来的答题记录和收藏会保留。

### 我的题库

在前六份迁移已应用的开发库中，用 MySQL 管理员登录 `binarystudy_dev`。看到 `mysql>` 后，粘贴下行并回车：

```text
source E:/code/BinaryStudy/server/migrations/000007_custom_question.up.sql
```

成功后，在 GoLand 停止并重新运行后端。打开「题库 → 我的题库」，可以新建单选、判断或综合题。题目可以查看、编辑、复制或删除，列表支持关键词、科目、题型、章节、难度和知识点筛选，按创建时间排序，每页 10 题。页面刷新后可以继续访问「我的题库」。字段和接口路径见 [设计文档](docs/设计.md)。

### 班级作业与考试

在 MySQL 管理员窗口选中 `binarystudy_dev`，确认迁移 `000007` 已执行。看到 `mysql>` 后，粘贴下面一行并回车：

```text
source E:/code/BinaryStudy/server/migrations/000008_class_workflow.up.sql
```

看到 `Query OK` 且没有报错后，在 GoLand 停止并重新运行后端。打开左侧「班级」。组织者或助教进入班级后可以点「布置作业或考试」，再从任务列表进入「提交与批改」。成员进入同一班级后，在「作业与考试」点「打开任务」，可以开始作答、保存当前题、交卷和查看成绩。已应用 000008 的开发库只需重启后端。路径和字段见 [设计文档](docs/设计.md)。

## 已实现

- **题库**：8 道 408 真题，科目筛选、关键词搜索、答题状态标记
- **专项练习**：选中即判分、逐项解析、答题卡、上下题、收藏、AI 讲题
- **错题本**：自动收录、按题型/科目筛选、按题库/题型/时间排序、重做、移出
- **做题记录**：累计做题、平均正确率、逐题历史与相对时间
- **工作台**：今日题量、总正确率、待复习错题、四科掌握度、今日待办、作业提醒、班级打卡榜
- **番茄钟**：15/25/45 与自定义时长、暂停继续、今日专注统计
- **日历**：月网格、上/下月与今天、今日高亮
- **抽签 / 手账**：求签文、写学习日记
- **班级**：建班、入班审批、邀请、布置作业或考试、作答与查看成绩
- **设置**：资料编辑、AI Key、主题切换、修改密码、退出与注销
- **外壳**：侧栏悬停展开、移动端抽屉、深浅主题、全局轻提示与弹窗

演示模式在浏览器保存学习进度、错题、收藏、待办、日记和班级数据。

## 目录结构

```
二进制书房/
├─ README.md
├─ docs/                    需求、设计、测试、复盘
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

推送到 `main` 即自动上线，不需要手动操作：

1. GitHub Actions 检出代码，执行 `npm ci` 与 `npm run build`
2. 通过 SSH 把 `web/dist/` 同步到服务器站点根目录
3. 构建或类型检查失败时不会覆盖线上文件，站点保持上一个可用版本

线上地址：<https://miyan.me>

服务器是 Nginx 静态托管，靠 `try_files $uri $uri/ /index.html` 把子路径回退到 `index.html`，交给前端路由处理。

## 约定

- 提交信息用 `feat:` / `fix:` / `docs:` / `chore:` 开头
- 范围变化时先改 `docs/需求.md` 的验收标准，再改代码
- 页面样式改动后跑一遍 `node web/scripts/check-classes.mjs`，确认用到的工具类都存在

## 说明

- 站点图标、头像等图片资源来自早期视觉稿，如需商用请替换为自有素材。
- `web/scripts/port-wenguo.mjs` 用于把静态 HTML 批量转成 JSX（早期迁移遗留），日常开发不需要它。
