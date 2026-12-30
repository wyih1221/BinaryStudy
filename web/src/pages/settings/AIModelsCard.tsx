import { DropdownSelect } from '../../components/DropdownSelect'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  DEFAULT_MAX_OUTPUT,
  createAIModel,
  deleteAIModel,
  listAIModels,
  savePracticeGradingModel,
  testAIModel,
  updateAIModel,
} from '../../api/aiModels'
import type { AIModelConfig } from '../../api/types'
import { Modal } from '../../components/Modal'
import { USE_MOCK } from '../../lib/token'
import { toast } from '../../lib/toast'
import { useAuth } from '../../stores/auth'
import { useAssistantModel, useAssistantOrchestration, useSetAssistantModel } from '../../stores/assistant'
import { SettingsCard } from './SettingsCard'
import styles from './AIModelsCard.module.css'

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
    baseUrl: '',
    modelId: '',
    apiKey: '',
    hasApiKey: false,
    enabled: true,
    supportsThinking: false,
    supportsVision: false,
    contextWindow: '',
    maxOutputTokens: String(DEFAULT_MAX_OUTPUT),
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

export function AIModelsCard({ children }: { children: ReactNode }) {
  const owner = useAuth((s) => s.user?.id)
  const queryClient = useQueryClient()
  const activeModel = useAssistantModel()
  const setActiveModel = useSetAssistantModel()
  const orchestration = useAssistantOrchestration()

  const [modelDialogOpen, setModelDialogOpen] = useState(false)
  const [draft, setDraft] = useState<ModelDraft>(emptyDraft)
  const [draftTestFeedback, setDraftTestFeedback] = useState<TestFeedback>(null)
  const feedbackRef = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (draftTestFeedback) feedbackRef.current?.scrollIntoView({ block: 'nearest' })
  }, [draftTestFeedback])

  const [deleteTarget, setDeleteTarget] = useState<AIModelConfig | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [testingId, setTestingId] = useState<string | null>(null)
  const [savingGradingModel, setSavingGradingModel] = useState(false)

  const modelsQuery = useQuery({
    queryKey: ['ai-models', owner ?? 'guest'],
    queryFn: listAIModels,
  })

  const models = modelsQuery.data?.models ?? []
  const gradingModel = modelsQuery.data?.practiceGradingModelId ?? ''
  const gradingOptions = models.filter((model) => model.enabled && model.hasApiKey)
  const gradingModelUnavailable = Boolean(gradingModel) && !gradingOptions.some((model) => model.id === gradingModel)
  const currentActiveId = models.some((model) => model.id === activeModel && model.enabled)
    ? activeModel
    : modelsQuery.data?.activeModelId

  async function refreshModels() {
    await queryClient.invalidateQueries({ queryKey: ['ai-models'] })
  }

  async function changeGradingModel(id: string) {
    setSavingGradingModel(true)
    try {
      await savePracticeGradingModel(id)
      await refreshModels()
      toast('默认 AI 判题模型已保存', 'ok')
    } catch (error) {
      toast(error instanceof Error ? error.message : '保存判题模型失败', 'error')
    } finally {
      setSavingGradingModel(false)
    }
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
    const cw = Number(draft.contextWindow)
    if (!Number.isInteger(cw) || cw < 4096 || cw > 2000000) {
      setDraftTestFeedback({ ok: false, message: '请配置模型上下文长度（4096 至 2000000）' })
      return null
    }
    const mo = Math.max(512, Math.min(131072, Number.parseInt(draft.maxOutputTokens, 10) || DEFAULT_MAX_OUTPUT))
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
      setDraftTestFeedback({ ok: result.toolsVerified, message: result.message })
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
      toast(result.message, result.toolsVerified ? 'ok' : 'error')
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
    <SettingsCard
      id="ai-models"
      title="AI 服务"
      desc={USE_MOCK ? "演示模式 · 配置仅保存在本机浏览器" : undefined}
      action={
        <button type="button" onClick={openCreateDialog} className={`${styles.addBtn} v41-btn-grape`}>
          + 新增模型
        </button>
      }
    >
      <div className={styles.list}>
        {modelsQuery.isSuccess && <div className="bh-field">
          <label htmlFor="practice-grading-model">默认 AI 判题模型</label>
          <DropdownSelect id="practice-grading-model" label="默认 AI 判题模型" className="w-full" value={gradingModel} disabled={savingGradingModel}
            items={[
              { value: '', label: '未选择' },
              ...(gradingModelUnavailable ? [{ value: gradingModel, label: '已选模型不可用', disabled: true }] : []),
              ...gradingOptions.map((model) => ({ value: model.id, label: model.name })),
            ]}
            onValueChange={(nextValue) => void changeGradingModel(nextValue)} />
          <p className="bh-hint">综合题交卷后，题目和作答会发送给此模型判题。</p>
        </div>}
        {modelsQuery.isPending && <p className={styles.headerHint}>正在加载模型配置…</p>}
        {modelsQuery.isError && <p className={styles.headerHint} role="alert">加载模型配置失败，请刷新后重试。</p>}
        {modelsQuery.isSuccess && models.length === 0 && (
          <p className={styles.headerHint}>还没有模型。点击「新增模型」填写接口地址、模型标识和 API Key。</p>
        )}
        {models.map((model) => {
          const isTesting = testingId === model.id
          const isBusy = busyId === model.id
          const metaText = [
            model.modelId,
            `${formatTokens(model.contextWindow)} / ${formatTokens(model.maxOutputTokens)}`,
            model.supportsThinking ? '思考强度' : '无思考调节',
            model.supportsVision ? '视觉' : '纯文本',
            model.hasApiKey ? '已配置 Key' : '未配置 Key',
          ].join(' · ')

          return (
            <div
              key={model.id}
              className={[
                styles.item,
                !model.enabled ? styles.itemDisabled : '',
              ].filter(Boolean).join(' ')}
            >
              <div className={styles.info}>
                <div className={styles.titleRow}>
                  <span className={styles.name}>{model.name}</span>
                  {!model.enabled && <span className={styles.badge}>已停用</span>}
                </div>
                <p className={styles.meta}>{metaText}</p>
              </div>

              <div className={styles.actions}>
                <button
                  type="button"
                  disabled={(!model.hasApiKey && !USE_MOCK) || isTesting}
                  onClick={() => void handleTestSaved(model)}
                  className={`${styles.actionBtn} v41-btn-clay-ghost`}
                >
                  {isTesting ? '测试中…' : '测试连接'}
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleToggleEnabled(model)}
                  className={`${styles.actionBtn} v41-btn-clay-ghost`}
                >
                  {model.enabled ? '停用' : '启用'}
                </button>
                <button
                  type="button"
                  onClick={() => openEditDialog(model)}
                  className={`${styles.actionBtn} v41-btn-clay-ghost`}
                >
                  编辑
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(model)}
                  className={styles.dangerBtn}
                >
                  删除
                </button>
              </div>
            </div>
          )
        })}
      </div>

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
        <div className={styles.formStack}>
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
          <div className={styles.budgetGrid}>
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
                onChange={(e) => {
                  setDraftTestFeedback(null)
                  setDraft({ ...draft, contextWindow: e.target.value })
                }}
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
          <div className={styles.checkGroup}>
            <label className={styles.checkLabel}>
              <input
                type="checkbox"
                checked={draft.supportsThinking}
                onChange={(e) => setDraft({ ...draft, supportsThinking: e.target.checked })}
              />
              支持思考强度调节
            </label>
            <label className={styles.checkLabel}>
              <input
                type="checkbox"
                checked={draft.supportsVision}
                onChange={(e) => setDraft({ ...draft, supportsVision: e.target.checked })}
              />
              支持图片视觉理解
            </label>
            <label className={styles.checkLabel}>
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
              className={`${styles.feedback} ${draftTestFeedback.ok ? styles.feedbackOk : styles.feedbackErr}`}
              ref={feedbackRef}
              role="status"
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
              className={`bh-btn bh-btn-grape ${styles.deleteConfirmBtn}`}
              disabled={saving}
              onClick={() => void handleDeleteConfirmed()}
            >
              确定删除
            </button>
          </>
        }
      >
        <p className="bh-modal-text">
          确定删除「{deleteTarget?.name}」吗？删除当前模型后，将使用列表中首个已启用的模型。
        </p>
      </Modal>
      <section className={styles.orchestration} aria-labelledby="orchestration-title">
        <h3 id="orchestration-title">编排模式</h3>
        <div className={styles.orchestrationRows}>
          {([
            ['planner', '编排模型', '理解任务、调用工具并拟定答案。'],
            ['writer', '输出模型', '接收编排模型拟好的文本，整理成最终回复。'],
          ] as const).map(([role, label, description]) => {
            const selected = orchestration.config?.[role] ?? ''
            const enabled = models.filter((model) => model.enabled)
            const unavailable = selected !== '' && !enabled.some((model) => model.id === selected)
            return (
              <label className={styles.orchestrationRow} key={role}>
                <span className={styles.info}>
                  <span className={styles.name}>{label}</span>
                  <span className={styles.meta}>{description}</span>
                </span>
                <DropdownSelect label={label} className={styles.orchestrationSelect} value={selected}
                  items={[
                    { value: '', label: '请选择模型' },
                    ...(unavailable ? [{ value: selected, label: '所选模型已停用或删除', disabled: true }] : []),
                    ...enabled.map((model) => ({ value: model.id, label: model.name })),
                  ]}
                  onValueChange={(nextValue) => orchestration.setModel(role, nextValue)} />
              </label>
            )
          })}
        </div>
      </section>
      {children}
    </SettingsCard>
  )
}
