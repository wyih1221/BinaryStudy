import { useCallback, useState } from 'react'

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* 隐私模式忽略 */
  }
}

/** 一小段「读本地 → 改 → 写回」的状态，用于待办 / 日记 / 班级这类本机数据 */
export function useLocalList<T>(key: string, initial: T[] = []) {
  const [list, setList] = useState<T[]>(() => read<T[]>(key, initial))

  const update = useCallback(
    (next: T[] | ((prev: T[]) => T[])) => {
      setList((prev) => {
        const value = typeof next === 'function' ? (next as (p: T[]) => T[])(prev) : next
        write(key, value)
        return value
      })
    },
    [key],
  )

  return [list, update] as const
}

/** 单值版本，用于设置项 */
export function useLocalValue<T>(key: string, fallback: T) {
  const [value, setValue] = useState<T>(() => read<T>(key, fallback))

  const update = useCallback(
    (next: T) => {
      setValue(next)
      write(key, next)
    },
    [key],
  )

  return [value, update] as const
}
