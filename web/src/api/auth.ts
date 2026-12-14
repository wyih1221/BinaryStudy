import { request } from './http'
import type { AccountSettings, AuthResult, LoginInput, RegisterInput, User } from './types'

export const authApi = {
  login: (input: LoginInput) => request<AuthResult>('POST', '/api/auth/login', input),

  register: (input: RegisterInput) =>
    request<AuthResult>('POST', '/api/auth/register', input),

  updateProfile: (input: Pick<User, 'username' | 'email'>) =>
    request<User>('PATCH', '/api/me', input),

  updateSettings: (input: Partial<Omit<AccountSettings, 'hasAIKey'>>) =>
    request<User>('PATCH', '/api/me/settings', input),

  saveAIKey: (key: string) => request<User>('PUT', '/api/me/ai', { key }),
  testAIKey: () => request<{ message: string }>('POST', '/api/ai/test-key'),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<null>('PUT', '/api/me/password', { currentPassword, newPassword }),
  deleteAccount: (currentPassword: string) =>
    request<null>('DELETE', '/api/me', { currentPassword }),

  me: () => request<User>('GET', '/api/me'),
}
