import { useEffect, useMemo, useRef, useState } from 'react'
import styles from './DiaryPage.module.css'

interface TagInputProps {
  value: string[]
  onChange: (tags: string[]) => void
  suggestions: string[]
}

/** 输入 # 就弹出候选（历史标签 + 预设），回车或点击收下 */
export function TagInput({ value, onChange, suggestions }: TagInputProps) {
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)

  const query = text.replace(/^#+/, '').trim()
  const picks = useMemo(() => {
    const lower = query.toLocaleLowerCase()
    return suggestions
      .filter((tag) => !value.includes(tag))
      .filter((tag) => !lower || tag.toLocaleLowerCase().includes(lower))
      .slice(0, 8)
  }, [query, suggestions, value])

  useEffect(() => setActive(0), [query])

  useEffect(() => {
    if (!open) return
    function onPointerDown(event: MouseEvent) {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [open])

  function add(raw: string) {
    const tag = raw.replace(/^#+/, '').replace(/[,，、\s]/g, '').trim()
    if (!tag) return
    if (!value.includes(tag)) onChange([...value, tag])
    setText('')
    setOpen(false)
    inputRef.current?.focus()
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Backspace' && !text && value.length) {
      onChange(value.slice(0, -1))
      return
    }
    if (event.key === 'Enter' || event.key === ',' || event.key === '，') {
      if (!text) return
      event.preventDefault()
      add(open && picks[active] ? picks[active] : text)
      return
    }
    if (!open) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive((index) => Math.min(index + 1, picks.length - 1))
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive((index) => Math.max(index - 1, 0))
    }
    if (event.key === 'Escape') setOpen(false)
  }

  return (
    <div className={styles.tagInput} ref={wrapRef}>
      {value.map((tag) => (
        <span key={tag} className={styles.tagChip}>
          #{tag}
          <button type="button" aria-label={`移除标签 ${tag}`} onClick={() => onChange(value.filter((item) => item !== tag))}>×</button>
        </span>
      ))}
      <input
        ref={inputRef}
        value={text}
        placeholder={value.length ? '' : '输入 # 选标签'}
        aria-label="标签"
        autoComplete="off"
        onChange={(event) => {
          setText(event.target.value)
          setOpen(true)
        }}
        onKeyDown={onKeyDown}
      />
      {open && picks.length > 0 && (
        <ul className={styles.tagMenu} role="listbox" aria-label="标签候选">
          {picks.map((tag, index) => (
            <li key={tag}>
              <button
                type="button"
                role="option"
                aria-selected={index === active}
                className={index === active ? styles.tagOptionActive : undefined}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActive(index)}
                onClick={() => add(tag)}
              >
                <b>#</b>{tag}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
