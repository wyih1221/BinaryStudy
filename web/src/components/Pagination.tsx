import { useEffect, useState } from 'react'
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
