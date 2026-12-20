import type { ChatReference } from './assistantApi'

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024
const MAX_CONTENT_CHARS = 8000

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

function getExtension(name: string): string {
  const idx = name.lastIndexOf('.')
  return idx >= 0 ? name.slice(idx).toLowerCase() : ''
}

function truncateContent(text: string): string {
  const normalized = text.replace(/\r\n?/g, '\n').trim()
  if (normalized.length <= MAX_CONTENT_CHARS) return normalized
  return `${normalized.slice(0, MAX_CONTENT_CHARS)}\n[内容已截断]`
}

async function parseXlsxFile(file: File): Promise<string> {
  const { readSheet } = await import('read-excel-file/browser')
  const rows = await readSheet(file)
  const lines = rows
    .map((row) =>
      row
        .map((cell) => {
          if (cell == null) return ''
          if (cell instanceof Date) return cell.toISOString().slice(0, 10)
          return String(cell).trim()
        })
        .join('\t')
        .trimEnd(),
    )
    .filter((line) => line.length > 0)
  return truncateContent(lines.join('\n'))
}

async function extractZipEntryBytes(buffer: ArrayBuffer, targetName: string): Promise<Uint8Array | null> {
  const view = new DataView(buffer)
  const bytes = new Uint8Array(buffer)
  const decoder = new TextDecoder('utf-8')

  let offset = 0
  while (offset + 30 <= bytes.length) {
    const sig = view.getUint32(offset, true)
    if (sig !== 0x04034b50) break
    const method = view.getUint16(offset + 8, true)
    const compressedSize = view.getUint32(offset + 18, true)
    const nameLen = view.getUint16(offset + 26, true)
    const extraLen = view.getUint16(offset + 28, true)
    const nameStart = offset + 30
    const dataStart = nameStart + nameLen + extraLen
    const entryName = decoder.decode(bytes.subarray(nameStart, nameStart + nameLen))
    if (entryName === targetName && compressedSize > 0 && dataStart + compressedSize <= bytes.length) {
      const compressed = bytes.subarray(dataStart, dataStart + compressedSize)
      if (method === 0) return compressed
      if (method === 8) {
        if (typeof DecompressionStream === 'undefined') {
          throw new Error('当前浏览器不支持解压 DOCX 文件')
        }
        const ds = new DecompressionStream('deflate-raw')
        const stream = new Blob([compressed]).stream().pipeThrough(ds)
        const out = await new Response(stream).arrayBuffer()
        return new Uint8Array(out)
      }
      throw new Error('暂不支持该 DOCX 压缩方式')
    }
    if (compressedSize === 0) break
    offset = dataStart + compressedSize
  }

  // Fallback: locate via End of Central Directory (handles data descriptors).
  let eocdOffset = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i
      break
    }
  }
  if (eocdOffset < 0) return null
  const cdOffset = view.getUint32(eocdOffset + 16, true)
  const totalEntries = view.getUint16(eocdOffset + 10, true)
  let cdPos = cdOffset
  for (let i = 0; i < totalEntries && cdPos + 46 <= bytes.length; i += 1) {
    if (view.getUint32(cdPos, true) !== 0x02014b50) break
    const method = view.getUint16(cdPos + 10, true)
    const compressedSize = view.getUint32(cdPos + 20, true)
    const nameLen = view.getUint16(cdPos + 28, true)
    const extraLen = view.getUint16(cdPos + 30, true)
    const commentLen = view.getUint16(cdPos + 32, true)
    const localHeaderOffset = view.getUint32(cdPos + 42, true)
    const entryName = decoder.decode(bytes.subarray(cdPos + 46, cdPos + 46 + nameLen))
    if (entryName === targetName && localHeaderOffset + 30 <= bytes.length) {
      const localNameLen = view.getUint16(localHeaderOffset + 26, true)
      const localExtraLen = view.getUint16(localHeaderOffset + 28, true)
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen
      const compressed = bytes.subarray(dataStart, dataStart + compressedSize)
      if (method === 0) return compressed
      if (method === 8) {
        if (typeof DecompressionStream === 'undefined') {
          throw new Error('当前浏览器不支持解压 DOCX 文件')
        }
        const ds = new DecompressionStream('deflate-raw')
        const stream = new Blob([compressed]).stream().pipeThrough(ds)
        const out = await new Response(stream).arrayBuffer()
        return new Uint8Array(out)
      }
      throw new Error('暂不支持该 DOCX 压缩方式')
    }
    cdPos += 46 + nameLen + extraLen + commentLen
  }
  return null
}

async function parseDocxFile(file: File): Promise<string> {
  const buffer = await file.arrayBuffer()
  const xmlBytes = await extractZipEntryBytes(buffer, 'word/document.xml')
  if (!xmlBytes) {
    throw new Error('无法解析 DOCX 内容，请确认文件未损坏')
  }
  const xmlText = new TextDecoder('utf-8').decode(xmlBytes)
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml')
  const paragraphs = Array.from(doc.getElementsByTagName('w:p'))
  const lines = paragraphs
    .map((p) =>
      Array.from(p.getElementsByTagName('w:t'))
        .map((node) => node.textContent ?? '')
        .join('')
        .trim(),
    )
    .filter((line) => line.length > 0)
  return truncateContent(lines.join('\n'))
}

export async function parseUploadedFile(file: File): Promise<ChatReference> {
  if (file.size > MAX_FILE_SIZE_BYTES) {
    throw new Error(`文件「${file.name}」超过 5MB 上限`)
  }
  const ext = getExtension(file.name)
  let content = ''
  if (TEXT_EXTENSIONS.has(ext)) {
    content = truncateContent(await file.text())
  } else if (ext === '.xlsx') {
    content = await parseXlsxFile(file)
  } else if (ext === '.docx') {
    content = await parseDocxFile(file)
  } else {
    throw new Error(`暂不支持 ${ext || '该'} 格式，支持 TXT / MD / DOCX / XLSX / CSV / JSON 及常见代码文件`)
  }
  if (!content) {
    throw new Error(`文件「${file.name}」内容为空`)
  }
  return {
    kind: 'file',
    id: `${file.name}-${file.lastModified}-${file.size}`,
    title: file.name,
    content,
  }
}
