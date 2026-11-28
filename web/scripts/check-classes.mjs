/**
 * 检查页面里用到的 Tailwind 类是否真的存在于编译后的 site-base.css。
 * 原因：site-base.css 是 purge 过的构建产物，只包含原站用过的类；
 * 我们新写的类如果不在里面，样式会静默失效（不报错、只是看着不对）。
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.cwd()
const CSS = fs.readFileSync(path.join(ROOT, 'src/styles/site-base.css'), 'utf8')
const PAGE_DIRS = [
  'src/pages/dashboard',
  'src/pages/practice',
  'src/pages/library',
  'src/pages/mistakes',
  'src/pages/records',
  'src/pages/focus',
  'src/pages/calendar',
  'src/pages/fortune',
  'src/pages/diary',
  'src/pages/classes',
  'src/pages/settings',
  'src/components',
]

function escapeClass(name) {
  let out = ''
  for (const ch of name) {
    out += /[a-zA-Z0-9_-]/.test(ch) ? ch : `\\${ch}`
  }
  return out
}

function exists(cls) {
  return CSS.includes(`.${escapeClass(cls)}`)
}

const files = []
for (const dir of PAGE_DIRS) {
  const abs = path.join(ROOT, dir)
  if (!fs.existsSync(abs)) continue
  const walk = (d) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, entry.name)
      if (entry.isDirectory()) walk(p)
      else if (entry.name.endsWith('.tsx')) files.push(p)
    }
  }
  walk(abs)
}

const missing = new Map()
for (const file of files) {
  const src = fs.readFileSync(file, 'utf8')
  const re = /className=(?:"([^"]*)"|\{`([^`]*)`\}|\{'([^']*)'\})/g
  let m
  while ((m = re.exec(src)) !== null) {
    const raw = m[1] ?? m[2] ?? m[3] ?? ''
    for (const token of raw.split(/\s+/)) {
      if (!token || token.includes('$') || token.includes('{')) continue
      if (!exists(token)) {
        if (!missing.has(token)) missing.set(token, new Set())
        missing.get(token).add(path.relative(ROOT, file))
      }
    }
  }
}

if (!missing.size) {
  console.log('✓ 所有工具类都能在编译产物里找到')
} else {
  console.log(`✗ 有 ${missing.size} 个类在 site-base.css 里找不到：\n`)
  for (const [cls, set] of [...missing].sort()) {
    console.log(`  ${cls.padEnd(28)} ${[...set].map((f) => path.basename(f)).join(', ')}`)
  }
}
