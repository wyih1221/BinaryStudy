import { getToken } from '../lib/token'
import { MockError, mockRequest } from './mockRouter'

/** 是否走内置 mock。默认走 mock，接入后端时设置 VITE_USE_MOCK=false */
export const USE_MOCK = import.meta.env.VITE_USE_MOCK !== 'false'
const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? ''

export interface ApiEnvelope<T> {
  code: number
  data: T
  message: string
}

export class ApiError extends Error {
  readonly code: number
  constructor(code: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.code = code
  }
}

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'

export async function request<T>(
  method: Method,
  path: string,
  body?: unknown,
): Promise<T> {
  const token = getToken()

  if (USE_MOCK) {
    try {
      return await mockRequest<T>(method, path, body, token)
    } catch (err) {
      if (err instanceof MockError) throw new ApiError(err.code, err.message)
      throw err
    }
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (token) headers.Authorization = `Bearer ${token}`

  let res: Response
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(50000, '网络连接失败，请检查后端是否启动')
  }

  let payload: ApiEnvelope<T> | null = null
  try {
    payload = (await res.json()) as ApiEnvelope<T>
  } catch {
    throw new ApiError(res.status, `服务返回了非 JSON 内容（HTTP ${res.status}）`)
  }

  if (!payload || payload.code !== 0) {
    throw new ApiError(payload?.code ?? res.status, payload?.message ?? '请求失败')
  }

  return payload.data
}
