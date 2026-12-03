/**
 * 把 wenguo/html/*.html 的正文批量转成 React 组件。
 * 只做机械转换（class→className、style 字符串→对象、空元素自闭合、属性驼峰），
 * 不改结构、不改文案 —— 视觉由原 CSS 保证一致。
 *
 * 用法：node scripts/port-wenguo.mjs
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(process.cwd())
const SRC = path.join(ROOT, '../wenguo/html')
const OUT = path.join(ROOT, 'src/pages/ported')

const SHELL_PAGES = [
  'dashboard',
  'library',
  'classes',
  'practice',
  'mistakes',
  'records',
  'calendar',
  'focus',
  'fortune',
  'diary',
  'schedule',
  'settings',
  'demo',
]

/** 这些页面已经用 React 状态重写，不再由脚本生成 */
const OVERRIDDEN = new Set(['practice', 'library', 'mistakes', 'records', 'focus', 'calendar', 'dashboard', 'fortune', 'diary', 'classes', 'settings'])

const BODY_PAGES = [
  'index',
  'forgot-password',
  'terms',
  'privacy',
  'admin',
  'ai-usage',
  'content',
  'events',
  'reports',
  'users',
]

/** 路由名 */
function routeOf(name) {
  if (name === 'index') return 'landing'
  if (name === 'forgot-password') return 'forgot'
  return name
}

function componentOf(name) {
  const pascal = name
    .split(/[-_]/)
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
    .join('')
  return `${pascal}Page`
}

const VOID_TAGS = [
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]

const ATTR_MAP = {
  'stroke-width': 'strokeWidth',
  'stroke-linecap': 'strokeLinecap',
  'stroke-linejoin': 'strokeLinejoin',
  'stroke-dasharray': 'strokeDasharray',
  'stroke-opacity': 'strokeOpacity',
  'fill-rule': 'fillRule',
  'clip-rule': 'clipRule',
  'clip-path': 'clipPath',
  'text-anchor': 'textAnchor',
  'font-family': 'fontFamily',
  'font-size': 'fontSize',
  'font-weight': 'fontWeight',
  'letter-spacing': 'letterSpacing',
  'stop-color': 'stopColor',
  'stop-opacity': 'stopOpacity',
  autocomplete: 'autoComplete',
  inputmode: 'inputMode',
  tabindex: 'tabIndex',
  readonly: 'readOnly',
  maxlength: 'maxLength',
  minlength: 'minLength',
  colspan: 'colSpan',
  rowspan: 'rowSpan',
  autofocus: 'autoFocus',
  novalidate: 'noValidate',
  contenteditable: 'contentEditable',
  spellcheck: 'spellCheck',
  enctype: 'encType',
  srcset: 'srcSet',
  crossorigin: 'crossOrigin',
  'xlink:href': 'xlinkHref',
}


function styleToObject(css) {
  const parts = css
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((decl) => {
      const idx = decl.indexOf(':')
      if (idx < 0) return null
      const key = decl.slice(0, idx).trim()
      let value = decl.slice(idx + 1).trim()
      // 原站是滚动进视口才淡入，静态化后这些元素会一直停在透明度 0，直接恢复可见
      if (key === 'opacity' && Number(value) === 0) value = '1'
      if (key === 'transform' && /translate|scale|rotate/.test(value)) value = 'none'
      const camel = key.startsWith('--')
        ? key
        : key.replace(/-([a-z])/g, (_, c) => c.toUpperCase())
      return `${JSON.stringify(camel)}: ${JSON.stringify(value)}`
    })
    .filter(Boolean)
  return ` style={{ ${parts.join(', ')} }}`
}

function rewriteHref(html) {
  return html
    .replace(/href="\.\.\/images\/([^"]+)"/g, 'href="/images/$1"')
    .replace(/href="(?!https?:|#|\/|javascript:|mailto:)([a-z0-9-]+)\.html(\?[^"]*)?"/g, (_, name, q = '') => {
      return `href="/${routeOf(name)}${q}"`
    })
}

function toJsx(html) {
  let s = html

  // 去注释
  s = s.replace(/<!--[\s\S]*?-->/g, '')
  // 去脚本
  s = s.replace(/<script\b[\s\S]*?<\/script>/gi, '')
  // 资源路径
  s = s.replace(/\.\.\/images\//g, '/images/')

  // style 字符串 → 对象（先于 class 转换，避免互相影响）
  s = s.replace(/\sstyle="([^"]*)"/g, (_, css) => styleToObject(css))

  // class / for
  s = s.replace(/\sclass="/g, ' className="')
  s = s.replace(/\sfor="/g, ' htmlFor="')

  // 驼峰属性
  for (const [from, to] of Object.entries(ATTR_MAP)) {
    s = s.replace(new RegExp(`\\s${from.replace(/[-:]/g, '\\$&')}=`, 'g'), ` ${to}=`)
  }

  // 布尔属性：attr="" → 只保留属性名（ATTR_MAP 之后执行，兼容驼峰写法）
  const BOOLEAN_CAMEL = [
    'disabled',
    'checked',
    'selected',
    'required',
    'multiple',
    'readOnly',
    'hidden',
    'autoFocus',
    'open',
    'noValidate',
  ]
  for (const attr of BOOLEAN_CAMEL) {
    s = s.replace(new RegExp(`\\s${attr}=""`, 'g'), ` ${attr}`)
  }

  // tabIndex 必须是数字
  s = s.replace(/\stabIndex="(-?\d+)"/g, ' tabIndex={$1}')

  // 数值属性也要写成表达式
  for (const attr of ['maxLength', 'minLength', 'rows', 'cols', 'size', 'colSpan', 'rowSpan']) {
    s = s.replace(new RegExp(`\\s${attr}="(\\d+)"`, 'g'), ` ${attr}={$1}`)
  }

  // 空元素自闭合
  const voidRe = new RegExp(`<(${VOID_TAGS.join('|')})\\b([^>]*?)(/?)>`, 'gi')
  s = s.replace(voidRe, (match, tag, attrs, slash) => {
    if (slash) return match
    return `<${tag}${attrs}/>`
  })

  // 链接改路由
  s = rewriteHref(s)

  // 文本里的 { } 转义（JSX 会把它们当表达式）
  // 只处理标签之外的部分
  s = s
    .split(/(<[^>]*>)/g)
    .map((chunk) => {
      if (chunk.startsWith('<')) return chunk
      return chunk.replace(/\{/g, "{'{'}").replace(/\}/g, "{'}'}")
    })
    .join('')

  return s.trim()
}

function extract(html, name) {
  if (SHELL_PAGES.includes(name)) {
    const start = html.indexOf('<main')
    const end = html.lastIndexOf('</main>')
    if (start < 0 || end < 0) throw new Error(`${name}: 找不到 main`)
    return html.slice(start, end + '</main>'.length)
  }
  const bodyOpen = html.indexOf('>', html.indexOf('<body'))
  const bodyClose = html.lastIndexOf('</body>')
  return html.slice(bodyOpen + 1, bodyClose)
}

function indent(text) {
  return text
    .split('\n')
    .map((l) => (l.trim() ? `      ${l.trim()}` : ''))
    .join('\n')
}

function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const all = [...SHELL_PAGES, ...BODY_PAGES].filter((n) => !OVERRIDDEN.has(n))
  const manifest = []

  for (const name of all) {
    const file = path.join(SRC, `${name}.html`)
    if (!fs.existsSync(file)) {
      console.warn(`跳过不存在的页面：${name}`)
      continue
    }
    const html = fs.readFileSync(file, 'utf8')
    const raw = extract(html, name)
    const jsx = name === 'schedule'
      ? toJsx(raw).replace(/(<h1\b[^>]*>)<svg\b[\s\S]*?<\/svg>/, '$1<PageTitleIcon route="/schedule" />')
      : toJsx(raw)
    const comp = componentOf(name)
    const route = routeOf(name)
    const shell = SHELL_PAGES.includes(name)

    const inner = shell
      ? indent(jsx)
      : `<>\n${indent(jsx)}\n      </>`

    const titleIconImport = name === 'schedule'
      ? "import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'\n\n"
      : ''
    const code = `/* 由 scripts/port-wenguo.mjs 从 wenguo/html/${name}.html 转换而来，请勿手改结构 */
${titleIconImport}export function ${comp}() {
  return (
${inner}
  )
}
`
    fs.writeFileSync(path.join(OUT, `${comp}.tsx`), code, 'utf8')
    manifest.push({ name, comp, route, shell })
    console.log(`✓ ${name.padEnd(18)} → ${comp}.tsx  (${route})`)
  }

  const barrel = manifest
    .map((m) => `export { ${m.comp} } from './${m.comp}'`)
    .join('\n')
  fs.writeFileSync(path.join(OUT, 'index.ts'), `${barrel}\n`, 'utf8')

  fs.writeFileSync(
    path.join(OUT, 'routes.ts'),
    `export interface PortedRoute {\n  route: string\n  component: string\n  shell: boolean\n}\n\nexport const portedRoutes: PortedRoute[] = ${JSON.stringify(
      manifest.map(({ route, comp, shell }) => ({ route, component: comp, shell })),
      null,
      2,
    )}\n`,
    'utf8',
  )

  console.log(`\n共生成 ${manifest.length} 个页面组件`)
}

main()
