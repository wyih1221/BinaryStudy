import { useReveal } from '../../lib/useReveal'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from '../../lib/toast'
import { mmss } from '../../lib/time'

const LOG_KEY = 'bh.focusLog'
const PRESETS = [
  { mins: 15, label: '快速冲刺' },
  { mins: 25, label: '经典番茄' },
  { mins: 45, label: '深度专注' },
]

interface FocusLog {
  mins: number
  at: number
}

function readLog(): FocusLog[] {
  try {
    const raw = localStorage.getItem(LOG_KEY)
    return raw ? (JSON.parse(raw) as FocusLog[]) : []
  } catch {
    return []
  }
}

function writeLog(list: FocusLog[]) {
  try {
    localStorage.setItem(LOG_KEY, JSON.stringify(list))
  } catch {
    /* ignore */
  }
}

export function FocusPage() {
  const contentRef = useReveal()
  const [mins, setMins] = useState(25)
  const [left, setLeft] = useState(25 * 60)
  const [running, setRunning] = useState(false)
  const [log, setLog] = useState<FocusLog[]>(readLog)
  const [custom, setCustom] = useState('')
  const timerRef = useRef<number | null>(null)

  // 计时：每秒减一，归零时记一条并复位
  useEffect(() => {
    if (!running) return
    timerRef.current = window.setInterval(() => {
      setLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timerRef.current ?? undefined)
          timerRef.current = null
          setRunning(false)
          setLog((old) => {
            const next = [...old, { mins, at: Date.now() }]
            writeLog(next)
            return next
          })
          toast('专注完成，休息一下吧', 'ok')
          window.setTimeout(() => setLeft(mins * 60), 1200)
          return 0
        }
        return prev - 1
      })
    }, 1000)

    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current)
      timerRef.current = null
    }
  }, [running, mins])

  const todayCount = useMemo(() => {
    const start = new Date()
    start.setHours(0, 0, 0, 0)
    return log.filter((l) => l.at >= start.getTime()).length
  }, [log])

  const todayMinutes = useMemo(() => {
    const start = new Date()
    start.setHours(0, 0, 0, 0)
    return log.filter((l) => l.at >= start.getTime()).reduce((sum, l) => sum + l.mins, 0)
  }, [log])

  function pickPreset(next: number) {
    if (running) {
      toast('专注进行中，先暂停再切换时长')
      return
    }
    setMins(next)
    setLeft(next * 60)
    setCustom('')
  }

  function applyCustom(raw: string) {
    setCustom(raw)
    if (running) return
    const value = Math.max(1, Math.min(120, Number(raw) || 25))
    setMins(value)
    setLeft(value * 60)
  }

  function toggle() {
    if (running) {
      setRunning(false)
      toast('已暂停')
      return
    }
    if (left <= 0) setLeft(mins * 60)
    setRunning(true)
    toast(`开始专注 ${mins} 分钟`)
  }

  const buttonLabel = running ? '暂停' : left < mins * 60 && left > 0 ? `继续专注 ${mins} 分钟` : `开始专注 ${mins} 分钟`

  return (
    <main
      className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main"
      style={{ backgroundColor: 'var(--color-bg)' }}
    >
      <div ref={contentRef} className="app-page-content relative">
        <div className="relative z-10">
          <header className="v3-page-head">
            <h1
              className="flex items-center gap-2 font-display text-2xl font-extrabold v41-page-title"
              style={{ color: 'var(--ink)' }}
            >
              <PageTitleIcon route="/focus" /><span>番茄钟</span>
            </h1>
          </header>
          <div className="mb-10 text-center">
            <div className="relative mx-auto mb-6">
              <div
                className="absolute inset-0 size-24 rounded-full blur-xl"
                style={{
                  background: 'radial-gradient(circle, var(--grape-soft2) 0%, transparent 70%)',
                }}
              />
              <div
                className="relative mx-auto flex size-24 items-center justify-center"
                style={{
                  borderRadius: '62% 38% 55% 45% / 45% 55%',
                  background: 'linear-gradient(135deg, var(--grape) 0%, var(--grape-deep) 100%)',
                  boxShadow: '0 8px 24px -8px var(--grape)',
                }}
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="lucide lucide-timer size-10 text-white"
                  aria-hidden="true"
                >
                  <line x1="10" x2="14" y1="2" y2="2" />
                  <line x1="12" x2="15" y1="14" y2="11" />
                  <circle cx="12" cy="14" r="8" />
                </svg>
                <div className="absolute -right-1 -top-1">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="lucide lucide-sparkles size-6 text-yellow-300"
                    aria-hidden="true"
                  >
                    <path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z" />
                    <path d="M20 2v4" />
                    <path d="M22 4h-4" />
                    <circle cx="4" cy="20" r="2" />
                  </svg>
                </div>
              </div>
            </div>
          </div>

          <div
            className="mb-5 rounded-3xl p-5 transition-colors duration-200"
            style={{
              backgroundColor: 'var(--paper)',
              border: '1px solid var(--line)',
              boxShadow: 'var(--sh-3)',
            }}
          >
            <div className="mb-4 flex items-center gap-2.5">
              <div
                className="flex size-8 items-center justify-center rounded-xl"
                style={{
                  borderRadius: '30% 70% 70% 30% / 30% 30% 70% 70%',
                  backgroundColor: 'var(--grape-soft)',
                }}
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="lucide lucide-hourglass size-4"
                  aria-hidden="true"
                  style={{ color: 'var(--grape)' }}
                >
                  <path d="M5 22h14" />
                  <path d="M5 2h14" />
                  <path d="M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22" />
                  <path d="M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2" />
                </svg>
              </div>
              <span className="text-[14px] font-extrabold" style={{ color: 'var(--ink)' }}>
                选择时长
              </span>
            </div>

            <div className="grid grid-cols-3 gap-3">
              {PRESETS.map((p) => {
                const on = p.mins === mins && !custom
                return (
                  <button
                    key={p.mins}
                    type="button"
                    onClick={() => pickPreset(p.mins)}
                    className={`relative flex flex-col items-center justify-center rounded-2xl py-4 transition-all duration-200 ${
                      on ? 'text-white' : ''
                    }`}
                    style={
                      on
                        ? {
                            background:
                              'linear-gradient(135deg, var(--grape) 0%, var(--grape-deep) 100%)',
                          }
                        : { backgroundColor: 'var(--cream)', color: 'var(--ink-soft)' }
                    }
                  >
                    <span className="font-display text-2xl font-black">{p.mins}</span>
                    <span
                      className={`mt-0.5 text-[11px] font-bold ${on ? 'text-white/80' : ''}`}
                    >
                      {p.label}
                    </span>
                    {on ? (
                      <div
                        className="absolute -right-1 -top-1 flex size-5 items-center justify-center rounded-full"
                        style={{ background: 'var(--paper)' }}
                      >
                        <svg
                          xmlns="http://www.w3.org/2000/svg"
                          width="24"
                          height="24"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth={2}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="lucide lucide-circle-check size-3.5"
                          aria-hidden="true"
                          style={{ color: 'var(--grape)' }}
                        >
                          <circle cx="12" cy="12" r="10" />
                          <path d="m9 12 2 2 4-4" />
                        </svg>
                      </div>
                    ) : null}
                  </button>
                )
              })}
            </div>

            <div
              className="mt-3 flex items-center justify-between rounded-2xl px-4 py-2.5"
              style={{ backgroundColor: 'var(--cream)' }}
            >
              <div className="flex items-center gap-2">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="lucide lucide-sliders-horizontal size-3.5"
                  aria-hidden="true"
                  style={{ color: 'var(--ink-soft)' }}
                >
                  <line x1="21" x2="14" y1="4" y2="4" />
                  <line x1="10" x2="3" y1="4" y2="4" />
                  <line x1="21" x2="12" y1="12" y2="12" />
                  <line x1="8" x2="3" y1="12" y2="12" />
                  <line x1="21" x2="16" y1="20" y2="20" />
                  <line x1="12" x2="3" y1="20" y2="20" />
                  <line x1="14" x2="14" y1="2" y2="6" />
                  <line x1="8" x2="8" y1="10" y2="14" />
                  <line x1="16" x2="16" y1="18" y2="22" />
                </svg>
                <span className="text-[12px] font-bold" style={{ color: 'var(--ink-soft)' }}>
                  自定义
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  min={1}
                  max={120}
                  placeholder="1-120"
                  type="number"
                  value={custom}
                  onChange={(e) => applyCustom(e.target.value)}
                  className="w-20 rounded-lg px-2 py-1 text-center text-[13px] font-bold outline-none"
                  style={{ background: 'var(--paper)', color: 'var(--ink)' }}
                />
                <span className="text-[12px]" style={{ color: 'var(--ink-faint)' }}>
                  分钟
                </span>
              </div>
            </div>
          </div>

          <div className="bh-timer">
            <div className={`bh-timer-num${running ? ' is-run' : ''}`}>{mmss(left)}</div>
            <div className="bh-timer-hint">
              今日专注 {todayCount} 轮 · {todayMinutes} 分钟
            </div>
          </div>

          <button
            type="button"
            onClick={toggle}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl py-4 text-[15px] font-extrabold text-white transition-transform hover:-translate-y-0.5 v41-btn-grape"
          >
            {buttonLabel}
          </button>

          <p className="mt-4 text-center text-[11px]" style={{ color: 'var(--ink-faint)' }}>
            专注期间请勿切走页面，完成后会自动记入今日专注
          </p>
        </div>
      </div>
    </main>
  )
}
