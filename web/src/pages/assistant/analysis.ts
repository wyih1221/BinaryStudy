import { request } from '../../api/http'

export interface AnalysisScope {
  model: string
  goal: string
  from?: string
  to?: string
  force: boolean
}

export interface Quote {
  total: number
  cached: number
  estimatedTokens: number
  estimatedInput: number
  estimatedOutput: number
}

export interface Limits {
  tokenBudget: number
  costBudget: number
}

export interface AnalysisConfig extends AnalysisScope, Limits {
  inputPrice: number
  outputPrice: number
}

export interface Job extends AnalysisConfig {
  id: number
  conversationId: number
  status: 'running' | 'summarizing' | 'paused' | 'cancelled' | 'partial' | 'completed'
  reason: string
  total: number
  processed: number
  cached: number
  failed: number
  estimatedTokens: number
  inputTokens: number
  outputTokens: number
  reasoningTokens: number
  estimated: boolean
  cost: number
  etaSeconds: number
}

export interface Report {
  job: Job
  summary: string
  groups: { subject: string; summary: string; noteIds: number[] }[]
  notes: {
    id: number
    title: string
    version: string
    changed: boolean
    available: boolean
    status: 'pending' | 'processed' | 'cached' | 'failed'
    error: string
    chunks: number
    done: number
    findings: {
      subject: string
      kind: 'knowledge' | 'error' | 'question' | 'resolved' | 'inference'
      summary: string
      quote: string
      start: number
      end: number
    }[]
  }[]
}

export type Action = 'pause' | 'resume' | 'cancel' | 'retry'

const path = '/api/assistant/analyses'
export const previewAnalysis = (scope: AnalysisScope, signal?: AbortSignal) => request<Quote>('POST', path + '/preview', scope, { signal })
export const createAnalysis = (config: AnalysisConfig & { conversationId: number }) => request<Job>('POST', path, config)
export const getAnalysis = (id: number, signal?: AbortSignal) => request<Job>('GET', path + '/' + id, undefined, { signal })
export const getReport = (id: number, signal?: AbortSignal) => request<Report>('GET', path + '/' + id + '/report', undefined, { signal })
export const controlAnalysis = (id: number, action: Action, limits?: Limits) =>
  request<Job>('POST', path + '/' + id + '/' + action, limits ?? {})

export function isAnalysisGoal(goal: string) {
  const text = goal.replace(/\s+/g, '')
  if (!/笔记|日记/.test(text) || /(?:无需|不用|不要|不必|别|禁止).{0,6}(?:读|看|分析|总结|整理)|删除|恢复|改名|重命名|清空/.test(text)) return false
  const allNotes = /(?:全部|所有|全量|全库|每一?篇|每一?条).{0,12}(?:笔记|日记)|(?:笔记|日记)(?:都|全部|全都|每一?篇|所有)/.test(text)
  const eachNote = /逐篇|逐条|一篇篇|无遗漏|不遗漏|一篇不漏|一篇也?不落|读完.{0,8}\d+篇|(?:读完|通读|遍历|读遍)(?:我的|我写的)?(?:笔记|日记)/.test(text)
  if (eachNote) return true
  if (!allNotes) return false
  if (/读完|通读|遍历|读遍|看完|看一遍|看遍|过一遍|全部读|都读|阅读/.test(text)) return true
  if (/查找|搜索|检索|找出|找一下|相关|匹配|片段|原文位置/.test(text)) return false
  return /读|分析|总结|梳理|整理|提取|归纳|汇总|复盘|检查|统计.{0,6}疑问/.test(text)
}

export function forceAnalysis(goal: string) {
  return /重读|重新.{0,6}(?:读|分析|看)|从头.{0,4}(?:读|看)|(?:不|别|禁止|跳过|忽略|绕过|禁用).{0,6}(?:缓存|历史分析|旧分析|上次分析)/.test(goal)
}

export function coverage(job: Pick<Job, 'total' | 'processed' | 'cached'>) {
  const complete = job.processed + job.cached
  return {
    complete, left: job.total - complete,
    percent: job.total === 0 ? null : Math.floor(complete * 1000 / job.total) / 10,
  }
}

export function estimateCost(quote: Quote, inputPrice: number, outputPrice: number) {
  return (quote.estimatedInput * inputPrice + quote.estimatedOutput * outputPrice) / 1_000_000
}
