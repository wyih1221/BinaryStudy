import type { MindMapSummary } from '../../api/mindmap'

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
