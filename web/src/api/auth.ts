import { request } from './http'
import type { AuthResult, LoginInput, RegisterInput, User } from './types'

export const authApi = {
  login: (input: LoginInput) => request<AuthResult>('POST', '/api/auth/login', input),

  register: (input: RegisterInput) =>
    request<AuthResult>('POST', '/api/auth/register', input),

  me: () => request<User>('GET', '/api/me'),
}
