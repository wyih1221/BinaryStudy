import type { MindMapSummary } from '../../api/mindmap'

export function mindMapCharacterWidth(character: string) {
  return /[\p{Script=Han}\p{Extended_Pictographic}\u3000-\u30ff\uff01-\uff60]/u.test(character) ? 2 : 1
}

export function shortenMindMapTitle(title: string) {
  let units = 0
  let length = 0
  for (const character of title) {
    units += mindMapCharacterWidth(character)
    if (units > 20) return `${title.slice(0, length)}…`
    length += character.length
  }
  return title
}

const legacySubjectPrefix: Partial<Record<string, string>> = {
  计算机组成原理: '计组',
  计算机网络: '计网',
}

export function chapterName(chapter: string) {
  return chapter.replace(/^第\s*[\d一二三四五六七八九十百]+\s*章[\s:：、.．]*/u, '').trim()
}

export function displayMindMapTitle(item: Pick<MindMapSummary, 'title' | 'subject' | 'chapter' | 'isOfficial'>) {
  const title = item.title.trim()
  const prefix = [item.subject, legacySubjectPrefix[item.subject]].find((name) => name && title.startsWith(name))
  if (!prefix) return item.isOfficial ? chapterName(title) || title : title
  const suffix = title.slice(prefix.length)
  const withoutSubject = suffix.replace(/^[\s:：·|｜/／—–-]+/u, '')
  const chapter = chapterName(item.chapter)
  if (!suffix) return chapter || title
  return withoutSubject !== suffix || suffix === chapter || suffix === item.chapter
    ? chapterName(withoutSubject) || title
    : title
}
