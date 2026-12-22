import { useEffect, useMemo, useRef, useState } from 'react'
import dropdownStyles from '../../components/DropdownSelect.module.css'
import styles from './DiaryPage.module.css'

interface TagInputProps {
  value: string[]
  onChange: (tags: string[]) => void
  suggestions: string[]
}

const tagSeparators = /[\s,，、]+/u

/** 输入 # 就弹出候选，空白字符也可以确认标签 */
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
    const tags = raw.split(tagSeparators).map((tag) => tag.replace(/^#+/, '')).filter(Boolean)
    const next = [...new Set([...value, ...tags])]
    if (next.length !== value.length) onChange(next)
    setText('')
    setOpen(false)
    inputRef.current?.focus()
  }

  function updateText(next: string, composing: boolean) {
    if (!composing && tagSeparators.test(next)) {
      add(next)
      return
    }
    setText(next)
    setOpen(true)
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key === 'Tab' || event.key === ' ' || event.key === '　') {
      if (event.key !== 'Tab') event.preventDefault()
      if (text) add(text)
      else if (event.key === 'Tab') setOpen(false)
      return
    }
    if (event.key === 'Backspace' && !text && value.length) {
      onChange(value.slice(0, -1))
      return
    }
    if (event.key === 'Enter' || event.key === ',' || event.key === '，') {
      if (event.key === 'Enter') event.preventDefault()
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
    <div className={`bs-input-shell ${styles.tagInput}`} ref={wrapRef}>
      {value.map((tag) => (
        <span key={tag} className={styles.tagChip}>
          {tag}
          <button type="button" aria-label={`移除标签 ${tag}`} onClick={() => onChange(value.filter((item) => item !== tag))}>×</button>
        </span>
      ))}
      <input
        ref={inputRef}
        value={text}
        placeholder={value.length ? '' : '输入标签，空格或回车确认'}
        aria-label="标签"
        autoComplete="off"
        onChange={(event) => updateText(event.target.value, (event.nativeEvent as InputEvent).isComposing)}
        onCompositionEnd={(event) => updateText(event.currentTarget.value, false)}
        onPaste={(event) => {
          const pasted = event.clipboardData.getData('text')
          if (!tagSeparators.test(pasted)) return
          event.preventDefault()
          const input = event.currentTarget
          add(text.slice(0, input.selectionStart ?? text.length) + pasted + text.slice(input.selectionEnd ?? text.length))
        }}
        onKeyDown={onKeyDown}
      />
      {open && picks.length > 0 && (
        <ul className={`${dropdownStyles.comboMenu} ${styles.tagMenu}`} role="listbox" aria-label="标签候选">
          {picks.map((tag, index) => (
            <li key={tag}>
              <button
                type="button"
                role="option"
                aria-selected={index === active}
                className={dropdownStyles.comboOpt}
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
