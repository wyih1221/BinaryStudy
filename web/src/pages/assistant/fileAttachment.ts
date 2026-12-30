import type { ChatReference } from './assistantApi'

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024

const TEXT_EXTENSIONS = new Set([
  '.txt', '.md', '.markdown', '.json', '.csv', '.tsv', '.xml',
  '.yaml', '.yml', '.html', '.htm', '.css', '.js', '.ts',
  '.tsx', '.jsx', '.py', '.go', '.java', '.c', '.cpp', '.h',
  '.sql', '.sh', '.log', '.ini', '.toml',
])

export const ACCEPTED_FILE_EXTENSIONS = [
  ...Array.from(TEXT_EXTENSIONS),
  '.docx',
  '.xlsx',
]

export const ACCEPTED_FILE_ACCEPT = ACCEPTED_FILE_EXTENSIONS.join(',')

export const MAX_REFERENCES = 10
export const MAX_MESSAGE = 50_000
const MAX_CONTENT = 100_000

function count(text: string) {
  return Array.from(text).length
}

export function messageOverflow(text: string) {
  return Math.max(0, count(text) - MAX_MESSAGE)
}

export function pastedFile(text: string) {
  if (count(text) > 10_000) return new File([text], '粘贴的文本.txt', { type: 'text/plain' })
}

export function restoreText(instruction: string, content: string) {
  const next = instruction ? `${instruction}\n${content}` : content
  const excess = messageOverflow(next)
  if (excess) throw new Error(`恢复后将超出 ${excess} 个字符，请先缩短正文或保留附件。`)
  return next
}

export function checkFile(file: File, text?: string) {
  if (file.size > MAX_FILE_SIZE_BYTES) {
    throw new Error(`文件为 ${file.size} 字节，超过 5 MiB 上限，请拆分后上传。`)
  }
  if (text !== undefined) {
    const chars = count(text)
    if (chars > MAX_CONTENT) throw new Error(`正文为 ${chars} 字符，超过 ${MAX_CONTENT} 字符上限，请拆分后上传。`)
  }
}

export function isReadyFile(ref: ChatReference) {
  return ref.kind === 'file' && ref.status === 'ready' && /^[0-9a-f]{32}$/.test(ref.id)
}

export function referenceIds(refs: ChatReference[]) {
  if (refs.length > MAX_REFERENCES) throw new Error(`单轮最多引用 ${MAX_REFERENCES} 项资料或文件`)
  return refs.map(ref => {
    if (ref.kind === 'file' && !isReadyFile(ref)) throw new Error('无法读取此文件，请移除后重新上传。')
    return { kind: ref.kind, id: ref.id }
  })
}
