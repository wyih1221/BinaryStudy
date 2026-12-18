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
}

export function Pagination({ page, pageCount, label, onChange, compact }: PaginationProps) {
  if (pageCount < 2) return null

  return (
    <nav aria-label={label} className={compact ? styles.compact : styles.bar}>
      <button type="button" disabled={page === 1} onClick={() => onChange(page - 1)}>
        上一页
      </button>
      <label className={styles.position}>
        <select aria-label={label + '当前页'} value={page}
          onChange={(event) => onChange(Number(event.target.value))}>
          {Array.from({ length: pageCount }, (_, index) => (
            <option key={index + 1} value={index + 1}>第 {index + 1} 页</option>
          ))}
        </select>
        <span>/ {pageCount} 页</span>
      </label>
      <button type="button" disabled={page === pageCount} onClick={() => onChange(page + 1)}>
        下一页
      </button>
    </nav>
  )
}
