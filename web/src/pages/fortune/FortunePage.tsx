import { useReveal } from '../../lib/useReveal'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { useState } from 'react'
import { Modal } from '../../components/Modal'
import { toast } from '../../lib/toast'
import { useLocalValue } from '../../lib/useLocalList'

const SUBJECTS = ['英语四级', '英语六级', '期末考试', '考证上岸', '考研考公', '日常安心']

const LOTS = [
  {
    t: '上上签',
    c: '稳扎稳打',
    s: '基础题不丢分，压轴题敢下手。今天的状态适合成套刷题，连着做两套再对答案。',
  },
  {
    t: '上签',
    c: '渐入佳境',
    s: '错题正在变少，但别急着加难度。把第八章的笔记再翻一遍，会有新收获。',
  },
  {
    t: '中签',
    c: '稳住别浪',
    s: '今天的正确率会有点波动。先做 20 道简单题热身，再进入难题，别一上来就死磕。',
  },
  {
    t: '上签',
    c: '厚积薄发',
    s: '你最近积累的东西快到兑现的时候了。保持节奏，按计划完成今天的任务即可。',
  },
]

interface Lot {
  t: string
  c: string
  s: string
}

export function FortunePage() {
  const contentRef = useReveal()
  const [subject, setSubject] = useState('')
  const [wish, setWish] = useState('')
  const [rolling, setRolling] = useState(false)
  const [result, setResult] = useState<Lot | null>(null)
  const [count, setCount] = useLocalValue<number>('bh.fortuneCount', 0)

  function draw() {
    const want = wish.trim() || subject
    if (!want) {
      toast('先写下你的所求，比如「高数」', 'error')
      return
    }
    setRolling(true)
    window.setTimeout(() => {
      const lot = LOTS[Math.floor(Math.random() * LOTS.length)]
      setResult(lot)
      setRolling(false)
      setCount(count + 1)
    }, 600)
  }

  return (
    <main
      className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main"
      style={{ backgroundColor: 'var(--color-bg)' }}
    >
      <div ref={contentRef} className="app-page-content">
        <div className="v3-page-head">
          <h1
            className="flex items-center gap-2 font-display text-2xl font-extrabold v41-page-title"
            style={{ color: 'var(--ink)' }}
          >
            <PageTitleIcon route="/fortune" /><span>稳过签</span>
          </h1>
        </div>

        <div>
          <div
            className="mb-5 flex flex-col items-center rounded-3xl p-6"
            style={{
              background: 'var(--card)',
              border: '1px solid var(--line)',
              boxShadow: 'var(--sh-3)',
            }}
          >
            <img
              src="/images/fortune-tong.jpeg"
              alt=""
              className="mb-4 rounded-2xl object-cover"
              style={{ width: 132, height: 132, border: '1px solid var(--line)' }}
            />

            <div className="mb-3 flex flex-wrap justify-center gap-1.5">
              {SUBJECTS.map((s) => {
                const on = s === subject
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => {
                      setSubject(s)
                      if (!wish) setWish(s)
                      toast(`已选择：${s}`)
                    }}
                    className="rounded-full px-3 py-1 text-[12px] font-bold transition-all"
                    style={
                      on
                        ? { background: 'var(--grape)', color: '#fff' }
                        : { background: 'var(--cream)', color: 'var(--ink-soft)' }
                    }
                  >
                    {s}
                  </button>
                )
              })}
            </div>

            <input
              className="bh-input mb-3 w-full"
              placeholder="写下你的所求，比如「高数」"
              value={wish}
              onChange={(e) => setWish(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') draw()
              }}
            />

            <button
              type="button"
              onClick={draw}
              disabled={rolling}
              className="w-full rounded-2xl py-3.5 text-[14px] font-extrabold text-white transition-transform hover:-translate-y-0.5 disabled:opacity-60 v41-btn-grape"
            >
              {rolling ? '求签中…' : result ? '再求一签' : '开始求签'}
            </button>

            <p className="mt-3 text-[12px]" style={{ color: 'var(--ink-faint)' }}>
              已求 <span className="bh-fortune-count font-bold">{count}</span> 签
            </p>
          </div>

          <div
            className="rounded-2xl p-5"
            style={{ background: 'var(--card)', border: '1px solid var(--line)' }}
          >
            <p className="text-[13px] font-bold" style={{ color: 'var(--ink)' }}>
              📜 最近一签
            </p>
            {result ? (
              <>
                <p className="mt-2 text-[15px] font-extrabold" style={{ color: 'var(--grape-deep)' }}>
                  {result.t} · {result.c}
                </p>
                <p className="mt-1.5 text-[12px] leading-relaxed" style={{ color: 'var(--ink-soft)' }}>
                  {result.s}
                </p>
              </>
            ) : (
              <p className="mt-2 text-[12px]" style={{ color: 'var(--ink-faint)' }}>
                还没有求过签，写一句所求再点上面的按钮
              </p>
            )}
          </div>
        </div>
      </div>

      <Modal
        open={result !== null}
        title={result ? `为你求得「${result.t}」` : ''}
        onClose={() => setResult(null)}
        footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setResult(null)}>
              收下
            </button>
            <a className="bh-btn bh-btn-grape" href="/practice">
              去刷题
            </a>
          </>
        }
      >
        {result ? (
          <>
            <p className="bh-modal-text">
              <b>
                {(wish.trim() || subject || '所求') + ' · ' + result.c}
              </b>
            </p>
            <p className="bh-modal-text" style={{ marginTop: 8 }}>
              {result.s}
            </p>
            <p className="bh-hint" style={{ marginTop: 10 }}>
              签文只是提醒，分数还是靠题量堆出来的。
            </p>
          </>
        ) : null}
      </Modal>
    </main>
  )
}
