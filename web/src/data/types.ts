/** 题库与演示数据的类型定义，对应 docs/设计.md 第 4 节的 question 表 */

export type Subject = '数据结构' | '计算机组成原理' | '操作系统' | '计算机网络'

export type QuestionLevel = '简单' | '中等' | '较难' | '未标注'

export interface QuestionOption {
  key: string
  text: string
  analysis: string
  figures?: string[]
}

export interface Question {
  writtenParts?: number
  writtenGradeable?: boolean
  id: string
  subject: Subject
  type: '单选题' | '判断题' | '综合题'
  level: QuestionLevel
  topics?: string[]
  year?: number
  number?: number
  sourceUrl?: string
  stem: string
  figures?: string[]
  options: QuestionOption[]
  answer: string
  ai: string
}

export interface Assignment {
  id: string
  title: string
  type: '作业' | '考试'
  count: number
  score: number
  due: string
  submit: string
  submitRate: number
  status: 'todo' | 'done' | 'graded'
  mode: string
  tries: string
  analysis: string
  desc: string
  scoreGot?: number
}

export interface Member {
  name: string
  role: '组织者' | '助教' | '成员'
  me?: boolean
}

export interface BoardEntry {
  name: string
  value: number
  me?: boolean
}

export interface Board {
  streak: BoardEntry[]
  count: BoardEntry[]
}

export interface Boards {
  class: Board
  all: Board
}

/** 答题记录：只追加的原始事实，统计与错题都从它派生 */
export interface AnswerRecord {
  pick: string
  ok: boolean | null
  at: number
}

export interface WrongSource {
  key: string
  title: string
}

export interface WrongItem {
  id: string
  at: number
  pick: string
  source?: WrongSource
}
