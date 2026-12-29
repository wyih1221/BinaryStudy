# 二进制书房 · BinaryStudy

面向计算机考研 408 的学习系统，覆盖数据结构、计算机组成原理、操作系统和计算机网络。 [线上站点](https://miyan.me)

软件全称：**基于 Agent 的多功能计算机刷题系统**（产品名：**二进制书房**）。

- **刷题与复习** · 历年真题、自建题库、个人组卷、错题本、做题记录和学习统计。
- **班级学习** · 入班申请与邀请、发布作业或考试、在线提交和批改。
- **学习工具** · 笔记、课程表、日历、番茄钟和思维导图。
- **智能助手（本地开发）** · 使用自行接入的 OpenAI 兼容模型对话，根据当天的做题和专注记录生成笔记。

## 技术栈

| 层 | 技术 | 用途 |
| --- | --- | --- |
| 前端 | React 18、TypeScript 5、Vite 5、React Router 6 | 页面、交互、路由和构建 |
| 前端状态与组件 | TanStack Query、Zustand、Base UI、CSS Modules | 服务端数据缓存、客户端状态和界面组件 |
| 学习工具 | ECharts、FullCalendar、Marked、KaTeX | 学习统计图表、日历、Markdown 笔记和数学公式 |
| 后端 | Go 1.27.4、Gin、REST API | 账号、题库、练习、班级和笔记业务 |
| 数据库 | MySQL 8.0、`database/sql`、`go-sql-driver/mysql`、golang-migrate | 数据存储、SQL 查询和数据库迁移 |
| 认证与加密 | JWT、Argon2id、AES-256-GCM | 登录会话、密码哈希和 AI API Key 加密 |
| 智能助手 | Python 3.11、FastAPI、Uvicorn、LangGraph、OpenAI 兼容模型 | Agent 服务、工具调用和笔记生成 |
| 部署 | GitHub Actions、Nginx、systemd | 自动构建发布、静态托管、API 反向代理和服务管理 |

浏览器通过 REST API 访问 Go 后端，由后端处理鉴权和 MySQL 数据读写。启用智能助手时，Go 后端读取当前用户的学习统计，调用本地 Agent 生成内容，再将笔记保存到 MySQL。 [架构与接口设计](docs/设计.md)

## 本地运行（Windows）

在 VS Code 中打开项目根目录 `E:\code\BinaryStudy`。本地需要 Node.js 20、Go 1.27.4 和 MySQL 8.0。运行助手时还需要 Python 3.11。首次配置数据库时先完成[数据库迁移](#数据库迁移)，并准备能读写 `binarystudy_dev` 的 MySQL 用户 `binarystudy_app`。

以下命令在各自的 PowerShell 终端中执行。已经运行的服务可以继续使用。

### 1. 启动 Python Agent

此步骤适用于包含 `agent/` 的本地开发版本。

```powershell
Set-Location E:\code\BinaryStudy\agent
.\start-dev.ps1
```

首次启动会创建虚拟环境并安装依赖。看到 `Uvicorn running on http://127.0.0.1:8000` 或 `BinaryStudy Agent is already running` 后继续下一步。

### 2. 启动 Go 后端

```powershell
Set-Location E:\code\BinaryStudy\server
.\start-dev.ps1 -EnableAssistant
```

按提示输入 MySQL 用户 `binarystudy_app` 的密码。日常只用刷题等功能时，运行 `.\start-dev.ps1` 即可。脚本从 `8082` 开始寻找空闲端口，请记下启动时打印的实际端口。打开终端提示的 `/api/ready` 地址，看到响应中的 `data.status` 为 `ready` 即连接成功。

### 3. 启动前端

**日常启动只需在 PowerShell 执行这两行。** 如果 VS Code 已经启动了 Vite，可以直接打开[本地前端](http://localhost:5173/)。

```powershell
Set-Location E:\code\BinaryStudy\web
npm run dev
```

**首次配置真实后端**。在 VS Code 中打开或创建 `web/.env.development.local`，将下面两行作为文件内容保存。这个代码块使用 `.env` 文件格式。如果 Go 打印了其他端口，将 `8082` 改成实际端口。修改配置后重启 Vite。

```dotenv
VITE_USE_MOCK=false
API_PROXY_TARGET=http://127.0.0.1:8082
```

**首次安装或锁文件更新后**。进入 `web/` 后，先执行下面的安装命令，再执行上面的 `npm run dev`。

```powershell
npm ci
```

首次使用助手，在「设置 → AI 服务 → 新增模型」填写服务商的接口地址、模型标识和 API Key，可在保存前测试连接，再到助手页试一句「总结我今天的学习，写成一篇浅蓝色笔记」。启用助手的 Go 启动脚本会保留本地加密密钥，重启后可以继续使用已保存的 API Key。如果重新回到登录页，重新登录即可。 [本地设置页](http://localhost:5173/settings)

### 仅预览前端

未设置 `VITE_USE_MOCK=false` 时，前端使用浏览器内的演示数据。可以直接在 `web/` 运行 `npm run dev`，用演示账号 `miyan@example.com` 和密码 `123456` 登录。

## 数据库迁移

迁移按编号维护。首次建库或更新已有开发库时，在项目根目录使用已安装的 `golang-migrate` 应用当前全部迁移。将示例中的密码占位符换成本机 MySQL 管理账号的实际密码。 [迁移目录](server/migrations)

```powershell
migrate -path E:/code/BinaryStudy/server/migrations -database "mysql://root:你的密码@tcp(127.0.0.1:3306)/binarystudy_dev" up
```

历年真题的题干、选项和解析按题号存放在 [Markdown 题库](server/exambank/questions)，随 Go API 一起构建。每个文件依次包含 `## 题干`、`## A` 至 `## D` 和 `## 解析`。正文可以使用 Markdown 表格、列表、围栏代码块、`$...$` 行内公式及独立行的 `$$...$$` 块公式。

配图放进同题号目录，Markdown 使用相对路径，例如 `exam-2009-04/stem-1.svg`。`go test ./exambank` 检查题号范围、引用归属和图片格式。数据库迁移继续初始化题号、判分、难度和知识点。改正文或配图后重新构建 API 即可。

## 项目结构与开发命令

| 目录 | 职责 | 常用命令 |
| --- | --- | --- |
| [web/](web) | React、TypeScript、Vite 前端 | `npm run dev`、`npm run typecheck`、`npm run build` |
| [server/](server) | Go、Gin 与 MySQL 后端 | `go test ./...` |
| `agent/` | Python、FastAPI 与 LangGraph 本地助手 | `.\start-dev.ps1` |
| [docs/](docs) | 需求、架构、测试记录与复盘 | |

在对应目录运行命令。前端构建产物位于 `web/dist/`。

## 部署

推送到 `main` 后，GitHub Actions 构建前端和 Go API、同步产物、执行数据库迁移并重启 Go 服务。Python Agent 目前按本地流程启动。 [部署工作流](.github/workflows/deploy.yml)

## 项目文档

- [需求](docs/需求.md) · 功能范围与验收标准。
- [设计](docs/设计.md) · 技术选型、架构、数据模型和接口。
- [测试](docs/测试.md) · 用例与执行记录。
- [复盘](docs/复盘.md) · 迭代记录。
- [协作约定](AGENTS.md) · 修改、验收、提交与推送流程。

站点图标和头像来自早期视觉稿，商用前需替换为自有素材。
