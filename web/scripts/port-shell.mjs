/**
 * 从 wenguo/html/calendar.html 的侧边栏里提取导航项（含图标的原始 SVG），
 * 生成 src/components/AppShell/navData.ts。
 *
 * 之所以脚本提取而不手抄：10 个导航项的 svg 路径很长，手抄必错。
 * 用法：node scripts/port-shell.mjs
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(process.cwd())
const SRC = path.join(ROOT, '../wenguo/html/calendar.html')
const OUT = path.join(ROOT, 'src/components/AppShell/navData.ts')

const html = fs.readFileSync(SRC, 'utf8')

const asideStart = html.indexOf('<aside')
const asideEnd = html.indexOf('</aside>')
const aside = html.slice(asideStart, asideEnd)

const anchorRe = /<a class="v41-nav-item([^"]*)"\s+href="([^"]+)">([\s\S]*?)<\/a>/g
const items = []
let m
while ((m = anchorRe.exec(aside)) !== null) {
  const body = m[3]
  const labelMatch = body.match(/<span class="flex-1">([\s\S]*?)<\/span>/)
  const svgMatch = body.match(/<svg[\s\S]*?<\/svg>/)
  if (!labelMatch || !svgMatch) continue

  let href = m[2].replace(/\.html(\?.*)?$/, '$1')
  if (href.startsWith('index')) href = 'landing'
  if (!href.startsWith('/')) href = `/${href}`

  items.push({
    label: href === '/practice' ? '刷题' : labelMatch[1].trim(),
    href,
    icon: svgMatch[0].replace(/\s+/g, ' ').replace(/>\s+</g, '><').trim(),
  })
}

// 前 6 项属于「学习」，其余属于「小工具」
const LEARNING_COUNT = 6
const learning = items.slice(0, LEARNING_COUNT)
const tools = items.slice(LEARNING_COUNT)

const practiceIndex = learning.findIndex((item) => item.href === '/practice')
if (practiceIndex >= 0 && learning.some((item) => item.href === '/classes')) {
  const [practice] = learning.splice(practiceIndex, 1)
  learning.splice(learning.findIndex((item) => item.href === '/classes'), 0, practice)
}

const libraryIndex = learning.findIndex((item) => item.href === '/library')
learning.splice(libraryIndex < 0 ? learning.length : libraryIndex + 1, 0, {
  label: '智能助手',
  href: '/assistant',
  icon: '<svg><path d="M7.9 20.5 2 22l1.5-5.9a10 10 0 1 1 4.4 4.4Z"/><path d="M8 12h.01M12 12h.01M16 12h.01"/></svg>',
})

/**
 * 原站漏掉的入口：focus.html 自己的侧边栏里都没有「番茄钟」，
 * 只能从题库页的「专注模式刷题」按钮进入。这里补进小工具组，放在「日历」之后。
 * 图标沿用站内 lucide-timer，class 与其它导航项一致（size-[18px] shrink-0）。
 */
const EXTRA_TOOLS = [
  {
    afterHref: '/calendar',
    item: {
      label: '番茄钟',
      href: '/focus',
      icon: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-timer size-[18px] shrink-0" aria-hidden="true"><path d="M10 2h4m-2 11 3-3"></path><circle cx="12" cy="13" r="9"></circle></svg>',
    },
  },
]

const scheduleIndex = tools.findIndex((item) => item.href === '/schedule')
tools.splice(scheduleIndex < 0 ? tools.length : scheduleIndex, 0, {
  label: '思维导图',
  href: '/mind-map',
  icon: '<svg><rect x="9" y="2" width="6" height="5" rx="1"/><path d="M12 7v5m-7 5v-5h14v5"/><rect x="2" y="17" width="6" height="5" rx="1"/><rect x="16" y="17" width="6" height="5" rx="1"/></svg>',
})

for (const { afterHref, item } of EXTRA_TOOLS) {
  if (items.some((i) => i.href === item.href)) continue
  const at = tools.findIndex((i) => i.href === afterHref)
  tools.splice(at < 0 ? tools.length : at + 1, 0, item)
}

const render = (list) =>
  list
    .map(
      (i) =>
        `  { label: ${JSON.stringify(i.label)}, href: ${JSON.stringify(
          i.href,
        )}, icon: ${JSON.stringify(i.icon)} },`,
    )
    .join('\n')

const code = `/* 由 scripts/port-shell.mjs 从 wenguo/html/calendar.html 提取，请勿手改 */
export interface NavItem {
  label: string
  href: string
  icon: string
}

export const learningNav: NavItem[] = [
${render(learning)}
]

export const toolNav: NavItem[] = [
${render(tools)}
]
`

fs.mkdirSync(path.dirname(OUT), { recursive: true })
fs.writeFileSync(OUT, code, 'utf8')
console.log(`已生成 ${items.length} 个导航项：学习 ${learning.length} / 小工具 ${tools.length}`)
