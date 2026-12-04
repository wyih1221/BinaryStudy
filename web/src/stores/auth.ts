import { authApi } from '../api/auth'
import { ApiError } from '../api/http'
import { create } from 'zustand'
import type { AuthResult, User } from '../api/types'
import { getToken, setToken, USE_MOCK } from '../lib/token'

const USER_KEY = USE_MOCK ? 'bh.user' : 'bh.real.user'

function readUser(): User | null {
  try {
    const raw = localStorage.getItem(USER_KEY)
    return raw ? (JSON.parse(raw) as User) : null
  } catch {
    return null
  }
}

function writeUser(user: User | null) {
  try {
    if (user) localStorage.setItem(USER_KEY, JSON.stringify(user))
    else localStorage.removeItem(USER_KEY)
  } catch {
    /* ignore */
  }
}

interface AuthState {
  user: User | null
  token: string | null
  setSession: (result: AuthResult) => void
  setUser: (user: User) => void
  logout: () => void
}

export const useAuth = create<AuthState>((set) => ({
  user: readUser(),
  token: getToken(),

  setSession(result) {
    setToken(result.token)
    writeUser(result.user)
    set({ user: result.user, token: result.token })
  },

  setUser(user) {
    writeUser(user)
    set({ user })
  },

  logout() {
    setToken(null)
    writeUser(null)
    set({ user: null, token: null })
  },
}))


// Serialize account writes so a slower response cannot overwrite a newer snapshot.
let pendingAccountWrite: Promise<unknown> = Promise.resolve()

export function writeAccount(update: () => Promise<User | null>) {
  const token = useAuth.getState().token
  const result = pendingAccountWrite.then(async () => {
    if (!token || useAuth.getState().token !== token) return false
    try {
      const user = await update()
      if (useAuth.getState().token !== token) return false
      if (user) useAuth.getState().setUser(user)
      else useAuth.getState().logout()
      return true
    } catch (error) {
      if (error instanceof ApiError && error.code === 40102 && useAuth.getState().token === token) {
        useAuth.getState().logout()
      }
      throw error
    }
  })
  pendingAccountWrite = result.catch(() => undefined)
  return result
}

export function updateAccountSettings(input: Parameters<typeof authApi.updateSettings>[0]) {
  return writeAccount(() => authApi.updateSettings(input))
}
