# BinaryStudy 项目协作提示词

## 项目优化任务

用户要求按清单实施、继续项目优化或推进 Agent 路线时，先读根目录 [项目优化清单](项目优化清单.md) 开头的接手说明与五阶段顺序。对照实际代码、Git 和 [测试记录](docs/测试.md) 判断进度。用户指定的范围优先。未指定编号时按路线自主选下一项，复现、实现、验证并更新清单。提交和推送遵循本文件约定。

## 前端风格

新增或修改前端界面时，遵循本节准则。

- **字号与层级**。全站界面最多使用 5 种字号。页面标题、区块标题、正文、辅助文字和控件文字按用途复用现有字号，同一层级、同一用途的内容使用相同字号。
- **布局与对齐**。同类页面使用统一的内容宽度、页边距和区块间距，同类组件使用统一的内边距。同一断点下，标题、工具栏和主体内容按同一边界对齐，避免因内容长短或状态切换而偏移。
- **同类页面参照**。新增或调整列表、详情、设置等页面时，先找一个现有的同类页面，沿用它的布局和组件。若同类页面已有多套做法，先确定哪一套作为基准。
- **双子星按钮**。操作按钮统一复用 `web/src/styles/site-base.css` 的双子星样式。主要操作用 `.bh-btn.bh-btn-grape`，次要操作用 `.bh-btn.bh-btn-ghost`。保留现有 `::before` 底板的悬停和按压动效。红色按钮样式待用户指定。
- **搜索框**。复用 `web/src/components/SearchInput.tsx` 的 `SearchInput`。外框是 `.v41-tb-search`，搜索图标是 `.v41-tb-ico`，输入区是 `.v41-tb-input`，清空按钮是 `.v41-tb-clear`，样式定义在 `web/src/styles/site-base.css`。题库用 `LibraryFilterPanel.module.css` 的 `.searchWrap` 和 `.searchInput` 控制外部布局与宽度。
- **普通输入框**。复用 `web/src/styles/text-input.css` 的 `.bs-text-input`。现有输入类 `.bh-input`、`.bh-textarea` 和 `.v41-input` 共享该样式。使用 10px 圆角和浅灰底，悬停与聚焦时用淡蓝色扩散阴影，普通态边框透明，校验错误用 `aria-invalid='true'` 标记。
- **下拉选择器**。单选复用 `web/src/components/DropdownSelect.tsx` 的 `DropdownSelect`。单选与多选共用 `DropdownSelect.module.css` 的 `.comboBtn`（触发器与展开态）、`.comboPlaceholder`（占位文字）、`.comboMenu`（选项面板）和 `.comboOpt`（选项）。题库多选的定位由 `LibraryFilterPanel.module.css` 的 `.popAnchor` 和 `.comboMenu` 控制。
- **分段切换控件**。复用 `web/src/components/SegmentedSlider.tsx` 的 `SegmentedSlider`，使用 `variant="gray"`。对应 `SegmentedSlider.css` 的 `.seg-track`（轨道）、`.seg-track > button`（选项）与 `.seg-pill`（滑动选中底板）。最多用于 5 个选项，超过 5 个时使用其他选择控件。
- **复选框与单选框**。使用原生选择控件，统一复用 `web/src/styles/choice-input.css` 的 `input:is([type='checkbox']:not([role='switch']), [type='radio'])`。复选框为圆角方形，单选框通过 `input[type='radio']` 使用圆形。两者均保留蓝底白色勾选、按压动效和键盘焦点样式。
- **标题下文案**。页面标题和区块标题下不加用于解释或介绍功能的小字。把精力放在UI设计和交互体验上，而不是文字。
- **卡片**。基础样式复用 `web/src/styles/site-base.css` 的 `.v3-card`。内边距、圆角与投影复用 `web/src/pages/dashboard/DashboardPage.module.css` 的 `.panelCard`，标题区域和文字分别复用同文件的 `.panelHeader` 和 `.panelHeader h2`。
- **滚动渐显**。在页面内容区选取随滚动进入视口、适合独立入场的卡片，复用 `web/src/lib/useReveal.ts` 的 `useReveal` 和 `web/src/styles/site-base.css` 的 `.bh-reveal`、`.bh-reveal.is-in`。嵌套卡片可用 `data-reveal="item"` 标记，一组卡片逐个入场可在容器上用 `data-reveal="split"`。固定导航和需要即时操作的控件保持直接可见，可用 `data-reveal="off"` 跳过。遵循系统的减弱动效设置。
- **滚动条**。统一复用 `web/src/styles/global.css` 的 `::-webkit-scrollbar`、`::-webkit-scrollbar-track`、`::-webkit-scrollbar-thumb` 与 `::-webkit-scrollbar-thumb:hover`。宽高 `8px`，轨道透明，滑块用 `var(--grape-soft2)` 和 `9999px` 圆角，悬停用 `var(--grape)`。保留同文件的 `scrollbar-width: thin` 和 `scrollbar-color` 兼容规则。

## PM

- 仅当我在当前任务中主动明确要求使用 `PM` 时才启用。未明确要求时，按普通任务流程处理。
- 先新建一个独立的 HTML 候选页（放 `design/`），把内容做成 5 ~ 10 版并排摆出来，等我挑定一版后再落进 `web/src`，不要直接改正式页面。
- 候选稿先去组件库或 GitHub 找贴合当前风格的现成实现来改（Base UI、shadcn/ui、beautifului.dev、beui.dev、rareui.com、transitions.dev 等），不要纯手写样式。
- `PM` 生成的候选稿直接交给我挑选，无需助手验收。选定后落地到正式页面的改动按下方规则验收。

## YP

- 仅当我在当前任务中主动明确使用 `YP` 时才启用。启用后该次消息无需验收、无需 push。未明确使用时按常规流程处理，之前启用过也不自动沿用。

## Y

- 仅当我在当前消息中明确使用 `Y` 时启用。该次消息无需验收，提交和推送照常执行。后续消息需再次明确使用 `Y` 才会启用。

## H

- 仅当我在当前消息中明确使用 `H` 时启用。仅回答当前问题，不修改文件或执行实施操作。

## T

- 仅当我在当前消息中明确使用 `T` 时启用。该次消息只需给出简略得当的提示词，不修改代码、不执行验收、不提交推送。后续消息需再次明确使用 `T` 才会启用。
- 提示词只描述目标页面/范围与需求结果，不指定具体的库、钩子、API 或代码实现方式（除非我明确指定）。
- 若我在同一次讨论中补充新要求并继续使用 `T`，提示词只写本次新增或调整的要求，不重复前文已输出的内容。

## F

- 仅当我在当前消息中明确使用 `F` 时启用。未明确使用时按常规流程处理，后续消息需再次明确使用 `F` 才会启用。
- 新增或调整界面与交互时，优先直接复用项目内已有的设计令牌、全局基础类（如按钮、表单、弹窗、徽章、卡片、字号与间距变量）以及同类型页面的成熟组件和 CSS 模块，不另起一套新样式或重复造轮子。
- 动手前先检索 `web/src` 中同类功能或相近视觉元素的现有实现，确认配色、圆角、阴影、交互状态与响应式断点保持一致；确无现成样式可复用时，再基于既有变量做最小增量补充。

## 界面改动的验收

- 每次改动页面、布局或交互后，在本地浏览器打开每个受影响的页面，实际操作新入口和关键交互。桌面宽度和约 390 px 的手机宽度都要检查。
- 看页面或截图，核对按钮居中、间距、对齐、文字截断、固定顶栏遮挡，以及窄屏横向溢出。发现问题后先修，再打开页面复查。仅通过类型检查或构建时，验收状态写为「待浏览器复查」。
- 检查长列表时使用足以翻页的数据。官方题库、自建题库、错题本和做题记录每页 15 项，非试卷练习的答题卡每页 30 题。验证上一页、下一页、跳页、首尾边界和空列表，筛选后回到第一页。
- 试卷作答页和结果页的答题卡按分节展示全卷题号，空间不足时卡内滚动。验收使用超过 30 题的试卷，检查跨分节跳题、首尾题号、结果页随阅卷滚动高亮，以及手机端打开答题卡、选题跳转和关闭。
- 本地浏览器测试与验收统一使用测试账号（用户名：`text`，密码：`password`），避免污染保留账号；需要隔离或大量写数据时可使用临时测试数据。把检查环境、覆盖场景和发现写入 `docs/测试.md`。
- Chrome 验收结束后，关闭为本次验收新开的标签页，保留用户原先打开的页面。

## 本地数据库迁移

- 项目数据库有更新且本地开发库需要手动执行迁移时，助手应主动给出可直接粘贴到 `mysql>` 的完整 `source` 命令，写明目标数据库与迁移文件的绝对路径。需要执行多份迁移时，按编号顺序逐条给出。
- 给出 `source` 命令前，先给出以下 PowerShell 登录命令，并说明在本机输入 MySQL 的 `root` 密码，看到 `mysql>` 后再执行迁移。

  ```powershell
  mysql --host=127.0.0.1 --port=3306 --user=root --password --database=binarystudy_dev
  ```

## 提交与推送

- 每次完成修改并通过相关验证后，将本次任务相关改动直接提交到 `main`，并执行 `git push origin main`，确认推送成功。
