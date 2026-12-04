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

```bash
cd web
npm install
npm run dev
```

打开 <http://localhost:5173>，用演示账号登录：

```
账号：miyan@example.com
密码：123456
```

其他命令（均在 `web/` 目录下）：

| 命令 | 作用 |
|---|---|
| `npm run dev` | 开发服务器 |
| `npm run typecheck` | 只做类型检查 |
| `npm run build` | 类型检查 + 打包到 `dist/` |
| `npm run port` | 从静态站原料批量生成页面（维护用） |

默认使用内置 mock 演示。联调账号功能时，先启动 `server/start-dev.ps1`，再在 `web/.env.development.local` 中设置 `VITE_USE_MOCK=false`，并将 `VITE_API_BASE` 留空，然后重启 Vite。Vite 会把 `/api` 转发给本地 Go 后端（默认 `127.0.0.1:8082`）。如果脚本显示了其他端口，在同一文件中设置 `API_PROXY_TARGET=http://127.0.0.1:实际端口`。

真实账号模式已接通注册、登录和当前账号查询。登录后刷新页面会向后端确认会话，退出时清理浏览器中的登录状态。个人中心可保存登录用户名和邮箱。设置页可同步主题、助手名称、错题收录和隐私偏好，并可修改密码和注销账号。学习记录仍保存在浏览器本地。

### 更新已有开发库

1. 在本地数据库客户端用迁移账号连接 `binarystudy_dev`，对已应用 000001 的库执行一次 [000002_account_settings.up.sql](server/migrations/000002_account_settings.up.sql)。新库按编号依次执行两份 up SQL。
2. 在 GoLand 打开 **Run → Edit Configurations**，选中 Go 后端配置，保留本机已有的 `MYSQL_DSN`、`JWT_SECRET` 和 `API_ADDR=127.0.0.1:8082`。如需保存 AI Key，在 **Environment variables** 增加 `AI_KEY_ENCRYPTION_KEY`，使用独立、固定的 Base64 编码 32 字节随机密钥。仅在本机保存这些值。点 **Apply → OK**，停止并重新运行后端。
3. 刷新前端后打开个人中心或设置。已有账号首次读取会收到默认设置。浏览器里旧的演示资料与偏好不会自动上传。

需要只读确认用户表下一个自增值时，在数据库客户端运行：

```sql
SELECT AUTO_INCREMENT FROM information_schema.TABLES
WHERE TABLE_SCHEMA = 'binarystudy_dev' AND TABLE_NAME = 'user';
```

## 已实现

- **题库**：8 道 408 真题，科目筛选、关键词搜索、答题状态标记
- **专项练习**：选中即判分、逐项解析、答题卡、上下题、收藏、AI 讲题
- **错题本**：自动收录、按题型/科目筛选、按题库/题型/时间排序、重做、移出
- **做题记录**：累计做题、平均正确率、逐题历史与相对时间
- **工作台**：今日题量、总正确率、待复习错题、四科掌握度、今日待办、作业提醒、班级打卡榜
- **番茄钟**：15/25/45 与自定义时长、暂停继续、今日专注统计
- **日历**：月网格、上/下月与今天、今日高亮
- **抽签 / 手账**：求签文、写学习日记
- **班级**：创建班级（生成邀请码）、凭邀请码申请加入
- **设置**：资料编辑、AI Key、主题切换、修改密码、退出与注销
- **外壳**：侧栏悬停展开、移动端抽屉、深浅主题、全局轻提示与弹窗

学习进度、错题、收藏、待办、日记、班级均持久化在本地，刷新不丢。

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
