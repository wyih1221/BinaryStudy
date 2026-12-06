// 照片存 IndexedDB：localStorage 只有 5MB，放开数量后必须换存储。
// 手账条目里只留 id / 名称 / 宽度，正文用 ![说明](photo:id) 引用。
import type { Photo } from './diaryStore'

const DB_NAME = 'bh-diary'
const STORE = 'photos'

let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1)
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE)) {
          request.result.createObjectStore(STORE, { keyPath: 'id' })
        }
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  }
  return dbPromise
}

/** 本次会话读过的照片，渲染 Markdown 时同步取用 */
export const photoCache = new Map<string, string>()
const stored = new Set<string>()

export async function putPhoto(id: string, src: string): Promise<void> {
  const db = await openDb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put({ id, src })
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
  photoCache.set(id, src)
  stored.add(id)
}

export async function getPhoto(id: string): Promise<string | null> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly')
    const request = tx.objectStore(STORE).get(id)
    request.onsuccess = () => resolve(typeof request.result?.src === 'string' ? request.result.src : null)
    request.onerror = () => reject(request.error)
  })
}

export async function deletePhotos(ids: string[]): Promise<void> {
  if (!ids.length) return
  const db = await openDb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    ids.forEach((id) => tx.objectStore(STORE).delete(id))
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
  ids.forEach((id) => {
    photoCache.delete(id)
    stored.delete(id)
  })
}

/** 把条目里的照片读进缓存；旧数据自带 src，直接用 */
export async function ensurePhotos(photos: Photo[]): Promise<void> {
  await Promise.all(photos.map(async (photo) => {
    if (photo.src) {
      photoCache.set(photo.id, photo.src)
      return
    }
    if (photoCache.has(photo.id)) return
    try {
      const src = await getPhoto(photo.id)
      if (src) photoCache.set(photo.id, src)
    } catch {
      /* 读不到就当这张图不存在，正文显示占位 */
    }
  }))
}

export function photoSrc(photo: Photo): string | undefined {
  return photo.url ?? photo.src ?? photoCache.get(photo.id)
}

/** 保存前把内存里的 dataURL 落到 IndexedDB，返回已落盘的 id */
export async function persistPhotos(photos: Photo[]): Promise<Set<string>> {
  const done = new Set<string>()
  await Promise.all(photos.map(async (photo) => {
    if (!photo.src) {
      if (stored.has(photo.id) || photoCache.has(photo.id)) done.add(photo.id)
      return
    }
    try {
      await putPhoto(photo.id, photo.src)
      done.add(photo.id)
    } catch {
      /* 落盘失败就让 src 留在条目里，至少这次不会丢图 */
    }
  }))
  return done
}
