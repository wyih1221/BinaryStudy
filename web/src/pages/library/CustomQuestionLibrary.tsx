import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import {
  customQuestionApi, customQuestionPageSize, customQuestionTypes, customSubjects,
  initialCustomQuestionFilters,
} from '../../api/customQuestions'
import type { CustomQuestion, CustomQuestionFilters, CustomQuestionInput, CustomQuestionType } from '../../api/customQuestions'
import { USE_MOCK } from '../../api/http'
import { Modal } from '../../components/Modal'
import { Pagination } from '../../components/Pagination'
import { QuestionMarkdown } from '../../components/QuestionMarkdown'
import { QuestionTags } from '../../components/QuestionTags'
import tagChipStyles from '../../components/TagChip.module.css'
import { toast } from '../../lib/toast'
import { libraryCustomQuestionPath } from '../../lib/studyRoutes'
import { useAuth } from '../../stores/auth'
import { CustomQuestionEditor } from './CustomQuestionEditor'
import { LibraryFilterPanel } from './LibraryFilterPanel'
import type { TagGroup } from './libraryTagOrder'
import paperStyles from './PracticePaperBuilder.module.css'
import styles from './CustomQuestions.module.css'

const initialFilters = initialCustomQuestionFilters
const SUBJECT_TABS = ['全部', ...customSubjects]
const DIFFICULTY_OPTIONS = [1, 2, 3, 4, 5].map((value) => ({
  value: String(value),
  label: `${value} 级`,
}))
const CUSTOM_TYPE_LABELS = Object.values(customQuestionTypes)
const TYPE_KEY_BY_LABEL = Object.fromEntries(
  Object.entries(customQuestionTypes).map(([key, label]) => [label, key]),
) as Record<string, CustomQuestionType>

type EditorState = { title: string; initial: CustomQuestionInput; id?: number }

function draftFrom({ type, subject, chapter, difficulty, stem, topics, options, answer,
  referenceAnswer, scorePoints, analysis, source }: CustomQuestion): CustomQuestionInput {
  return { type, subject, chapter, difficulty, stem, topics, options, answer, referenceAnswer, scorePoints, analysis, source }
}

export function CustomQuestionLibrary({ filterSlot }: { filterSlot?: HTMLElement | null } = {}) {
  const userId = useAuth((state) => state.user?.id)
  const client = useQueryClient()
  const listKey = ['custom-questions', userId]
  const [filters, setFilters] = useState(initialFilters)
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<number | null>(null)
  const [editor, setEditor] = useState<EditorState | null>(null)
  const [pendingDelete, setPendingDelete] = useState<CustomQuestion | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const listTop = useRef<HTMLDivElement>(null)

  const list = useQuery({
    queryKey: [...listKey, filters, page],
    queryFn: () => customQuestionApi.list(filters, page),
    enabled: Boolean(userId) && !USE_MOCK,
    placeholderData: keepPreviousData,
  })
  const detail = useQuery({
    queryKey: ['custom-question', userId, selected],
    queryFn: () => customQuestionApi.detail(selected!),
    enabled: selected !== null,
  })
  const pageCount = Math.max(1, Math.ceil((list.data?.total ?? 0) / customQuestionPageSize))

  useEffect(() => {
    if (list.data && !list.isPlaceholderData && page > pageCount) setPage(pageCount)
  }, [list.data, list.isPlaceholderData, page, pageCount])

  function openEditor(question: CustomQuestion, duplicate = false) {
    setSelected(null)
    setEditor({
      initial: draftFrom(question),
      title: duplicate ? '复制题目' : '编辑题目',
      id: duplicate ? undefined : question.id,
    })
  }

  function applyFilters(next: CustomQuestionFilters) {
    setFilters(next)
    setPage(1)
  }

  function changePage(next: number) {
    setPage(next)
    listTop.current?.scrollIntoView({ block: 'start' })
  }

  async function save(input: CustomQuestionInput) {
    if (!editor) return
    const saved = editor.id
      ? await customQuestionApi.update(editor.id, input)
      : await customQuestionApi.create(input)
    client.setQueryData(['custom-question', userId, saved.id], saved)
    setEditor(null)
    if (!editor.id) applyFilters(initialFilters)
    void client.invalidateQueries({ queryKey: listKey })
    toast(editor.id ? '题目已更新' : '题目已保存', 'ok')
  }

  async function remove() {
    if (!pendingDelete || deleting) return
    setDeleting(true)
    setDeleteError('')
    try {
      await customQuestionApi.remove(pendingDelete.id)
      client.removeQueries({ queryKey: ['custom-question', userId, pendingDelete.id] })
      setPendingDelete(null)
      void client.invalidateQueries({ queryKey: listKey })
      toast('题目已删除', 'ok')
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : '删除失败，请重试')
    } finally {
      setDeleting(false)
    }
  }

  const topicGroups = useMemo<TagGroup[]>(() => {
    const bySubject = new Map<string, Set<string>>()
    for (const item of list.data?.items ?? []) {
      if (!item.topics.length) continue
      const set = bySubject.get(item.subject) ?? new Set<string>()
      for (const topic of item.topics) set.add(topic)
      bySubject.set(item.subject, set)
    }
    if (filters.topic) {
      const targetSubject = filters.subject || '已选知识点'
      const set = bySubject.get(targetSubject) ?? new Set<string>()
      set.add(filters.topic)
      bySubject.set(targetSubject, set)
    }
    return [...bySubject.entries()].map(([subject, values]) => ({
      subject,
      values: [...values].sort((a, b) => a.localeCompare(b, 'zh-CN')),
    }))
  }, [list.data?.items, filters.topic, filters.subject])

  const hasFilters = Object.entries(filters).some(([key, value]) => key !== 'sort' && value)

  const filterPanel = (
    <LibraryFilterPanel
      bare={Boolean(filterSlot)}
      subjects={SUBJECT_TABS}
      subject={filters.subject || '全部'}
      onSubjectChange={(next) => applyFilters({ ...filters, subject: next === '全部' ? '' : next })}
      showFavorites={false}
      difficultyOptions={DIFFICULTY_OPTIONS}
      selectedDifficulties={filters.difficulty ? [filters.difficulty] : []}
      onToggleDifficulty={(val) =>
        applyFilters({ ...filters, difficulty: filters.difficulty === val ? '' : val })
      }
      topicGroups={topicGroups}
      selectedTopics={filters.topic ? [filters.topic] : []}
      onToggleTopic={(val) => applyFilters({ ...filters, topic: filters.topic === val ? '' : val })}
      years={[]}
      selectedYears={[]}
      onToggleYear={() => {}}
      questionTypes={CUSTOM_TYPE_LABELS}
      selectedTypes={filters.type ? [customQuestionTypes[filters.type as CustomQuestionType]] : []}
      onToggleType={(label) => {
        const key = TYPE_KEY_BY_LABEL[label] ?? ''
        applyFilters({ ...filters, type: filters.type === key ? '' : key })
      }}
      onApplyTags={({ topics, types }) => {
        const nextTopic = topics.find((t) => t !== filters.topic) ?? topics[0] ?? ''
        const currentTypeLabel = filters.type ? customQuestionTypes[filters.type as CustomQuestionType] : ''
        const nextTypeLabel = types.find((t) => t !== currentTypeLabel) ?? types[0] ?? ''
        applyFilters({
          ...filters,
          topic: nextTopic,
          type: nextTypeLabel ? (TYPE_KEY_BY_LABEL[nextTypeLabel] ?? '') : '',
        })
      }}
      keyword={filters.keyword}
      onKeywordChange={(value) => applyFilters({ ...filters, keyword: value })}
      searchPlaceholder="搜索题干、章节或解析"
      hasFilter={hasFilters}
      onReset={() => applyFilters(initialFilters)}
      resultCount={USE_MOCK ? 0 : (list.data?.total ?? 0)}
    />
  )

  if (USE_MOCK) {
    return (
      <section aria-label="我的题库">
        {filterSlot ? createPortal(filterPanel, filterSlot) : filterPanel}
        <div className={styles.empty}>自建题保存在账号下。启用真实后端后即可使用「我的题库」。</div>
      </section>
    )
  }

  const question = detail.data
  const items = list.data?.items ?? []
  return (
    <section aria-label="我的题库">
      {filterSlot ? createPortal(filterPanel, filterSlot) : filterPanel}

      <div ref={listTop} className={paperStyles.listSection} aria-busy={list.isFetching}>
        {list.isError && (
          <div className="bh-empty">
            <b role="alert">{list.error.message}</b>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => void list.refetch()}>重试</button>
          </div>
        )}
        {!list.isError && list.data && items.length === 0 && (
          <div className="bh-empty">
            <b>{hasFilters ? '没有匹配的题目' : '还没有自建题'}</b>
            {hasFilters ? '可以调整筛选条件再试。' : '点击右上角「＋ 新建题目」录入第一道题。'}
            {hasFilters && (
              <button type="button" className="bh-btn bh-btn-ghost" onClick={() => applyFilters(initialFilters)}>重置筛选</button>
            )}
          </div>
        )}
        {!list.isError && list.data && !list.isPlaceholderData && items.length > 0 && (
          <>
            <div className={paperStyles.listCard}>
              <div className="bh-lib-list">
                {items.map((item) => (
                  <div className="bh-lib-item" key={item.id} style={{ justifyContent: 'space-between' }}>
                    <Link className="bh-lib-main min-w-0 overflow-hidden" to={libraryCustomQuestionPath(item.id)}>
                      <QuestionMarkdown className="bh-lib-stem" text={item.stem} singleLine />
                      <span className={paperStyles.questionTags}>
                        <span className={tagChipStyles.chip}>难度 {item.difficulty}</span>
                        <span className={tagChipStyles.chip} data-tone="blue">{item.subject}</span>
                        <span className={tagChipStyles.chip} data-tone="orange">{customQuestionTypes[item.type]}</span>
                        {item.chapter && (
                          <span className={tagChipStyles.chip} data-tone="orange">{item.chapter}</span>
                        )}
                        {item.topics.map((topic) => (
                          <span key={topic} className={tagChipStyles.chip} data-tone="blue" title={topic}>{topic}</span>
                        ))}
                      </span>
                    </Link>
                    <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setSelected(item.id)}
                      aria-label={'管理题目 ' + item.id}>管理</button>
                  </div>
                ))}
              </div>
              <Pagination
                variant="library"
                page={page}
                pageCount={pageCount}
                label="自建题分页"
                onChange={changePage}
              />
            </div>
          </>
        )}
      </div>

      {selected !== null && (
        <Modal open title="题目详情" onClose={() => setSelected(null)} footer={question && <>
          <button type="button" className={styles.discard} onClick={() => {
            setSelected(null)
            setDeleteError('')
            setPendingDelete(question)
          }}>删除</button>
          <button type="button" className="bh-btn bh-btn-ghost" onClick={() => openEditor(question, true)}>复制</button>
          <button type="button" className="bh-btn bh-btn-grape" onClick={() => openEditor(question)}>编辑</button>
        </>}>
          {detail.isError && <p role="alert">{detail.error.message}</p>}
          {question && <article className={styles.detail}>
            <div className={styles.meta}>
              <span>{customQuestionTypes[question.type]}</span><span>{question.subject}</span>
              {question.chapter && <span>{question.chapter}</span>}<span>难度 {question.difficulty}</span>
            </div>
            <QuestionTags topics={question.topics} />
            <p>{question.stem}</p>
            {question.options && <ul>{question.options.map((item) => <li key={item.key}
              data-correct={item.key === question.answer}>{item.key}. {item.text}</li>)}</ul>}
            {question.answer && <p><b>答案</b> {question.answer === 'true' ? '正确' : question.answer === 'false' ? '错误' : question.answer}</p>}
            {question.referenceAnswer && <p><b>参考答案</b> {question.referenceAnswer}</p>}
            {question.scorePoints && <div><b>评分点</b><ol>{question.scorePoints.map((point, index) =>
              <li key={index}>{point}</li>)}</ol></div>}
            {question.analysis && <p><b>解析</b> {question.analysis}</p>}
            {question.source && <p><b>来源</b> {question.source}</p>}
          </article>}
        </Modal>
      )}
      {editor && <CustomQuestionEditor initial={editor.initial} title={editor.title} onClose={() => setEditor(null)} onSave={save} />}
      {pendingDelete && (
        <Modal open title="删除这道题？" onClose={() => { if (!deleting) setPendingDelete(null) }} footer={<>
          <button type="button" className="bh-btn bh-btn-ghost" disabled={deleting}
            onClick={() => setPendingDelete(null)}>取消</button>
          <button type="button" className="bh-btn bh-btn-grape" disabled={deleting} onClick={() => void remove()}>
            {deleting ? '正在删除…' : '确认删除'}
          </button>
        </>}>
          <p className={styles.deleteStem}>{pendingDelete.stem}</p>
          <p>删除后无法恢复。</p>
          {deleteError && <p role="alert">{deleteError}</p>}
        </Modal>
      )}
    </section>
  )
}
