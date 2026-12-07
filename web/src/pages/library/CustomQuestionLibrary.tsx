import { useEffect, useRef, useState } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  customQuestionApi, customQuestionPageSize, customQuestionTypes, customSubjects,
} from '../../api/customQuestions'
import type { CustomQuestion, CustomQuestionFilters, CustomQuestionInput } from '../../api/customQuestions'
import { USE_MOCK } from '../../api/http'
import { Modal } from '../../components/Modal'
import { Skeleton, SkeletonBlock } from '../../components/Skeleton/Skeleton'
import { Pagination } from '../../components/Pagination'
import { QuestionTags } from '../../components/QuestionTags'
import { toast } from '../../lib/toast'
import { useAuth } from '../../stores/auth'
import { blankCustomQuestion, CustomQuestionEditor } from './CustomQuestionEditor'
import styles from './CustomQuestions.module.css'

const initialFilters: CustomQuestionFilters = {
  keyword: '', subject: '', chapter: '', type: '', difficulty: '', topic: '', sort: 'newest',
}

type EditorState = { title: string; initial: CustomQuestionInput; id?: number }

function draftFrom({ type, subject, chapter, difficulty, stem, topics, options, answer,
  referenceAnswer, scorePoints, analysis, source }: CustomQuestion): CustomQuestionInput {
  return { type, subject, chapter, difficulty, stem, topics, options, answer, referenceAnswer, scorePoints, analysis, source }
}

export function CustomQuestionLibrary() {
  const userId = useAuth((state) => state.user?.id)
  const client = useQueryClient()
  const listKey = ['custom-questions', userId]
  const [filters, setFilters] = useState(initialFilters)
  const [search, setSearch] = useState(initialFilters)
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<number | null>(null)
  const [editor, setEditor] = useState<EditorState | null>(null)
  const [pendingDelete, setPendingDelete] = useState<CustomQuestion | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const listTop = useRef<HTMLDivElement>(null)

  const list = useQuery({
    queryKey: [...listKey, search, page],
    queryFn: () => customQuestionApi.list(search, page),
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
    setSearch(next)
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

  if (USE_MOCK) {
    return <div className={styles.empty}>自建题保存在账号下。启用真实后端后即可使用「我的题库」。</div>
  }

  const question = detail.data
  const hasFilters = Object.entries(search).some(([key, value]) => key !== 'sort' && value)
  return (
    <section className={styles.panel} aria-label="我的题库">
      <header className={styles.heading}>
        <div>
          <h2>我的题库</h2>
          <p>{list.data ? (hasFilters ? '筛选结果 ' : '共 ') + list.data.total + ' 题' : '仅自己可见'}</p>
        </div>
        <button type="button" className="bh-btn bh-btn-grape"
          onClick={() => setEditor({ title: '新建题目', initial: blankCustomQuestion })}>＋ 新建题目</button>
      </header>

      <form className={styles.filters} onSubmit={(event) => { event.preventDefault(); applyFilters(filters) }}>
        <label className={styles.search}>关键词
          <input className="bh-input" maxLength={100} placeholder="搜题干或解析" value={filters.keyword}
            onChange={(e) => setFilters({ ...filters, keyword: e.target.value })} />
        </label>
        <label>科目
          <select className="bh-input" value={filters.subject} onChange={(e) => setFilters({ ...filters, subject: e.target.value })}>
            <option value="">全部科目</option>
            {customSubjects.map((name) => <option key={name}>{name}</option>)}
          </select>
        </label>
        <label>题型
          <select className="bh-input" value={filters.type} onChange={(e) => setFilters({ ...filters, type: e.target.value })}>
            <option value="">全部题型</option>
            {Object.entries(customQuestionTypes).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
        </label>
        <label>难度
          <select className="bh-input" value={filters.difficulty} onChange={(e) => setFilters({ ...filters, difficulty: e.target.value })}>
            <option value="">全部难度</option>
            {[1, 2, 3, 4, 5].map((value) => <option key={value} value={value}>{value} 级</option>)}
          </select>
        </label>
        <label>章节
          <input className="bh-input" maxLength={100} value={filters.chapter}
            onChange={(e) => setFilters({ ...filters, chapter: e.target.value })} />
        </label>
        <label>知识点
          <input className="bh-input" maxLength={64} placeholder="例如 栈" value={filters.topic}
            onChange={(e) => setFilters({ ...filters, topic: e.target.value })} />
        </label>
        <label>排序
          <select className="bh-input" value={filters.sort}
            onChange={(e) => setFilters({ ...filters, sort: e.target.value === 'oldest' ? 'oldest' : 'newest' })}>
            <option value="newest">最新创建</option><option value="oldest">最早创建</option>
          </select>
        </label>
        <div className={styles.actions}>
          <button type="submit" className="bh-btn bh-btn-grape">筛选</button>
          <button type="button" className="bh-btn bh-btn-ghost" onClick={() => applyFilters(initialFilters)}>重置</button>
        </div>
      </form>

      <div ref={listTop} className={styles.list} aria-busy={list.isFetching}>
        <Skeleton pending={list.isPending || list.isPlaceholderData} label="正在读取自建题" placeholder={
          <div className={styles.list} style={{ marginTop: 0 }}>
            {[0, 1, 2].map(index => <div className={styles.row} key={index}>
              <div className={styles.rowContent} style={{ flex: 1 }}>
                <SkeletonBlock width={110} height={12} /><SkeletonBlock width="62%" height={18} />
              </div>
              <SkeletonBlock width={50} height={36} />
            </div>)}
          </div>
        }>
        {list.isError && <div className={styles.empty}>
          <p role="alert">{list.error.message}</p>
          <button type="button" className="bh-btn bh-btn-ghost" onClick={() => void list.refetch()}>重试</button>
        </div>}
        {!list.isError && list.data?.items.length === 0 && <div className={styles.empty}>
          <b>{hasFilters ? '没有匹配的题目' : '还没有自建题'}</b>
          <p>{hasFilters ? '可以调整筛选条件再试。' : '点击「新建题目」录入第一道题。'}</p>
        </div>}
        {!list.isError && list.data && !list.isPlaceholderData && list.data.items.length > 0 && <>
          <Pagination page={page} pageCount={pageCount} label="自建题分页" onChange={changePage} />
          {list.data.items.map((item) => (
            <article className={styles.row} key={item.id} data-reveal>
              <div className={styles.rowContent}>
                <div className={styles.meta}>
                  <span>{customQuestionTypes[item.type]}</span><span>{item.subject}</span>
                  {item.chapter && <span>{item.chapter}</span>}<span>难度 {item.difficulty}</span>
                </div>
                <button type="button" className={styles.stem} onClick={() => setSelected(item.id)}>{item.stem}</button>
                <QuestionTags topics={item.topics} />
              </div>
              <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setSelected(item.id)}
                aria-label={'查看题目 ' + item.id}>查看</button>
            </article>
          ))}
          <Pagination page={page} pageCount={pageCount} label="自建题分页底部" onChange={changePage} />
        </>}
        </Skeleton>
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
          <Skeleton pending={detail.isPending} label="正在读取题目" placeholder={
            <article className={styles.detail}><SkeletonBlock width={112} height={12} /><SkeletonBlock width="76%" height={18} /></article>
          }>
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
          </Skeleton>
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
