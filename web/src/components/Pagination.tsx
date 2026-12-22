import { DropdownSelect } from './DropdownSelect'
import { useEffect, useState } from 'react'
import { useLocation, type SetURLSearchParams } from 'react-router-dom'
import styles from './Pagination.module.css'

export function useListPagination<T>(items: T[], filterKey = '', pageSize = 10) {
  const [selection, setSelection] = useState({ filterKey, page: 1 })
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize))
  const page = selection.filterKey === filterKey ? Math.min(selection.page, pageCount) : 1

  useEffect(() => {
    if (selection.filterKey !== filterKey || selection.page !== page) {
      setSelection({ filterKey, page })
    }
  }, [filterKey, page, selection])

  const offset = (page - 1) * pageSize
  return {
    items: items.slice(offset, offset + pageSize),
    offset,
    page,
    pageCount,
    setPage: (next: number) => setSelection({ filterKey, page: next }),
  }
}

export function useQueryListPagination<T>(
  items: T[],
  pageSize: number,
  searchParams: URLSearchParams,
  setSearchParams: SetURLSearchParams,
  ready: boolean,
) {
  const { state } = useLocation()
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize))
  const rawPage = searchParams.get('page')
  const requested = rawPage && /^\d+$/.test(rawPage) ? Number(rawPage) : 1
  const page = Math.min(pageCount, Math.max(1, requested))
  const canonicalPage = page > 1 ? String(page) : null

  useEffect(() => {
    if (!ready || (rawPage === canonicalPage && searchParams.getAll('page').length <= 1)) return
    const params = new URLSearchParams(searchParams)
    if (canonicalPage) params.set('page', canonicalPage)
    else params.delete('page')
    setSearchParams(params, { replace: true, state })
  }, [ready, rawPage, canonicalPage, searchParams, setSearchParams, state])

  const offset = (page - 1) * pageSize
  return {
    items: items.slice(offset, offset + pageSize),
    offset,
    page,
    pageCount,
    setPage(next: number) {
      const params = new URLSearchParams(searchParams)
      if (next > 1) params.set('page', String(next))
      else params.delete('page')
      setSearchParams(params, { state })
    },
  }
}

interface PaginationProps {
  page: number
  pageCount: number
  label: string
  onChange: (page: number) => void
  compact?: boolean
  variant?: 'default' | 'compact' | 'library'
  sticky?: boolean
}

function getPageWindow(page: number, pageCount: number, maxVisible: number) {
  const half = Math.floor(maxVisible / 2)
  let start = Math.max(1, page - half + 1)
  let end = start + maxVisible - 1
  if (end > pageCount) {
    end = pageCount
    start = Math.max(1, end - maxVisible + 1)
  }
  return Array.from({ length: end - start + 1 }, (_, i) => start + i)
}

export function Pagination({
  page,
  pageCount,
  label,
  onChange,
  compact,
  variant = compact ? 'compact' : 'default',
  sticky = true,
}: PaginationProps) {
  const [narrow, setNarrow] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches,
  )

  useEffect(() => {
    if (variant !== 'library' || typeof window === 'undefined') return
    const mq = window.matchMedia('(max-width: 640px)')
    const update = () => setNarrow(mq.matches)
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [variant])

  if (pageCount < 2) return null

  if (variant === 'library') {
    const pages = getPageWindow(page, pageCount, narrow ? 5 : 10)
    return (
      <nav
        aria-label={label}
        className={`${styles.libraryBar}${sticky ? ` ${styles.librarySticky}` : ''}`}
      >
        <span className={styles.totalText}>
          共 <b>{pageCount}</b> 页
        </span>
        <div className={styles.pageButtons}>
          <button type="button" aria-label="第一页" disabled={page === 1} onClick={() => onChange(1)}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
              strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m11 17-5-5 5-5" /><path d="m18 17-5-5 5-5" />
            </svg>
          </button>
          <button type="button" aria-label="上一页" disabled={page === 1} onClick={() => onChange(page - 1)}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
              strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m15 18-6-6 6-6" />
            </svg>
          </button>
          {pages.map((num) => (
            <button
              key={num}
              type="button"
              aria-label={`第 ${num} 页`}
              aria-current={num === page ? 'page' : undefined}
              className={num === page ? styles.pageActive : undefined}
              onClick={() => onChange(num)}
            >
              {num}
            </button>
          ))}
          <button type="button" aria-label="下一页" disabled={page === pageCount} onClick={() => onChange(page + 1)}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
              strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m9 18 6-6-6-6" />
            </svg>
          </button>
          <button type="button" aria-label="最后一页" disabled={page === pageCount} onClick={() => onChange(pageCount)}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
              strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m13 17 5-5-5-5" /><path d="m6 17 5-5-5-5" />
            </svg>
          </button>
        </div>
      </nav>
    )
  }

  return (
    <nav aria-label={label} className={variant === 'compact' ? styles.compact : styles.bar}>
      <button type="button" disabled={page === 1} onClick={() => onChange(page - 1)}>
        上一页
      </button>
      <label className={styles.position}>
        <DropdownSelect label={label + '当前页'} value={page}
          items={Array.from({ length: pageCount }, (_, index) => (
            ({ value: index + 1, label: `第 ${index + 1} 页` })
          ))}
          onValueChange={(nextValue) => onChange(nextValue)} />
        <span>/ {pageCount} 页</span>
      </label>
      <button type="button" disabled={page === pageCount} onClick={() => onChange(page + 1)}>
        下一页
      </button>
    </nav>
  )
}
