export const USE_MOCK = import.meta.env.VITE_USE_MOCK !== 'false'
const STORAGE_KEY = USE_MOCK ? 'bh.token' : 'bh.real.token'

// A renewed bearer belongs to the same in-memory practice and focus session.
let renewal: { session: string; bearer: string } | undefined

export function getToken(): string | null {
  const bearer = getRequestToken()
  return renewal && renewal.bearer === bearer ? renewal.session : bearer
}

export function getRequestToken(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

export function setToken(token: string | null) {
  renewal = undefined
  try {
    if (token) localStorage.setItem(STORAGE_KEY, token)
    else localStorage.removeItem(STORAGE_KEY)
  } catch {
    /* 隐私模式下忽略 */
  }
}

export function renewSession(sent: string | null, response: Response) {
  if (!import.meta.env.DEV || USE_MOCK || !sent || !response.ok) return
  const next = response.headers.get('X-BinaryStudy-Session')
  if (!next || next === sent || getRequestToken() !== sent) return
  const session = renewal?.bearer === sent ? renewal.session : sent
  setToken(next)
  renewal = { session, bearer: next }
}
