import { useEffect, useRef } from 'react'
import { USE_MOCK } from '../../api/http'
import { useStatsSummary } from '../../api/stats'

export function Topbar() {
  const inputRef = useRef<HTMLInputElement>(null)
  const { data: summary } = useStatsSummary()
  const streak = USE_MOCK ? 41 : summary?.streakDays

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        inputRef.current?.focus()
        inputRef.current?.select()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <header className="v3-theme v41-topbar" id="appTopbar">
      <div className="v41-tb-right">
        <div className="v41-tb-search" role="search">
          <svg
            className="v41-tb-ico"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="M21 21l-4.3-4.3" />
          </svg>
          <input
            ref={inputRef}
            className="v41-tb-input"
            type="search"
            placeholder="搜索题目、思维导图…"
            autoComplete="off"
            aria-label="搜索题目或思维导图"
          />
          <kbd className="v41-tb-kbd">Ctrl + K</kbd>
        </div>

        <button className="v41-tb-streak" type="button" aria-label="连续打卡天数">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 22c4 0 7-2.9 7-6.7 0-4.1-4.2-6.8-4.2-10.8C14.8 3 13.6 2 12 2c0 3.4-3 5-3 8.4 0 1.3.5 2.3 1.2 3.1C9 13.2 8 12.5 8 11c-1.2 1.4-2 3.1-2 5 0 3.5 2.7 6 6 6z" />
          </svg>
          <span>{streak === undefined ? '—' : `${streak} 天`}</span>
        </button>

        <button className="v41-tb-bell" type="button" aria-label="通知">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
            <path d="M13.7 21a2 2 0 01-3.4 0" />
          </svg>
          <i className="v41-tb-dot" aria-hidden="true" />
        </button>
      </div>
    </header>
  )
}
