/** 与 docs/设计.md 第 4 节的数据模型对应，前端只关心展示需要的字段 */

export interface AccountSettings {
  theme: 'light' | 'dark' | 'system'
  assistantName: string
  wrongbookAuto: boolean
  statsPublic: boolean
  rankOptIn: boolean
  activeAIModel?: string
  focusMinutes?: number
  breakMinutes?: number
  autoExpandAnalysis?: boolean
}

export interface AIModelConfig {
  id: string
  name: string
  baseUrl: string
  modelId: string
  hasApiKey: boolean
  enabled: boolean
  supportsThinking: boolean
  supportsVision: boolean
  contextWindow: number
  maxOutputTokens: number
}

export interface User {
  id: number
  username: string
  email: string
  createdAt: string
  avatar?: string
  settings?: AccountSettings
}

export interface AuthResult {
  token: string
  user: User
}

export interface LoginInput {
  identifier: string
  password: string
}

export interface RegisterInput {
  username: string
  email: string
  password: string
}
