import type { QuestionLevel } from '../data/types'

export function levelLabel(level: QuestionLevel): string {
  return level === '较难' ? '困难' : level
}
