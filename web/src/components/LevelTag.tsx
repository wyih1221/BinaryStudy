import type { QuestionLevel } from '../data/types'

export function levelTone(level: QuestionLevel): string {
  if (level === '简单') return 'is-easy'
  if (level === '较难') return 'is-hard'
  return 'is-mid'
}

export function levelLabel(level: QuestionLevel): string {
  return level === '较难' ? '困难' : level
}

/** 题目难度标签：简单 / 中等 / 困难，未标注时不渲染 */
export function LevelTag({ level }: { level: QuestionLevel }) {
  if (level === '未标注') return null
  return <span className={`bh-level ${levelTone(level)}`}>{levelLabel(level)}</span>
}
