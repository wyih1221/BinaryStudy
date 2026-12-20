// 笔记正文渲染：Markdown + KaTeX（$行内$ / $$块级$$）+ 正文插图 ![说明](photo:id)
import { Marked } from 'marked'
import markedKatex from 'marked-katex-extension'
import hljs from 'highlight.js/lib/core'
import bash from 'highlight.js/lib/languages/bash'
import c from 'highlight.js/lib/languages/c'
import cpp from 'highlight.js/lib/languages/cpp'
import java from 'highlight.js/lib/languages/java'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import python from 'highlight.js/lib/languages/python'
import sql from 'highlight.js/lib/languages/sql'
import typescript from 'highlight.js/lib/languages/typescript'
import xml from 'highlight.js/lib/languages/xml'
import 'katex/dist/katex.min.css'
import type { Photo } from './diaryStore'
import { photoSrc } from './photoDb'
import { diaryPhotoAppearance } from './diaryPhotoAppearance'
import styles from './DiaryPage.module.css'

function escapeHtml(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

const marked = new Marked({ gfm: true, breaks: true })

for (const [name, language] of Object.entries({ bash, c, cpp, java, javascript, json, python, sql, typescript, xml })) {
  hljs.registerLanguage(name, language)
}

marked.use(markedKatex({ throwOnError: false, nonStandard: true }))
marked.use({
  extensions: [{
    name: 'diaryMark',
    level: 'inline',
    start(src) {
      return /(?<![=\\])==(?!=|\s)/.exec(src)?.index
    },
    tokenizer(src) {
      const match = /^==(?!=|\s)((?:\\[^\n]|[^=\\\n]|=(?!=))+?)(?<!\s)==(?!=)/.exec(src)
      if (match) return { type: 'diaryMark', raw: match[0], tokens: this.lexer.inlineTokens(match[1]) }
    },
    renderer(token) {
      if (!token.tokens) throw new Error('笔记高亮缺少行内 Markdown 标记')
      return `<mark>${this.parser.parseInline(token.tokens)}</mark>`
    },
  }],
  renderer: {
    code(token) {
      const language = token.lang?.trim().split(/\s+/, 1)[0]
      const text = token.text.replace(/\n$/, '')
      const code = language && hljs.getLanguage(language)
        ? hljs.highlight(text, { language, ignoreIllegals: true }).value
        : escapeHtml(text)
      // Keep line breaks and text intact for selection, clipboard and Turndown.
      const marker = `<span class="${styles.codeLine}" aria-hidden="true"></span>`
      const lines = code.split('\n')
      const label = language ? escapeHtml(language) : '纯文本'
      const languageClass = language ? ` class="language-${label}"` : ''
      return `<pre class="${styles.codeBlock}" data-language="${label}" style="--diary-line-digits:${String(lines.length).length}"><code${languageClass}>${marker}${lines.join(`\n${marker}`)}\n</code></pre>\n`
    },
    // 不执行正文里的原始 HTML，避免自己贴进来的片段把页面搞坏
    html(token) {
      return escapeHtml(token.text ?? token.raw)
    },
    link(token) {
      const href = token.href ?? ''
      const text = this.parser.parseInline(token.tokens)
      if (!/^(https?:\/\/|mailto:|\/|#)/i.test(href)) return text
      return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${text}</a>`
    },
  },
})

/** 正文里已经插入的照片 id */
export function photoTokenIds(body: string): Set<string> {
  const ids = new Set<string>()
  for (const match of body.matchAll(/\(photo:([\w-]+)\)/g)) ids.add(match[1])
  return ids
}

export function photoInsertion(text: string, before: string, after: string) {
  const previous = before && !/\s$/.test(before) ? marked.lexer(before).at(-1) : undefined
  const next = after && !/^\s/.test(after) ? marked.lexer(after)[0] : undefined
  const lead = previous ? (previous.type === 'paragraph' ? ' ' : '\n\n') : ''
  const tail = next ? (next.type === 'paragraph' ? ' ' : '\n\n') : ''
  return lead + text + tail
}
function normalizeMermaidFences(body: string): string {
  return body.replace(
    /^[ \t]*'''(mermaid[^\r\n]*)\r?\n([\s\S]*?)^[ \t]*'''[ \t]*$/gim,
    (_full, info: string, content: string) => `\`\`\`${info}\n${content}\`\`\``,
  )
}

export function renderDiary(body: string, photos: Photo[] = []): string {
  if (!body.trim()) return ''
  const html = marked.parse(normalizeMermaidFences(body), { async: false }) as string
  return resolvePhotos(html, photos)
}

function resolvePhotos(html: string, photos: Photo[]): string {
  return html.replace(/<img\b[^>]*?src="photo:([\w-]+)"[^>]*>/g, (tag, id: string) => {
    const photo = photos.find((item) => item.id === id)
    const src = photo ? photoSrc(photo) : undefined
    const alt = tag.match(/alt="([^"]*)"/)?.[1] ?? ''
    const metadata = `data-diary-photo="${id}" data-diary-alt="${alt}"`
    if (!src) return `<span class="bh-md-photo-missing" ${metadata}>图片已删除</span>`
    const width = Math.min(100, Math.max(10, photo?.width ?? 100))
    const ratio = photo?.ratio && Number.isFinite(photo.ratio) ? Math.min(5, Math.max(0.05, photo.ratio)) : 0
    // 用宽高比而不是固定像素高度，卡片变宽变窄时都不会被拉伸
    const fixed = ratio ? `;aspect-ratio:${(1 / ratio).toFixed(4)};height:auto;object-fit:fill` : ''
    const { imageCss, outline } = diaryPhotoAppearance(photo?.style)
    const image = `<img src="${escapeHtml(src)}" alt="${alt}" ${metadata} style="${escapeHtml(`width:${outline ? 100 : width}%${fixed};${imageCss}`)}" loading="lazy" />`
    return outline
      ? `<span class="${styles.photoFrame}" style="${escapeHtml(`width:${width}%;--diary-photo-outline:${outline}`)}">${image}</span>`
      : image
  })
}

export function renderDiaryBlocks(body: string, photos: Photo[]) {
  const normalized = normalizeMermaidFences(body)
  const tokens = marked.lexer(normalized)
  // If the lexer normalized the source, editing the entire source is safer than
  // trying to apply a token's offsets to the original text.
  if (tokens.map((token) => token.raw).join('') !== body) {
    return [{ start: 0, end: body.length, html: renderDiary(body, photos) }]
  }

  let offset = 0
  return tokens.flatMap((token) => {
    const start = offset
    offset += token.raw.length
    if (token.type === 'space' || token.type === 'def') return []
    const end = start + token.raw.replace(/\n+$/, '').length
    const html = resolvePhotos(marked.parser([token]), photos)
    return html ? [{ start, end, html }] : []
  })
}
