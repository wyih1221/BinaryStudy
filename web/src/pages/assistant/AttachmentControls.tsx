import { useEffect, useMemo, useState, type ClipboardEvent, type Dispatch, type SetStateAction } from 'react'
import { Modal } from '../../components/Modal'
import { readAttachment, uploadAttachment, type ChatReference } from './assistantApi'
import { checkFile, MAX_MESSAGE, MAX_REFERENCES, messageOverflow, pastedFile, restoreText } from './fileAttachment'
import styles from './AttachmentControls.module.css'

type Upload = { file: File; original?: string; pasted?: string }

export function useAttachments(scope: string | null, text: string, setText: Dispatch<SetStateAction<string>>) {
  const [references, setReferences] = useState<ChatReference[]>([])
  const [queue, setQueue] = useState<Upload[]>([])
  const [failure, setFailure] = useState('')
  const [budgetError, setBudgetError] = useState('')
  const current = queue[0]
  const overflow = useMemo(() => messageOverflow(text), [text])
  const full = references.length >= MAX_REFERENCES

  function reset(items: ChatReference[] = []) {
    setQueue([])
    setReferences(items)
    setFailure('')
    setBudgetError('')
  }

  useEffect(() => reset(), [scope])

  function discard() {
    setQueue(items => items.slice(1))
    setFailure('')
  }

  useEffect(() => {
    if (!current || failure) return
    if (full) {
      setFailure(`已引用 ${MAX_REFERENCES} 项，请移除一项后重试。`)
      return
    }
    const controller = new AbortController()
    async function process() {
      try {
        checkFile(current.file, current.original ?? current.pasted)
        const ref = await uploadAttachment(current.file, controller.signal)
        if (controller.signal.aborted) return
        setReferences(items => [...items, ref])
        if (current.original !== undefined) {
          setText(value => value === current.original ? '' : value)
          setBudgetError('')
        }
        discard()
      } catch (error) {
        if (!controller.signal.aborted) setFailure(error instanceof Error ? error.message : '上传失败，请重试。')
      }
    }
    void process()
    return () => controller.abort()
  }, [current, failure, full, setText])

  function onPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const pasted = event.clipboardData.getData('text/plain')
    const file = pastedFile(pasted)
    if (!file) return
    event.preventDefault()
    setQueue(items => [...items, { file, pasted }])
  }

  function onRemove(kind: ChatReference['kind'], id: string) {
    setReferences(items => items.filter(item => item.kind !== kind || item.id !== id))
  }

  function onRestore(ref: ChatReference, content: string) {
    setText(restoreText(text, content))
    onRemove(ref.kind, ref.id)
  }

  const controls = current ? (
    <div className={styles.notice} role={failure ? 'alert' : 'status'}>
      <span>{current.file.name} · {failure || '正在上传并解析…'}{queue.length > 1 && `（另有 ${queue.length - 1} 项待处理）`}</span>
      {failure && <>
        <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setFailure('')}>重试</button>
        <button type="button" className="bh-btn bh-btn-ghost" onClick={discard}>取消上传</button>
        {current.pasted && <details><summary>查看待处理文本</summary><div className={styles.source}>{current.pasted}</div></details>}
      </>}
    </div>
  ) : (overflow > 0 || budgetError) ? (
    <div className={styles.notice} role="alert">
      <span>{overflow ? `正文 ${MAX_MESSAGE + overflow} 字符，超出 ${MAX_MESSAGE} 字符上限 ${overflow} 字符。请缩短或转为附件。` : budgetError}</span>
      {text.trim() && <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setQueue([
        { file: new File([text], '消息正文.txt', { type: 'text/plain' }), original: text },
      ])}>转为附件</button>}
    </div>
  ) : null

  return {
    references, setReferences, controls, onPaste, onRemove, onRestore, setBudgetError, reset,
    blocked: !!current || overflow > 0, overflow,
    enqueue(files: File[]) { setQueue(items => [...items, ...files.map(file => ({ file }))]) },
  }
}

export function AttachmentPreview({ item, onClose, onRestore }: {
  item: ChatReference
  onClose: () => void
  onRestore?: (ref: ChatReference, content: string) => void
}) {
  const [content, setContent] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    readAttachment(item.id, controller.signal).then(setContent, failure => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : '读取失败，请重试。')
    })
    return () => controller.abort()
  }, [item.id])

  return (
    <Modal open title="附件原文" onClose={onClose} wide footer={<>
      {error && <span role="alert">{error}</span>}
      {onRestore && content && <button type="button" className="bh-btn bh-btn-grape" onClick={() => {
        try {
          onRestore(item, content)
          onClose()
        } catch (failure) {
          setError(failure instanceof Error ? failure.message : '恢复正文失败')
        }
      }}>恢复正文</button>}
    </>}>
      <strong className={styles.source}>{item.title} · {item.chars} 字符</strong>
      <div className={styles.source}>{content || (!error && '正在读取原文…')}</div>
    </Modal>
  )
}
