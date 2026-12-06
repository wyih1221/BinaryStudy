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

export const startsWithDiaryPhoto = /^!\[[^\]\n]*\]\(photo:[\w-]+\)/
export const endsWithDiaryPhoto = /!\[[^\]\n]*\]\(photo:[\w-]+\)[ \t]*$/

export function joinAdjacentPhotoLines(body: string): string {
  const tokens = marked.lexer(body)
  if (tokens.map((token) => token.raw).join('') !== body) return body
  let afterPhoto = false
  return tokens.reduce((result, token) => {
    if (token.type === 'space') return result + token.raw
    if (token.type !== 'paragraph') {
      afterPhoto = false
      return result + token.raw
    }
    const prefix = afterPhoto && startsWithDiaryPhoto.test(token.raw) ? result.trimEnd() + ' ' : result
    let previousLineWasPhoto = false
    const paragraph = token.raw.split('\n').map((line, index) => {
      const separator = index === 0 ? '' : previousLineWasPhoto && startsWithDiaryPhoto.test(line) ? ' ' : '\n'
      previousLineWasPhoto = endsWithDiaryPhoto.test(line)
      return separator + line
    }).join('')
    afterPhoto = endsWithDiaryPhoto.test(token.raw.trimEnd())
    return prefix + paragraph
  }, '')
}

export function renderDiary(body: string, photos: Photo[] = []): string {
  if (!body.trim()) return ''
  const html = marked.parse(joinAdjacentPhotoLines(body), { async: false }) as string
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
    const height = photo?.height && Number.isFinite(photo.height) ? `;height:${Math.min(1200, Math.max(24, photo.height))}px;object-fit:fill` : ''
    return `<img src="${escapeHtml(src)}" alt="${alt}" ${metadata} style="width:${width}%${height}" loading="lazy" />`
  })
}

export function renderDiaryBlocks(body: string, photos: Photo[]) {
  const tokens = marked.lexer(body)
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
