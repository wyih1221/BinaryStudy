import { getRequestToken, renewSession, USE_MOCK } from '../lib/token'
import { MockError, mockRequest } from './mockRouter'

/** 是否走内置 mock。默认走 mock，接入后端时设置 VITE_USE_MOCK=false */
export { USE_MOCK }
const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? ''

export interface ApiEnvelope<T> {
  code: number
  data: T
  message: string
}

export class ApiError extends Error {
  readonly code: number
  constructor(code: number, message: string, readonly data?: unknown) {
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
  options?: { signal?: AbortSignal },
): Promise<T> {
  const token = getRequestToken()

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
      signal: options?.signal,
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    throw new ApiError(50000, '网络连接失败，请检查后端是否启动')
  }

  const data = await readEnvelope<T>(res)
  if (import.meta.env.DEV) renewSession(token, res)
  return data
}

async function readEnvelope<T>(res: Response): Promise<T> {
  let payload: ApiEnvelope<T> | null = null
  try {
    payload = (await res.json()) as ApiEnvelope<T>
  } catch {
    throw new ApiError(res.status, `服务返回了非 JSON 内容（HTTP ${res.status}）`)
  }

  if (!payload || payload.code !== 0) {
    throw new ApiError(payload?.code ?? res.status, payload?.message ?? '请求失败', payload?.data)
  }

  return payload.data
}

export async function upload<T>(path: string, form: FormData | File, signal?: AbortSignal): Promise<T> {
  if (USE_MOCK) throw new ApiError(50000, '本地示例模式不能上传文件，请连接后端')
  const token = getRequestToken()
  const headers: Record<string, string> = {}
  if (form instanceof File) headers['Content-Type'] = 'application/octet-stream'
  if (token) headers.Authorization = `Bearer ${token}`
  let res: Response
  try {
    res = await fetch(`${API_BASE}${path}`, { method: 'POST', headers, body: form, signal })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new ApiError(50000, '网络连接失败，请检查后端是否启动')
  }
  const data = await readEnvelope<T>(res)
  if (import.meta.env.DEV) renewSession(token, res)
  return data
}
