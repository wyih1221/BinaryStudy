import { MINDMAP_SUBJECTS, type MindMapSummary } from '../../api/mindmap'
import { chapterName } from './mindMapTitle'

export function subjectLabel(subject: string) {
  return subject === '自定义' ? '其他' : subject
}

export function mindMapTags(item: Pick<MindMapSummary, 'tags' | 'subject' | 'chapter' | 'isOfficial'>, title: string) {
  const subject = subjectLabel(item.subject)
  const chapter = chapterName(item.chapter)
  const tags = (item.tags ?? []).map(subjectLabel)
  const chapterLabel = chapter && tags.includes(title) ? title : chapter
  const builtIn = new Set<string>([...MINDMAP_SUBJECTS.filter((value) => value !== '自定义'), chapter, chapterLabel, '408', '官方'])
  const ordered = [subject, chapterLabel, ...(item.isOfficial ? ['408', '官方'] : ['我的']), ...tags]
  return [...new Set(ordered.filter(Boolean).filter((tag) => tag !== chapter || !chapterLabel || chapter === chapterLabel))]
    .map((tag) => ({ tag, builtIn: tag !== '其他' && tag !== '我的' && builtIn.has(tag) }))
}
