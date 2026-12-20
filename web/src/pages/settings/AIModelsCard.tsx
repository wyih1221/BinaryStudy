import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  createAIModel,
  DEFAULT_AI_MODEL_CONFIG,
  DEFAULT_AI_MODEL_ID,
  deleteAIModel,
  listAIModels,
  testAIModel,
  updateAIModel,
} from '../../api/aiModels'
import { authApi } from '../../api/auth'
import type { AIModelConfig } from '../../api/types'
import { Modal } from '../../components/Modal'
import { USE_MOCK } from '../../lib/token'
import { toast } from '../../lib/toast'
import { useLocalValue } from '../../lib/useLocalList'
import { useAuth, writeAccount } from '../../stores/auth'
import { useAssistantModel, useSetAssistantModel } from '../../stores/assistant'

type ModelDraft = {
  id?: string
  name: string
  baseUrl: string
  modelId: string
  apiKey: string
  hasApiKey: boolean
  enabled: boolean
  supportsThinking: boolean
  supportsVision: boolean
  contextWindow: string
  maxOutputTokens: string
}

type TestFeedback = { ok: boolean; message: string } | null

function formatTokens(value: number) {
  if (value >= 1000 && value % 1000 === 0) return `${value / 1000}K`
  if (value >= 1024 && value % 1024 === 0) return `${value / 1024}K`
  return String(value)
}

function emptyDraft(): ModelDraft {
  return {
    name: '',
    baseUrl: 'https://api.openai.com/v1',
    modelId: '',
    apiKey: '',
    hasApiKey: false,
    enabled: true,
    supportsThinking: false,
    supportsVision: false,
    contextWindow: '128000',
    maxOutputTokens: '8192',
  }
}

function draftFromConfig(m: AIModelConfig): ModelDraft {
  return {
    id: m.id,
    name: m.name,
    baseUrl: m.baseUrl,
    modelId: m.modelId,
    apiKey: '',
    hasApiKey: m.hasApiKey,
    enabled: m.enabled,
    supportsThinking: m.supportsThinking,
    supportsVision: m.supportsVision,
    contextWindow: String(m.contextWindow),
    maxOutputTokens: String(m.maxOutputTokens),
  }
}

export function AIModelsCard() {
  const owner = useAuth((s) => s.user?.id)
  const settings = useAuth((s) => s.user?.settings)
  const queryClient = useQueryClient()
  const activeModel = useAssistantModel()
  const setActiveModel = useSetAssistantModel()

  const [mockAiKey, setMockAiKey] = useLocalValue<string>('bh.aiKey', '')
  const [defaultDialogOpen, setDefaultDialogOpen] = useState(false)
  const [defaultKeyDraft, setDefaultKeyDraft] = useState('')
  const [defaultTestFeedback, setDefaultTestFeedback] = useState<TestFeedback>(null)

  const [modelDialogOpen, setModelDialogOpen] = useState(false)
  const [draft, setDraft] = useState<ModelDraft>(emptyDraft)
  const [draftTestFeedback, setDraftTestFeedback] = useState<TestFeedback>(null)

  const [deleteTarget, setDeleteTarget] = useState<AIModelConfig | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [testingId, setTestingId] = useState<string | null>(null)

  const modelsQuery = useQuery({
    queryKey: ['ai-models', owner ?? 'guest'],
    queryFn: listAIModels,
  })

  const models = modelsQuery.data?.models ?? [
    { ...DEFAULT_AI_MODEL_CONFIG, hasApiKey: USE_MOCK ? Boolean(mockAiKey) : Boolean(settings?.hasAIKey) },
  ]
  const currentActiveId = modelsQuery.data?.activeModelId || activeModel || DEFAULT_AI_MODEL_ID

  async function refreshModels() {
    await queryClient.invalidateQueries({ queryKey: ['ai-models'] })
  }

  function openDefaultKeyDialog() {
    setDefaultKeyDraft(USE_MOCK ? mockAiKey : '')
    setDefaultTestFeedback(null)
    setDefaultDialogOpen(true)
  }

  function openCreateDialog() {
    setDraft(emptyDraft())
    setDraftTestFeedback(null)
    setModelDialogOpen(true)
  }

  function openEditDialog(model: AIModelConfig) {
    setDraft(draftFromConfig(model))
    setDraftTestFeedback(null)
    setModelDialogOpen(true)
  }

  async function handleTestDefault(keyOverride?: string) {
    setTestingId(DEFAULT_AI_MODEL_ID)
    setDefaultTestFeedback(null)
    try {
      const result = await testAIModel({
        id: DEFAULT_AI_MODEL_ID,
        name: DEFAULT_AI_MODEL_CONFIG.name,
        apiKey: keyOverride?.trim() || undefined,
      })
      setDefaultTestFeedback({ ok: true, message: result.message })
      toast(result.message, 'ok')
    } catch (error) {
      const msg = error instanceof Error ? error.message : '连接测试失败'
      setDefaultTestFeedback({ ok: false, message: msg })
      toast(msg, 'error')
    } finally {
      setTestingId(null)
    }
  }

  async function handleSaveDefaultKey() {
    const key = defaultKeyDraft.trim()
    if (saving) return
    if (USE_MOCK) {
      setMockAiKey(key)
      setDefaultDialogOpen(false)
      await refreshModels()
      toast(key ? '已保存到本机' : 'API Key 已移除', 'ok')
      return
    }
    setSaving(true)
    try {
      const ok = await writeAccount(() => authApi.saveAIKey(key))
      if (!ok) return
      setDefaultKeyDraft('')
      setDefaultDialogOpen(false)
      await refreshModels()
      if (!key) {
        toast('API Key 已移除', 'ok')
      } else {
        toast('已保存 DeepSeek API Key', 'ok')
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : '保存失败', 'error')
    } finally {
      setSaving(false)
    }
  }

  function validateDraft(): { contextWindow: number; maxOutputTokens: number } | null {
    if (!draft.name.trim()) {
      toast('请填写配置名称', 'error')
      return null
    }
    if (!draft.baseUrl.trim() || !/^https?:\/\/\S+$/i.test(draft.baseUrl.trim())) {
      toast('接口地址须以 http:// 或 https:// 开头', 'error')
      return null
    }
    if (!draft.modelId.trim()) {
      toast('请填写模型标识', 'error')
      return null
    }
    if (!draft.id && !draft.apiKey.trim()) {
      toast('请填写 API Key', 'error')
      return null
    }
    const cw = Math.max(4096, Math.min(2000000, Number.parseInt(draft.contextWindow, 10) || 128000))
    const mo = Math.max(512, Math.min(131072, Number.parseInt(draft.maxOutputTokens, 10) || 8192))
    return { contextWindow: cw, maxOutputTokens: mo }
  }

  async function handleTestDraft() {
    if (!draft.baseUrl.trim() || !/^https?:\/\/\S+$/i.test(draft.baseUrl.trim())) {
      setDraftTestFeedback({ ok: false, message: '接口地址须以 http:// 或 https:// 开头' })
      return
    }
    if (!draft.modelId.trim()) {
      setDraftTestFeedback({ ok: false, message: '请先填写模型标识' })
      return
    }
    if (!draft.id && !draft.apiKey.trim()) {
      setDraftTestFeedback({ ok: false, message: '请先填写 API Key 再测试' })
      return
    }
    setTestingId('draft')
    setDraftTestFeedback(null)
    try {
      const result = await testAIModel({
        id: draft.id,
        name: draft.name.trim() || draft.modelId.trim(),
        baseUrl: draft.baseUrl.trim(),
        modelId: draft.modelId.trim(),
        apiKey: draft.apiKey.trim() || undefined,
      })
      setDraftTestFeedback({ ok: true, message: result.message })
    } catch (error) {
      setDraftTestFeedback({ ok: false, message: error instanceof Error ? error.message : '连接测试失败' })
    } finally {
      setTestingId(null)
    }
  }

  async function handleSaveDraft() {
    const budget = validateDraft()
    if (!budget || saving) return
    setSaving(true)
    try {
      const payload = {
        name: draft.name.trim(),
        baseUrl: draft.baseUrl.trim(),
        modelId: draft.modelId.trim(),
        ...(draft.apiKey.trim() ? { apiKey: draft.apiKey.trim() } : {}),
        enabled: draft.enabled,
        supportsThinking: draft.supportsThinking,
        supportsVision: draft.supportsVision,
        contextWindow: budget.contextWindow,
        maxOutputTokens: budget.maxOutputTokens,
      }
      if (draft.id) {
        const res = await updateAIModel(draft.id, payload)
        if (!payload.enabled && activeModel === draft.id) {
          setActiveModel(res.activeModelId)
        }
        toast('已更新模型配置', 'ok')
      } else {
        await createAIModel(payload)
        toast('已添加模型配置', 'ok')
      }
      setModelDialogOpen(false)
      await refreshModels()
    } catch (error) {
      toast(error instanceof Error ? error.message : '保存失败', 'error')
    } finally {
      setSaving(false)
    }
  }

  async function handleTestSaved(model: AIModelConfig) {
    setTestingId(model.id)
    try {
      const result = await testAIModel({ id: model.id, name: model.name })
      toast(result.message, 'ok')
    } catch (error) {
      toast(error instanceof Error ? error.message : '连接测试失败', 'error')
    } finally {
      setTestingId(null)
    }
  }

  async function handleToggleEnabled(model: AIModelConfig) {
    setBusyId(model.id)
    try {
      const res = await updateAIModel(model.id, { enabled: !model.enabled })
      if (model.enabled && currentActiveId === model.id) {
        setActiveModel(res.activeModelId)
      }
      await refreshModels()
      toast(model.enabled ? '已停用该模型' : '已启用该模型', 'ok')
    } catch (error) {
      toast(error instanceof Error ? error.message : '操作失败', 'error')
    } finally {
      setBusyId(null)
    }
  }

  async function handleSetActive(model: AIModelConfig) {
    if (!model.enabled || model.id === currentActiveId) return
    setActiveModel(model.id)
    queryClient.setQueryData(['ai-models', owner ?? 'guest'], (prev: { activeModelId: string; models: AIModelConfig[] } | undefined) =>
      prev ? { ...prev, activeModelId: model.id } : prev,
    )
    toast(`已切换当前模型为 ${model.name}`, 'ok')
  }

  async function handleDeleteConfirmed() {
    if (!deleteTarget || saving) return
    setSaving(true)
    try {
      const res = await deleteAIModel(deleteTarget.id)
      if (currentActiveId === deleteTarget.id) {
        setActiveModel(res.activeModelId)
      }
      setDeleteTarget(null)
      await refreshModels()
      toast('已删除模型配置', 'ok')
    } catch (error) {
      toast(error instanceof Error ? error.message : '删除失败', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div id="ai-models" style={{ scrollMarginTop: 80 }}>
      <div className="space-y-3">
        {models.map((model) => {
          const isActive = model.id === currentActiveId
          const isTesting = testingId === model.id
          const isBusy = busyId === model.id
          return (
            <div
              key={model.id}
              className="rounded-xl p-3.5"
              style={{
                background: 'var(--cream)',
                border: `1px solid ${isActive ? 'var(--grape)' : 'var(--line)'}`,
                opacity: model.enabled ? 1 : 0.72,
              }}
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-[13px] font-bold" style={{ color: 'var(--ink)' }}>
                      {model.name}
                    </span>
                    {model.isDefault && (
                      <span
                        className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                        style={{ background: 'var(--card)', color: 'var(--ink-faint)', border: '1px solid var(--line)' }}
                      >
                        默认
                      </span>
                    )}
                    {isActive && (
                      <span
                        className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                        style={{ background: 'var(--grape-soft)', color: 'var(--grape)' }}
                      >
                        当前使用
                      </span>
                    )}
                    {!model.enabled && (
                      <span
                        className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                        style={{ background: 'var(--card)', color: 'var(--ink-faint)', border: '1px solid var(--line)' }}
                      >
                        已停用
                      </span>
                    )}
                  </div>
                  <p className="mt-1 break-all text-[12px]" style={{ color: 'var(--ink-faint)' }}>
                    {model.modelId} · 上下文 {formatTokens(model.contextWindow)} / 输出 {formatTokens(model.maxOutputTokens)}
                    {model.hasApiKey ? ' · 已配置 Key' : ' · 未配置 Key'}
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    <span
                      className="rounded-full px-2 py-0.5 text-[11px]"
                      style={{ background: 'var(--card)', color: 'var(--ink-faint)', border: '1px solid var(--line)' }}
                    >
                      {model.supportsThinking ? '支持思考强度' : '无思考强度调节'}
                    </span>
                    <span
                      className="rounded-full px-2 py-0.5 text-[11px]"
                      style={{ background: 'var(--card)', color: 'var(--ink-faint)', border: '1px solid var(--line)' }}
                    >
                      {model.supportsVision ? '支持视觉' : '仅纯文本'}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:justify-end">
                  {!isActive && model.enabled && (
                    <button
                      type="button"
                      onClick={() => void handleSetActive(model)}
                      className="rounded-full px-3 py-1.5 text-[12px] font-bold v41-btn-clay-ghost"
                    >
                      设为当前
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={(!model.hasApiKey && !USE_MOCK) || isTesting}
                    onClick={() => (model.isDefault ? void handleTestDefault() : void handleTestSaved(model))}
                    className="rounded-full px-3 py-1.5 text-[12px] font-bold v41-btn-clay-ghost"
                  >
                    {isTesting ? '测试中…' : '测试连接'}
                  </button>
                  {model.isDefault ? (
                    <button
                      type="button"
                      onClick={openDefaultKeyDialog}
                      className="rounded-full px-3 py-1.5 text-[12px] font-bold text-white v41-btn-grape"
                    >
                      配置 Key
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleEnabled(model)}
                        className="rounded-full px-3 py-1.5 text-[12px] font-bold v41-btn-clay-ghost"
                      >
                        {model.enabled ? '停用' : '启用'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditDialog(model)}
                        className="rounded-full px-3 py-1.5 text-[12px] font-bold v41-btn-clay-ghost"
                      >
                        编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(model)}
                        className="rounded-full px-3 py-1.5 text-[12px] font-bold"
                        style={{ color: 'var(--err)', border: '1px solid var(--err)', background: 'transparent' }}
                      >
                        删除
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          )
        })}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={openCreateDialog}
          className="rounded-full px-4 py-2 text-[12px] font-bold text-white v41-btn-grape"
        >
          + 新增模型配置
        </button>
        <span className="text-[12px]" style={{ color: 'var(--ink-faint)' }}>
          支持任意 OpenAI 兼容接口（密钥加密保存，不回显明文）
        </span>
      </div>

      <Modal
        open={defaultDialogOpen}
        disablePointerDismissal
        title="DeepSeek V4.1 Flash API Key"
        onClose={() => setDefaultDialogOpen(false)}
        footer={
          <>
            <button
              type="button"
              className="bh-btn bh-btn-ghost"
              disabled={testingId === DEFAULT_AI_MODEL_ID || (!defaultKeyDraft.trim() && !settings?.hasAIKey && !USE_MOCK)}
              onClick={() => void handleTestDefault(defaultKeyDraft)}
            >
              {testingId === DEFAULT_AI_MODEL_ID ? '测试中…' : '测试连接'}
            </button>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setDefaultDialogOpen(false)}>
              取消
            </button>
            <button type="button" className="bh-btn bh-btn-grape" disabled={saving} onClick={() => void handleSaveDefaultKey()}>
              保存
            </button>
          </>
        }
      >
        <div className="bh-field">
          <label htmlFor="ai-key">API Key</label>
          <input
            id="ai-key"
            type="password"
            autoComplete="new-password"
            spellCheck={false}
            className="bh-input"
            placeholder="sk-..."
            value={defaultKeyDraft}
            onChange={(e) => setDefaultKeyDraft(e.target.value)}
          />
        </div>
        <p className="bh-hint">{USE_MOCK ? '仅保存在本机浏览器。' : '输入新 Key 后保存可替换，留空并保存可移除。'}</p>
        {defaultTestFeedback && (
          <p
            className="mt-2 rounded-xl px-3 py-2 text-[12px]"
            role="status"
            style={{
              background: defaultTestFeedback.ok ? 'var(--grape-soft)' : 'rgba(239,68,68,0.1)',
              color: defaultTestFeedback.ok ? 'var(--grape)' : 'var(--err)',
              border: `1px solid ${defaultTestFeedback.ok ? 'var(--grape)' : 'var(--err)'}`,
            }}
          >
            {defaultTestFeedback.message}
          </p>
        )}
      </Modal>

      <Modal
        open={modelDialogOpen}
        disablePointerDismissal
        title={draft.id ? '编辑模型配置' : '新增模型配置'}
        onClose={() => setModelDialogOpen(false)}
        footer={
          <>
            <button
              type="button"
              className="bh-btn bh-btn-ghost"
              disabled={testingId === 'draft'}
              onClick={() => void handleTestDraft()}
            >
              {testingId === 'draft' ? '测试中…' : '测试连接'}
            </button>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setModelDialogOpen(false)}>
              取消
            </button>
            <button type="button" className="bh-btn bh-btn-grape" disabled={saving} onClick={() => void handleSaveDraft()}>
              保存
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="bh-field">
            <label htmlFor="model-name">配置名称</label>
            <input
              id="model-name"
              className="bh-input"
              maxLength={40}
              placeholder="例如：OpenAI GPT-4.1 Mini"
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </div>
          <div className="bh-field">
            <label htmlFor="model-base-url">接口地址（Base URL）</label>
            <input
              id="model-base-url"
              className="bh-input"
              maxLength={255}
              spellCheck={false}
              placeholder="https://api.openai.com/v1"
              value={draft.baseUrl}
              onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
            />
          </div>
          <div className="bh-field">
            <label htmlFor="model-id">模型标识（Model ID）</label>
            <input
              id="model-id"
              className="bh-input"
              maxLength={120}
              spellCheck={false}
              placeholder="gpt-4.1-mini"
              value={draft.modelId}
              onChange={(e) => setDraft({ ...draft, modelId: e.target.value })}
            />
          </div>
          <div className="bh-field">
            <label htmlFor="model-api-key">API Key</label>
            <input
              id="model-api-key"
              type="password"
              autoComplete="new-password"
              spellCheck={false}
              className="bh-input"
              placeholder={draft.id && draft.hasApiKey ? '留空保持原有密钥不变' : 'sk-...'}
              value={draft.apiKey}
              onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="bh-field">
              <label htmlFor="model-context-window">上下文长度</label>
              <input
                id="model-context-window"
                type="number"
                min={4096}
                max={2000000}
                step={1024}
                className="bh-input"
                value={draft.contextWindow}
                onChange={(e) => setDraft({ ...draft, contextWindow: e.target.value })}
              />
            </div>
            <div className="bh-field">
              <label htmlFor="model-max-output">最大输出长度</label>
              <input
                id="model-max-output"
                type="number"
                min={512}
                max={131072}
                step={512}
                className="bh-input"
                value={draft.maxOutputTokens}
                onChange={(e) => setDraft({ ...draft, maxOutputTokens: e.target.value })}
              />
            </div>
          </div>
          <div className="flex flex-wrap pt-1 text-[12px]" style={{ color: 'var(--ink)', gap: '10px 18px' }}>
            <label className="flex cursor-pointer items-center whitespace-nowrap" style={{ gap: 6 }}>
              <input
                type="checkbox"
                checked={draft.supportsThinking}
                onChange={(e) => setDraft({ ...draft, supportsThinking: e.target.checked })}
              />
              支持思考强度调节
            </label>
            <label className="flex cursor-pointer items-center whitespace-nowrap" style={{ gap: 6 }}>
              <input
                type="checkbox"
                checked={draft.supportsVision}
                onChange={(e) => setDraft({ ...draft, supportsVision: e.target.checked })}
              />
              支持图片视觉理解
            </label>
            <label className="flex cursor-pointer items-center whitespace-nowrap" style={{ gap: 6 }}>
              <input
                type="checkbox"
                checked={draft.enabled}
                onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
              />
              启用该模型
            </label>
          </div>
          {draftTestFeedback && (
            <p
              className="rounded-xl px-3 py-2 text-[12px]"
              role="status"
              style={{
                background: draftTestFeedback.ok ? 'var(--grape-soft)' : 'rgba(239,68,68,0.1)',
                color: draftTestFeedback.ok ? 'var(--grape)' : 'var(--err)',
                border: `1px solid ${draftTestFeedback.ok ? 'var(--grape)' : 'var(--err)'}`,
              }}
            >
              {draftTestFeedback.message}
            </p>
          )}
        </div>
      </Modal>

      <Modal
        open={deleteTarget !== null}
        title="删除模型配置"
        onClose={() => setDeleteTarget(null)}
        footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setDeleteTarget(null)}>
              取消
            </button>
            <button
              type="button"
              className="bh-btn bh-btn-grape"
              style={{ background: 'var(--err)', boxShadow: '0 4px 12px -4px rgba(239,68,68,.45)' }}
              disabled={saving}
              onClick={() => void handleDeleteConfirmed()}
            >
              确定删除
            </button>
          </>
        }
      >
        <p className="bh-modal-text">
          确定删除「{deleteTarget?.name}」吗？若该模型为当前默认使用，将自动切回 DeepSeek V4.1 Flash。
        </p>
      </Modal>
    </div>
  )
}
