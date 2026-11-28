import { create } from 'zustand'
import type { AuthResult, User } from '../api/types'
import { getToken, setToken } from '../lib/token'

const USER_KEY = 'bh.user'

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
