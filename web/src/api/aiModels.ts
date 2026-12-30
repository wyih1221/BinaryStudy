import { request } from './http'
import { USE_MOCK } from '../lib/token'
import type { AIModelConfig } from './types'

export const DEFAULT_MAX_OUTPUT = 131072

export interface AIModelListResponse {
  activeModelId: string
  practiceGradingModelId: string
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

const MOCK_MODELS_KEY = 'bh.aiModels'
const MOCK_ACTIVE_KEY = 'bh.activeAiModel'
const MOCK_GRADING_KEY = 'bh.practiceGradingModel'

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
    return localStorage.getItem(MOCK_ACTIVE_KEY) ?? ''
  } catch {
    return ''
  }
}

export function setMockActiveModel(id: string) {
  try {
    localStorage.setItem(MOCK_ACTIVE_KEY, id)
  } catch {
    /* ignore */
  }
}

function mockListResponse(): AIModelListResponse {
  const models = readMockCustomModels()
  const active = readMockActiveModel()
  const enabled = models.filter((model) => model.enabled)
  return {
    activeModelId: enabled.find((model) => model.id === active)?.id ?? enabled[0]?.id ?? '',
    practiceGradingModelId: localStorage.getItem(MOCK_GRADING_KEY) ?? '',
    models,
  }
}

export async function savePracticeGradingModel(modelId: string) {
  if (USE_MOCK) {
    localStorage.setItem(MOCK_GRADING_KEY, modelId)
    return
  }
  await request('PUT', '/api/me/practice-grading-model', { modelId })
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
      supportsThinking: Boolean(input.supportsThinking),
      supportsVision: Boolean(input.supportsVision),
      contextWindow: input.contextWindow ?? 128000,
      maxOutputTokens: input.maxOutputTokens ?? DEFAULT_MAX_OUTPUT,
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
      setMockActiveModel('')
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
      setMockActiveModel('')
    }
    return mockListResponse()
  }
  return request<AIModelListResponse>('DELETE', `/api/me/ai-models/${encodeURIComponent(id)}`)
}

type ModelTestResult = { message: string; toolsVerified: boolean }

export async function testAIModel(input: TestAIModelInput): Promise<ModelTestResult> {
  if (USE_MOCK) {
    const label = input.name?.trim() || input.modelId?.trim() || '模型'
    return { message: `${label} 连接测试通过（演示环境）`, toolsVerified: true }
  }
  return request<ModelTestResult>('POST', '/api/ai/test-model', input)
}
