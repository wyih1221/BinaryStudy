import { create } from 'zustand'

export type ToastType = 'ok' | 'error'

interface ToastItem {
  id: number
  message: string
  type?: ToastType
}

interface ToastState {
  items: ToastItem[]
  push: (message: string, type?: ToastType) => void
  remove: (id: number) => void
}

let seed = 0

export const useToastStore = create<ToastState>((set, get) => ({
  items: [],

  push(message, type) {
    const id = ++seed
    set({ items: [...get().items, { id, message, type }] })
    window.setTimeout(() => get().remove(id), 2400)
  },

  remove(id) {
    set({ items: get().items.filter((t) => t.id !== id) })
  },
}))

/** 与旧站 BH.toast 等价：toast('已收藏', 'ok') */
export function toast(message: string, type?: ToastType) {
  useToastStore.getState().push(message, type)
}
