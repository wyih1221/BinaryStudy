import { formatDistanceToNow } from 'date-fns'
import { zhCN } from 'date-fns/locale'

/** 相对时间，例如「大约 2 小时前」 */
export function fromNow(timestamp: number): string {
  try {
    return formatDistanceToNow(timestamp, { addSuffix: true, locale: zhCN })
  } catch {
    return ''
  }
}

/** 秒数 → mm:ss */
export function mmss(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60)
  const s = totalSeconds % 60
  return `${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`
}
