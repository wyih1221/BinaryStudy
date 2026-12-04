export const USE_MOCK = import.meta.env.VITE_USE_MOCK !== 'false'
const STORAGE_KEY = USE_MOCK ? 'bh.token' : 'bh.real.token'

export function getToken(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

export function setToken(token: string | null) {
  try {
    if (token) localStorage.setItem(STORAGE_KEY, token)
    else localStorage.removeItem(STORAGE_KEY)
  } catch {
    /* 隐私模式下忽略 */
  }
}
