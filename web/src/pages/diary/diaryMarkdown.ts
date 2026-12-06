// 手账正文渲染：Markdown + KaTeX（$行内$ / $$块级$$）+ 正文插图 ![说明](photo:id)
import { Marked } from 'marked'
import markedKatex from 'marked-katex-extension'
import 'katex/dist/katex.min.css'
import type { Photo } from './diaryStore'
import { photoSrc } from './photoDb'

function escapeHtml(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

const marked = new Marked({ gfm: true, breaks: true })

marked.use(markedKatex({ throwOnError: false, nonStandard: true }))
marked.use({
  renderer: {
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

export function renderDiary(body: string, photos: Photo[] = []): string {
  if (!body.trim()) return ''
  const html = marked.parse(body, { async: false }) as string
  return html.replace(/<img\b[^>]*?src="photo:([\w-]+)"[^>]*>/g, (tag, id: string) => {
    const photo = photos.find((item) => item.id === id)
    const src = photo ? photoSrc(photo) : undefined
    if (!src) return '<span class="bh-md-photo-missing">图片已删除</span>'
    const alt = (tag.match(/alt="([^"]*)"/)?.[1] ?? '').replace(/"/g, '&quot;')
    const width = Math.min(100, Math.max(20, photo?.width ?? 100))
    return `<img src="${src}" alt="${alt}" style="width:${width}%" loading="lazy" />`
  })
}
