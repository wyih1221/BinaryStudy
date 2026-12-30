export interface MemorySource {
  line: number
  conversationId: number
  messageId: number
  title: string
  content: string
}

export interface Files {
  agents: string
  memory: string
  auto: boolean
  revision: number
  sources?: MemorySource[]
}

const marker = ' <!-- auto -->'

function isAutomatic(line: string) {
  return line.startsWith('- ') && line.endsWith(marker)
}

export function entries(files: Files) {
  const sources = new Map(files.sources?.map(source => [source.line, source]))
  return files.memory.split('\n').flatMap((raw, line) => isAutomatic(raw)
    ? [{ line, text: raw.slice(2, -marker.length), source: sources.get(line) }]
    : [])
}

export function editMarkdown(files: Files, memory: string): Files {
  if (!files.sources?.length || files.memory === memory) return { ...files, memory }
  const lines = files.memory.split('\n')
  const previous = new Map<string, MemorySource>()
  for (const source of files.sources) {
    const raw = lines[source.line]
    if (raw && isAutomatic(raw)) previous.set(raw, source)
  }
  // A copied line has no stable identity. Never attribute duplicate text by position.
  function uniqueLines(rows: string[]) {
    const seen = new Set<string>()
    for (const row of rows) {
      if (seen.has(row)) previous.delete(row)
      else seen.add(row)
    }
  }
  const next = memory.split('\n')
  uniqueLines(lines)
  uniqueLines(next)
  const sources = next.flatMap((raw, line) => {
    const source = previous.get(raw)
    return source ? [{ ...source, line }] : []
  })
  return { ...files, memory, sources }
}

export function changeEntry(files: Files, index: number, correction?: string): Files {
  const lines = files.memory.split('\n')
  if (!lines[index] || !isAutomatic(lines[index])) throw new Error('记忆已变更，请重新选择。')
  if (correction === undefined) lines.splice(index, 1)
  else {
    const text = correction.trim()
    if (!text || /[\r\n]|<!-- auto -->/.test(text)) throw new Error('请填写一行记忆，不含自动记录标记。')
    lines[index] = '- ' + text
  }
  return editMarkdown(files, lines.join('\n'))
}

export function savePayload({ agents, memory, auto, revision }: Files) {
  return { agents, memory, auto, revision }
}
