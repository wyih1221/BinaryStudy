import { request } from './http'
import { USE_MOCK } from '../lib/token'
import type { AIModelConfig } from './types'

export interface AIModelListResponse {
  activeModelId: string
  models: AIModelConfig[]
}

export interface SaveAIModelInput {
  name: string
  baseUrl: string
  modelId: string
  apiKey?: string
  enabled?: boolean
  supportsThinking?: boolean
  supportsVision?: boolean
  contextWindow?: number
  maxOutputTokens?: number
}

export interface TestAIModelInput {
  id?: string
  name?: string
  baseUrl?: string
  modelId?: string
  apiKey?: string
}

export const DEFAULT_AI_MODEL_ID = 'deepseek-flash'

export const DEFAULT_AI_MODEL_CONFIG: AIModelConfig = {
  id: DEFAULT_AI_MODEL_ID,
  name: 'DeepSeek V4.1 Flash',
  baseUrl: 'https://api.deepseek.com/chat/completions',
  modelId: DEFAULT_AI_MODEL_ID,
  hasApiKey: false,
  enabled: true,
  isDefault: true,
  supportsThinking: true,
  supportsVision: true,
  contextWindow: 128000,
  maxOutputTokens: 8192,
}

const MOCK_MODELS_KEY = 'bh.aiModels'
const MOCK_ACTIVE_KEY = 'bh.activeAiModel'

function readMockCustomModels(): AIModelConfig[] {
  try {
    const raw = localStorage.getItem(MOCK_MODELS_KEY)
    const parsed = raw ? (JSON.parse(raw) as AIModelConfig[]) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeMockCustomModels(items: AIModelConfig[]) {
  try {
    localStorage.setItem(MOCK_MODELS_KEY, JSON.stringify(items))
  } catch {
    /* ignore */
  }
}

function readMockActiveModel(): string {
  try {
    return localStorage.getItem(MOCK_ACTIVE_KEY) || DEFAULT_AI_MODEL_ID
  } catch {
    return DEFAULT_AI_MODEL_ID
  }
}

export function setMockActiveModel(id: string) {
  try {
    localStorage.setItem(MOCK_ACTIVE_KEY, id || DEFAULT_AI_MODEL_ID)
  } catch {
    /* ignore */
  }
}

function mockListResponse(): AIModelListResponse {
  const hasDefaultKey = Boolean(localStorage.getItem('bh.aiKey'))
  const customs = readMockCustomModels()
  const active = readMockActiveModel()
  const validActive =
    active === DEFAULT_AI_MODEL_ID || customs.some((m) => m.id === active && m.enabled)
      ? active
      : DEFAULT_AI_MODEL_ID
  return {
    activeModelId: validActive,
    models: [{ ...DEFAULT_AI_MODEL_CONFIG, hasApiKey: hasDefaultKey }, ...customs],
  }
}

export async function listAIModels(): Promise<AIModelListResponse> {
  if (USE_MOCK) return mockListResponse()
  return request<AIModelListResponse>('GET', '/api/me/ai-models')
}

export async function createAIModel(input: SaveAIModelInput): Promise<AIModelListResponse & { model: AIModelConfig }> {
  if (USE_MOCK) {
    const customs = readMockCustomModels()
    const created: AIModelConfig = {
      id: `custom:${Date.now()}`,
      name: input.name.trim(),
      baseUrl: input.baseUrl.trim().replace(/\/+$/, ''),
      modelId: input.modelId.trim(),
      hasApiKey: Boolean(input.apiKey?.trim()),
      enabled: input.enabled ?? true,
      isDefault: false,
      supportsThinking: Boolean(input.supportsThinking),
      supportsVision: Boolean(input.supportsVision),
      contextWindow: input.contextWindow ?? 128000,
      maxOutputTokens: input.maxOutputTokens ?? 8192,
    }
    writeMockCustomModels([...customs, created])
    return { ...mockListResponse(), model: created }
  }
  return request<AIModelListResponse & { model: AIModelConfig }>('POST', '/api/me/ai-models', input)
}

export async function updateAIModel(
  id: string,
  input: Partial<SaveAIModelInput>,
): Promise<AIModelListResponse & { model: AIModelConfig }> {
  if (USE_MOCK) {
    const customs = readMockCustomModels()
    let updated: AIModelConfig | null = null
    const next = customs.map((m) => {
      if (m.id !== id) return m
      updated = {
        ...m,
        name: input.name !== undefined ? input.name.trim() : m.name,
        baseUrl: input.baseUrl !== undefined ? input.baseUrl.trim().replace(/\/+$/, '') : m.baseUrl,
        modelId: input.modelId !== undefined ? input.modelId.trim() : m.modelId,
        hasApiKey: input.apiKey?.trim() ? true : m.hasApiKey,
        enabled: input.enabled !== undefined ? input.enabled : m.enabled,
        supportsThinking: input.supportsThinking !== undefined ? input.supportsThinking : m.supportsThinking,
        supportsVision: input.supportsVision !== undefined ? input.supportsVision : m.supportsVision,
        contextWindow: input.contextWindow !== undefined ? input.contextWindow : m.contextWindow,
        maxOutputTokens: input.maxOutputTokens !== undefined ? input.maxOutputTokens : m.maxOutputTokens,
      }
      return updated
    })
    if (!updated) throw new Error('模型配置不存在')
    writeMockCustomModels(next)
    if (!(updated as AIModelConfig).enabled && readMockActiveModel() === id) {
      setMockActiveModel(DEFAULT_AI_MODEL_ID)
    }
    return { ...mockListResponse(), model: updated }
  }
  return request<AIModelListResponse & { model: AIModelConfig }>(
    'PATCH',
    `/api/me/ai-models/${encodeURIComponent(id)}`,
    input,
  )
}

export async function deleteAIModel(id: string): Promise<AIModelListResponse> {
  if (USE_MOCK) {
    const next = readMockCustomModels().filter((m) => m.id !== id)
    writeMockCustomModels(next)
    if (readMockActiveModel() === id) {
      setMockActiveModel(DEFAULT_AI_MODEL_ID)
    }
    return mockListResponse()
  }
  return request<AIModelListResponse>('DELETE', `/api/me/ai-models/${encodeURIComponent(id)}`)
}

export async function testAIModel(input: TestAIModelInput): Promise<{ message: string }> {
  if (USE_MOCK) {
    const label = input.name?.trim() || input.modelId?.trim() || DEFAULT_AI_MODEL_CONFIG.name
    return { message: `${label} 连接测试通过（演示环境）` }
  }
  return request<{ message: string }>('POST', '/api/ai/test-model', input)
}
