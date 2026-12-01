import { useState } from 'react'
import { Accordion } from '@base-ui/react/accordion'
import { Link } from 'react-router-dom'
import { Modal } from '../../components/Modal'
import { useTheme } from '../../lib/theme'
import type { ThemeMode } from '../../lib/theme'

const THEME_LABEL: Record<ThemeMode, string> = {
  light: '浅色纸卡',
  glass: '液态玻璃 · 浅',
  glassDark: '液态玻璃 · 深',
  dark: '深色夜色',
  system: '跟随系统',
}

const SWATCHES = [
  { name: '背景', value: 'var(--lg-bg, var(--v3-bg))', note: '页面底色' },
  { name: '玻璃面', value: 'var(--lg-surface, var(--paper))', note: '卡片 / 面板' },
  { name: '文字', value: 'var(--lg-text, var(--ink))', note: '正文与标题' },
  { name: '强调', value: 'var(--lg-accent, var(--grape))', note: '主按钮 / 选中' },
  { name: '成功', value: 'var(--success, var(--mint))', note: '答对 / 已完成' },
  { name: '警告', value: 'var(--warning, var(--mango))', note: '临近截止' },
  { name: '危险', value: 'var(--danger, var(--err))', note: '答错 / 删除' },
]

const BARS = [
  { d: '一', v: 28 },
  { d: '二', v: 42 },
  { d: '三', v: 35 },
  { d: '四', v: 56 },
  { d: '五', v: 48 },
  { d: '六', v: 72 },
  { d: '日', v: 64 },
]

const SCORES = [
  { name: '林知远', score: 86, time: '52 分 10 秒', state: '已判分' },
  { name: '周予安', score: 78, time: '58 分 02 秒', state: '已判分' },
  { name: '弥彦', score: 91, time: '49 分 36 秒', state: '已判分' },
  { name: '陈屿', score: 0, time: '未提交', state: '待提交' },
]

function AlertIcon({ kind }: { kind: 'info' | 'success' | 'warning' | 'danger' }) {
  const common = {
    width: 16,
    height: 16,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    style: { flex: 'none', marginTop: 2 },
  }
  if (kind === 'success') {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="9" />
        <path d="m8.5 12.2 2.4 2.4 4.6-4.8" />
      </svg>
    )
  }
  if (kind === 'warning') {
    return (
      <svg {...common}>
        <path d="M12 4.5 3.3 19.5h17.4z" />
        <path d="M12 10v4" />
        <path d="M12 17h.01" />
      </svg>
    )
  }
  if (kind === 'danger') {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="9" />
        <path d="m9 9 6 6M15 9l-6 6" />
      </svg>
    )
  }
  return (
    <svg {...common}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5" />
      <path d="M12 8h.01" />
    </svg>
  )
}

export function UiKitPage() {
  const { mode, setMode } = useTheme()
  const [tab, setTab] = useState('学习')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [switchOn, setSwitchOn] = useState(true)
  const [picker, setPicker] = useState('数据结构')

  const isGlass = mode === 'glass' || mode === 'glassDark'

  return (
    <main
      className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main"
      style={{ backgroundColor: 'var(--color-bg)' }}
    >
      <div className="lg-page px-6 pb-16 pt-4 md:px-10 md:py-8">
        {/* 顶部提示 */}
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <span className="lg-tag lg-tag--accent">Style · liquid-glass</span>
          <span className="lg-tag">当前外观：{THEME_LABEL[mode]}</span>
          {isGlass ? null : (
            <button type="button" className="lg-btn" onClick={() => setMode('glassDark')}>
              切到液态玻璃看看
            </button>
          )}
          <Link className="lg-btn lg-btn--ghost" to="/settings">
            打开外观设置
          </Link>
        </div>

        {/* Hero */}
        <section className="lg-glass lg-hero">
          <div>
            <p className="lg-eyebrow">二进制书房</p>
            <h1 className="lg-h1">
              把 408 的复习
              <br />
              收进一间安静的书房
            </h1>
            <p className="lg-lead">
              真题、错题、模考与班级作业共用同一套材质：内容留在实色层，导航与控制件交给半透明的玻璃。
              看得清、点得准，才谈得上好看。
            </p>
            <div className="lg-hero-actions">
              <Link className="lg-btn lg-btn--primary" to="/practice">
                开始刷题
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M5 12h14" />
                  <path d="m12 5 7 7-7 7" />
                </svg>
              </Link>
              <Link className="lg-btn" to="/library">
                浏览题库
              </Link>
            </div>
            <p className="lg-caption" style={{ marginTop: 18 }}>
              2009–2010 四科真题已入库 · 支持班级作业与 AI 判分
            </p>
          </div>

          <div className="lg-glass" style={{ padding: 18, borderRadius: 20 }}>
            <div className="flex items-center justify-between">
              <b className="lg-h3" style={{ margin: 0 }}>
                今日概览
              </b>
              <span className="lg-tag lg-tag--success">进行中</span>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-3 text-center">
              {[
                { k: '题量', v: '42' },
                { k: '正确率', v: '78%' },
                { k: '连续', v: '41 天' },
              ].map((s) => (
                <div key={s.k}>
                  <div
                    className="text-[22px] font-extrabold tabular-nums"
                    style={{ color: 'var(--ink)', fontFamily: 'var(--font-display)' }}
                  >
                    {s.v}
                  </div>
                  <div className="lg-caption">{s.k}</div>
                </div>
              ))}
            </div>
            <div className="lg-bar mt-4">
              <i style={{ width: '68%' }} />
            </div>
            <p className="lg-caption mt-2">本周目标 68%，还差 12 题</p>
          </div>
        </section>

        {/* 排版与色板 */}
        <section>
          <h2 className="lg-h2">排版与色板</h2>
          <div className="grid gap-5 lg:grid-cols-2">
            <div className="lg-glass" style={{ padding: 22 }}>
              <p className="lg-caption mb-3">字阶 · 行高 1.6，正文不小于 14px</p>
              <div style={{ color: 'var(--ink)' }}>
                <div className="text-[30px] font-extrabold leading-tight" style={{ fontFamily: 'var(--font-cn)' }}>
                  四科真题，按章节过一遍
                </div>
                <div className="mt-2 text-[20px] font-extrabold" style={{ fontFamily: 'var(--font-cn)' }}>
                  数据结构 · 树与二叉树
                </div>
                <p className="mt-2 text-[15px]" style={{ color: 'var(--ink-soft)', lineHeight: 1.7 }}>
                  一棵有 200 个结点的完全二叉树，叶子结点的个数是多少？先自己算，再看解析。
                </p>
                <p className="mt-2 text-[13px]" style={{ color: 'var(--ink-soft)' }}>
                  正文 15 / 14px，行高 1.7；说明文字 12px 起，不再往下压。
                </p>
                <p className="lg-caption mt-1">辅助说明 12px · 颜色降到第三级文本</p>
              </div>
            </div>

            <div className="lg-glass" style={{ padding: 22 }}>
              <p className="lg-caption mb-3">色板 · 材质取当前外观的语义 token</p>
              <div className="lg-swatches">
                {SWATCHES.map((s) => (
                  <div key={s.name} className="lg-swatch">
                    <i style={{ background: s.value }} />
                    <div>
                      <b>{s.name}</b>
                      {s.note}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* 导航 */}
        <section>
          <h2 className="lg-h2">导航与分段控件</h2>
          <div className="lg-glass" style={{ padding: 20 }}>
            <div className="flex flex-wrap items-center gap-3">
              <span className="lg-caption">题库</span>
              <span className="lg-caption">/</span>
              <span className="lg-caption" style={{ color: 'var(--ink)' }}>
                数据结构
              </span>
              <span className="lg-caption">/</span>
              <span className="lg-caption">树与二叉树</span>
            </div>

            <div className="mt-4 inline-flex flex-wrap items-center gap-1 rounded-full p-1" style={{ background: 'var(--lg-surface-3, var(--cream))', border: '1px solid var(--lg-hair, var(--line))' }}>
              {['学习', '班级', '统计'].map((t) => {
                const on = tab === t
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTab(t)}
                    className="lg-btn"
                    style={{
                      minHeight: 36,
                      padding: '0 16px',
                      background: on ? 'var(--lg-accent-soft, var(--grape-soft))' : 'transparent',
                      borderColor: on ? 'var(--lg-accent-line, transparent)' : 'transparent',
                      color: on ? 'var(--lg-accent, var(--grape-deep))' : 'var(--ink-soft)',
                      boxShadow: 'none',
                    }}
                    aria-pressed={on}
                  >
                    {t}
                  </button>
                )
              })}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="lg-caption">图标按钮（44×44 触控区）：</span>
              {['收藏', '分享', '更多'].map((t, i) => (
                <button
                  key={t}
                  type="button"
                  aria-label={t}
                  className="lg-btn"
                  style={{ width: 44, minHeight: 44, padding: 0 }}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    {i === 0 ? <path d="m12 17.3-5.8 3.7 1.6-6.6L2.5 9.6l6.8-.6L12 2.7l2.7 6.3 6.8.6-5.3 4.8L17.8 21z" /> : null}
                    {i === 1 ? <><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" /></> : null}
                    {i === 2 ? <><circle cx="12" cy="5" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="12" cy="19" r="1" /></> : null}
                  </svg>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* 按钮 */}
        <section>
          <h2 className="lg-h2">按钮与状态</h2>
          <div className="lg-glass" style={{ padding: 20 }}>
            <p className="lg-caption mb-3">主 / 次 / 幽灵 / 危险</p>
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className="lg-btn lg-btn--primary">交卷并出分</button>
              <button type="button" className="lg-btn">保存草稿</button>
              <button type="button" className="lg-btn lg-btn--ghost">跳过本题</button>
              <button type="button" className="lg-btn lg-btn--danger">移出错题本</button>
              <button type="button" className="lg-btn" disabled>不可用</button>
            </div>

            <p className="lg-caption mb-3 mt-6">主按钮的五种状态（强制模拟，方便对照）</p>
            <div className="lg-stategrid">
              {[
                { key: '常态', cls: '' },
                { key: '悬停', cls: 'is-hover' },
                { key: '聚焦', cls: 'is-focus' },
                { key: '按下', cls: 'is-press' },
                { key: '禁用', cls: 'is-disabled' },
              ].map((s) => (
                <div key={s.key} className="lg-state">
                  <button type="button" className={`lg-btn lg-btn--primary ${s.cls}`} disabled={s.key === '禁用'}>
                    开始模考
                  </button>
                  <span className="lg-caption">{s.key}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 输入与选择 */}
        <section>
          <h2 className="lg-h2">输入框与选择控件</h2>
          <div className="lg-glass" style={{ padding: 20 }}>
            <div className="lg-form">
              <div className="lg-field">
                <label htmlFor="ui-q">题干关键词</label>
                <div className="lg-input-wrap">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                    <circle cx="11" cy="11" r="7" />
                    <path d="m21 21-4.3-4.3" />
                  </svg>
                  <input id="ui-q" className="bh-input" defaultValue="哈夫曼" placeholder="搜题干、章节或题号" />
                </div>
                <span className="lg-hint">输入即筛选，支持题号（如 2010-42）</span>
              </div>

              <div className="lg-field">
                <label htmlFor="ui-subject">科目</label>
                <select id="ui-subject" className="bh-select" value={picker} onChange={(e) => setPicker(e.target.value)}>
                  <option>数据结构</option>
                  <option>计算机组成原理</option>
                  <option>操作系统</option>
                  <option>计算机网络</option>
                </select>
                <span className="lg-hint">已选：{picker}</span>
              </div>

              <div className="lg-field is-error">
                <label htmlFor="ui-mail">邮箱（错误态）</label>
                <input id="ui-mail" className="bh-input" defaultValue="miyan@" aria-invalid="true" />
                <span className="lg-hint">邮箱格式不对，示例：miyan@example.com</span>
              </div>

              <div className="lg-field is-disabled">
                <label htmlFor="ui-lock">班级邀请码（禁用）</label>
                <input id="ui-lock" className="bh-input" defaultValue="8F3K2Q" disabled />
                <span className="lg-hint">加入班级后不可修改</span>
              </div>

              <div className="lg-field">
                <label htmlFor="ui-note">解题笔记</label>
                <textarea id="ui-note" className="bh-textarea" rows={3} defaultValue="先画图，再数叶子结点。" />
              </div>

              <div className="lg-field">
                <label>选项</label>
                <div className="lg-checks">
                  <label className="lg-check">
                    <input type="checkbox" defaultChecked />
                    只看未做
                  </label>
                  <label className="lg-check">
                    <input type="checkbox" />
                    只看错题
                  </label>
                  <label className="lg-check">
                    <input type="radio" name="ui-sort" defaultChecked />
                    按章节
                  </label>
                  <label className="lg-check">
                    <input type="radio" name="ui-sort" />
                    按难度
                  </label>
                </div>
              </div>

              <div className="lg-field">
                <label>开关</label>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={switchOn}
                    aria-label="做题即加入错题本"
                    className="lg-switch"
                    onClick={() => setSwitchOn((v) => !v)}
                  />
                  <span className="lg-caption">做题即加入错题本（{switchOn ? '开' : '关'}）</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 卡片 */}
        <section>
          <h2 className="lg-h2">卡片</h2>
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <article className="lg-glass" style={{ padding: 22 }}>
              <div className="flex items-center gap-2">
                <span className="lg-tag lg-tag--accent">数据结构</span>
                <span className="lg-tag">单选</span>
                <span className="lg-tag lg-tag--warning">中等</span>
              </div>
              <p className="mt-3 text-[15px] font-bold" style={{ color: 'var(--ink)', lineHeight: 1.7 }}>
                设一棵二叉树中有 200 个结点，其中度为 2 的结点有 70 个，则该二叉树的叶子结点数为（ ）。
              </p>
              <div className="mt-3 grid gap-2">
                {['69', '70', '71', '72'].map((t, i) => (
                  <button key={t} type="button" className={`lg-option${i === 2 ? ' is-on' : ''}`} aria-pressed={i === 2}>
                    <b>{'ABCD'[i]}</b>
                    <span>{t}</span>
                  </button>
                ))}
              </div>
              <p className="lg-caption mt-3">选中即判分，逐项解析在同一张卡片里展开。</p>
            </article>

            <article className="lg-glass" style={{ padding: 22 }}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="lg-h3">408 冲刺班</h3>
                  <p className="lg-caption">邀请码 8F3K2Q · 32 人</p>
                </div>
                <span className="lg-tag lg-tag--success">组织者</span>
              </div>
              <div className="mt-4 grid gap-2">
                <div className="flex items-center justify-between text-[13px]" style={{ color: 'var(--ink-soft)' }}>
                  <span>本周作业</span>
                  <b style={{ color: 'var(--ink)' }}>3 份</b>
                </div>
                <div className="flex items-center justify-between text-[13px]" style={{ color: 'var(--ink-soft)' }}>
                  <span>待判分</span>
                  <b style={{ color: 'var(--ink)' }}>12 份</b>
                </div>
                <div className="flex items-center justify-between text-[13px]" style={{ color: 'var(--ink-soft)' }}>
                  <span>班级平均分</span>
                  <b style={{ color: 'var(--ink)' }}>74.6</b>
                </div>
              </div>
              <div className="mt-4 flex gap-2">
                <button type="button" className="lg-btn lg-btn--primary" style={{ flex: 1 }}>
                  布置作业
                </button>
                <button type="button" className="lg-btn" style={{ flex: 1 }}>
                  查看名单
                </button>
              </div>
            </article>
          </div>
        </section>

        {/* 指标与图表 */}
        <section>
          <h2 className="lg-h2">指标与图表</h2>
          <div className="grid gap-4 md:grid-cols-4">
            {[
              { k: '今日题量', v: '42', u: '题' },
              { k: '连续打卡', v: '41', u: '天' },
              { k: '总正确率', v: '78', u: '%' },
              { k: '待复习错题', v: '23', u: '道' },
            ].map((s) => (
              <div key={s.k} className="lg-glass" style={{ padding: '16px 18px' }}>
                <div className="lg-caption">{s.k}</div>
                <div
                  className="mt-1 text-[26px] font-extrabold tabular-nums"
                  style={{ color: 'var(--ink)', fontFamily: 'var(--font-display)' }}
                >
                  {s.v}
                  <em className="ml-1 text-[12px] font-bold not-italic" style={{ color: 'var(--ink-faint)' }}>
                    {s.u}
                  </em>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <div className="lg-glass" style={{ padding: 20 }}>
              <div className="flex items-center justify-between">
                <b className="lg-h3" style={{ margin: 0 }}>
                  近 7 天答题量
                </b>
                <span className="lg-caption">合计 345 题</span>
              </div>
              <svg className="lg-chart" viewBox="0 0 320 180" role="img" aria-label="近七天答题量柱状图">
                <line className="axis" x1="28" y1="150" x2="310" y2="150" />
                {BARS.map((b, i) => {
                  const h = (b.v / 80) * 110
                  return (
                    <g key={b.d}>
                      <rect className="bar-soft" x={40 + i * 38} y={150 - 110} width="20" height="110" rx="6" />
                      <rect className="bar" x={40 + i * 38} y={150 - h} width="20" height={h} rx="6" />
                      <text x={50 + i * 38} y={168} textAnchor="middle">
                        {b.d}
                      </text>
                    </g>
                  )
                })}
                <text x="4" y="34">80</text>
                <text x="4" y="94">40</text>
              </svg>
            </div>

            <div className="lg-glass" style={{ padding: 20 }}>
              <b className="lg-h3">四科正确率</b>
              <div className="mt-4 flex items-center gap-5">
                <svg width="104" height="104" viewBox="0 0 120 120" role="img" aria-label="总正确率 78%">
                  <circle cx="60" cy="60" r="46" fill="none" stroke="var(--lg-surface-3, rgba(120,140,180,.25))" strokeWidth="12" />
                  <circle
                    cx="60"
                    cy="60"
                    r="46"
                    fill="none"
                    stroke="var(--lg-accent, var(--grape))"
                    strokeWidth="12"
                    strokeLinecap="round"
                    strokeDasharray="289"
                    strokeDashoffset="63"
                    transform="rotate(-90 60 60)"
                  />
                  <text x="60" y="66" textAnchor="middle" style={{ fill: 'var(--ink)', fontSize: 22, fontWeight: 800 }}>
                    78%
                  </text>
                </svg>
                <div className="flex-1">
                  {[
                    { k: '数据结构', v: 82 },
                    { k: '计算机组成原理', v: 74 },
                    { k: '操作系统', v: 79 },
                    { k: '计算机网络', v: 76 },
                  ].map((s) => (
                    <div key={s.k} className="mb-2">
                      <div className="flex justify-between text-[12px]" style={{ color: 'var(--ink-soft)' }}>
                        <span>{s.k}</span>
                        <span>{s.v}%</span>
                      </div>
                      <div className="lg-bar mt-1" style={{ height: 6 }}>
                        <i style={{ width: `${s.v}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 列表与表格 */}
        <section>
          <h2 className="lg-h2">列表与表格</h2>
          <div className="grid gap-5 lg:grid-cols-2">
            <div>
              <div className="lg-glass" style={{ padding: 16 }}>
                <b className="lg-h3">最近做过的题</b>
                <div className="mt-3 grid gap-2">
                  {[
                    { no: 1, t: '树与二叉树的高度与结点数', s: '数据结构 · 中等', ok: true },
                    { no: 2, t: 'Cache 组相联映射的组数', s: '组成原理 · 中等', ok: false },
                    { no: 3, t: '进程调度 FCFS 的等待时间', s: '操作系统 · 简单', ok: true },
                  ].map((r) => (
                    <Link key={r.no} to="/practice" className="bh-lib-item">
                      <span className="bh-lib-no">{r.no}</span>
                      <span className="bh-lib-main">
                        <b>{r.t}</b>
                        <em>{r.s}</em>
                      </span>
                      <span className={`bh-lib-state ${r.ok ? 'is-ok' : 'is-bad'}`}>{r.ok ? '已答对' : '答错过'}</span>
                    </Link>
                  ))}
                </div>
              </div>
            </div>

            <div className="lg-glass" style={{ padding: 16 }}>
              <b className="lg-h3">班级成绩（作业：树与二叉树）</b>
              <div className="mt-2 overflow-x-auto">
                <table className="lg-table">
                  <thead>
                    <tr>
                      <th>成员</th>
                      <th>得分</th>
                      <th>用时</th>
                      <th>状态</th>
                    </tr>
                  </thead>
                  <tbody>
                    {SCORES.map((r) => (
                      <tr key={r.name}>
                        <td>{r.name}</td>
                        <td className="num">{r.score}</td>
                        <td className="num" style={{ color: 'var(--ink-soft)' }}>{r.time}</td>
                        <td>
                          <span className={`lg-tag ${r.state === '已判分' ? 'lg-tag--success' : 'lg-tag--warning'}`}>
                            {r.state}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </section>

        {/* 标签 / 提示 / 进度 */}
        <section>
          <h2 className="lg-h2">标签、提示与进度</h2>
          <div className="grid gap-5 lg:grid-cols-2">
            <div className="lg-glass" style={{ padding: 20 }}>
              <p className="lg-caption mb-3">标签</p>
              <div className="lg-tags">
                <span className="lg-tag">全部</span>
                <span className="lg-tag lg-tag--accent">数据结构</span>
                <span className="lg-tag">中等</span>
                <span className="lg-tag lg-tag--success">已掌握</span>
                <span className="lg-tag lg-tag--warning">待复习</span>
                <span className="lg-tag lg-tag--danger">薄弱</span>
              </div>

              <p className="lg-caption mb-3 mt-6">提示</p>
              <div className="lg-alerts">
                <div className="lg-alert lg-alert--info">
                  <AlertIcon kind="info" />
                  <span><b>今日一题</b>已更新：2010 年数据结构第 42 题。</span>
                </div>
                <div className="lg-alert lg-alert--success">
                  <AlertIcon kind="success" />
                  <span><b>作业已提交</b>，出分后会在班级里通知你。</span>
                </div>
                <div className="lg-alert lg-alert--warning">
                  <AlertIcon kind="warning" />
                  <span><b>还有 2 小时</b>截止，剩余 3 道大题。</span>
                </div>
                <div className="lg-alert lg-alert--danger">
                  <AlertIcon kind="danger" />
                  <span><b>判分失败</b>：API Key 未配置，去设置里补上再试。</span>
                </div>
              </div>
            </div>

            <div className="lg-glass" style={{ padding: 20 }}>
              <p className="lg-caption mb-3">进度</p>
              <div className="mb-2 flex justify-between text-[12px]" style={{ color: 'var(--ink-soft)' }}>
                <span>本周 20 题</span>
                <span>13 / 20</span>
              </div>
              <div className="lg-bar">
                <i style={{ width: '65%' }} />
              </div>

              <p className="lg-caption mb-3 mt-7">步骤</p>
              <div className="lg-steps">
                <span className="lg-step is-done"><i>1</i>组卷</span>
                <span className="lg-step is-done"><i>2</i>作答</span>
                <span className="lg-step is-now"><i>3</i>出分</span>
                <span className="lg-step"><i>4</i>看解析</span>
              </div>

              <p className="lg-caption mb-3 mt-7">分段进度</p>
              <div className="flex gap-1">
                {[1, 1, 1, 1, 1, 1, 1, 0, 0, 0].map((on, i) => (
                  <span
                    key={i}
                    style={{
                      flex: 1,
                      height: 8,
                      borderRadius: 999,
                      background: on ? 'var(--lg-accent, var(--grape))' : 'var(--lg-surface-3, rgba(120,140,180,.25))',
                    }}
                  />
                ))}
              </div>
              <p className="lg-caption mt-2">10 道大题已完成 7 道</p>
            </div>
          </div>
        </section>

        {/* 折叠 */}
        <section>
          <h2 className="lg-h2">折叠内容</h2>
          <Accordion.Root className="lg-glass" style={{ padding: 16 }} defaultValue={['a']}>
            {[
              {
                id: 'a',
                q: '408 统考都考哪四科？',
                a: '数据结构 45 分、计算机组成原理 45 分、操作系统 35 分、计算机网络 25 分，满分 150，考试时间 180 分钟。',
              },
              {
                id: 'b',
                q: '错题本什么时候自动收录？',
                a: '默认「做题即加入」：答错一次就进错题本，同一题不会重复收录；也可以在设置里改为手动加入。',
              },
              {
                id: 'c',
                q: '班级作业的大题怎么判分？',
                a: '截止后开始判题。组织者可以自己判（只给总分），也可以交给 AI 按评分点给分；判完在班级里出分。',
              },
            ].map((it) => (
              <Accordion.Item key={it.id} value={it.id} className="lg-acc-item">
                <Accordion.Header>
                  <Accordion.Trigger className="lg-acc-trigger">
                    {it.q}
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </Accordion.Trigger>
                </Accordion.Header>
                <Accordion.Panel className="lg-acc-panel">
                  <div className="lg-acc-body">{it.a}</div>
                </Accordion.Panel>
              </Accordion.Item>
            ))}
          </Accordion.Root>
        </section>

        {/* 弹窗 */}
        <section>
          <h2 className="lg-h2">弹窗</h2>
          <div className="lg-glass flex flex-wrap items-center gap-3" style={{ padding: 20 }}>
            <button type="button" className="lg-btn lg-btn--primary" onClick={() => setConfirmOpen(true)}>
              打开交卷确认
            </button>
            <span className="lg-caption">弹窗打开后 Esc 关闭、焦点锁在窗口内、遮罩带背景模糊。</span>
          </div>
        </section>

        <Modal
          open={confirmOpen}
          title="确认交卷？"
          onClose={() => setConfirmOpen(false)}
          footer={
            <>
              <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setConfirmOpen(false)}>
                再检查一下
              </button>
              <button
                type="button"
                className="bh-btn bh-btn-grape"
                onClick={() => setConfirmOpen(false)}
              >
                交卷并出分
              </button>
            </>
          }
        >
          <p className="bh-modal-text">
            本次模考共 20 题，已作答 18 题，还有 2 道未作答。交卷后不能修改，成绩会记录到模考历史里。
          </p>
          <p className="bh-modal-text" style={{ marginTop: 8, color: 'var(--ink-faint)' }}>
            预计用时 52 分钟 · 满分 100 分
          </p>
        </Modal>
      </div>
    </main>
  )
}
