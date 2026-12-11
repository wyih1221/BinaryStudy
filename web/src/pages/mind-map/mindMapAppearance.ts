import type { MindMapDetail } from '../../api/mindmap'
import { USE_MOCK } from '../../api/http'
import { canvasBackground, parseDoc, type MindDoc } from './editor/model'
import { displayMindMapTitle } from './mindMapTitle'

function appearanceKey(userId: number, mapId: number) {
  return `bh.${USE_MOCK ? 'mock' : 'real'}.mind-map.appearance.${userId}.${mapId}`
}

export function readMindMapDocument(detail: MindMapDetail, userId: number | undefined): MindDoc {
  const doc = parseDoc(detail.data)
  if (!detail.isOfficial) return doc
  doc.nodeData.topic = displayMindMapTitle(detail)
  if (userId === undefined) return doc
  try {
    const saved = localStorage.getItem(appearanceKey(userId, detail.id))
    if (saved !== null) {
      doc.meta = { ...doc.meta, ...canvasBackground(JSON.parse(saved)) }
    }
  } catch {
    // 设置损坏或不可读取时仍可打开官方导图。
  }
  return doc
}

export function saveOfficialAppearance(userId: number, mapId: number, meta: MindDoc['meta']) {
  localStorage.setItem(appearanceKey(userId, mapId), JSON.stringify(canvasBackground(meta)))
}
