import { USE_MOCK } from '../../api/http'
import { RealClassesPage } from './RealClassesPage'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { useState } from 'react'
import { Modal } from '../../components/Modal'
import { toast } from '../../lib/toast'
import { useLocalList } from '../../lib/useLocalList'
import { useReveal } from '../../lib/useReveal'

interface ClassItem {
  name: string
  desc: string
  code: string
  at: number
}

interface JoinRequest {
  code: string
  at: number
}

function makeCode(): string {
  return Math.random().toString(36).slice(2, 8).toUpperCase()
}

export function ClassesPage() {
  return USE_MOCK ? <DemoClassesPage /> : <RealClassesPage />
}

function DemoClassesPage() {
  const [classes, setClasses] = useLocalList<ClassItem>('bh.classes', [])
  const [joined, setJoined] = useLocalList<JoinRequest>('bh.joined', [])
  const contentRef = useReveal<HTMLDivElement>()

  const [createOpen, setCreateOpen] = useState(false)
  const [joinOpen, setJoinOpen] = useState(false)
  const [name, setName] = useState('')
  const [desc, setDesc] = useState('')
  const [code, setCode] = useState('')

  function create() {
    if (!name.trim()) {
      toast('给班级起个名字', 'error')
      return
    }
    const inviteCode = makeCode()
    setClasses((prev) => [
      ...prev,
      { name: name.trim(), desc: desc.trim(), code: inviteCode, at: Date.now() },
    ])
    setName('')
    setDesc('')
    setCreateOpen(false)
    toast(`班级已创建，邀请码 ${inviteCode}`, 'ok')
  }

  function join() {
    const value = code.trim().toUpperCase()
    if (value.length !== 6) {
      toast('邀请码是 6 位', 'error')
      return
    }
    setJoined((prev) => [...prev, { code: value, at: Date.now() }])
    setCode('')
    setJoinOpen(false)
    toast('已提交加入申请，等班级管理员通过', 'ok')
  }

  return (
    <main
      className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main"
      style={{ backgroundColor: 'var(--color-bg)' }}
    >
      <div ref={contentRef} className="app-page-content">
        <div className="v3-page-head">
          <div>
            <h1
              className="flex items-center gap-2 text-2xl font-extrabold v41-page-title"
              style={{ color: 'var(--ink)', fontFamily: 'var(--font-cn)' }}
            >
              <PageTitleIcon route="/classes" /><span>班级</span>
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setJoinOpen(true)}
              className="flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-bold v41-btn-clay-ghost"
            >
              加入班级
            </button>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-bold text-white v41-btn-grape"
            >
              + 创建班级
            </button>
          </div>
        </div>

        <div className="v3-sec-head">
          <div className="v3-sec-title">
            我创建的班级{' '}
            <span className="ml-1.5 text-xs font-normal text-[var(--ink-faint)]">
              共 {classes.length} 个
            </span>
          </div>
          <div className="flex items-center gap-2" />
        </div>

        {classes.length ? (
          <div className="bh-mis-list">
            {classes.map((c) => (
              <article key={c.code} className="bh-mis-item">
                <div className="bh-mis-top">
                  <span className="bh-mis-tag">我创建的</span>
                  <span>邀请码 {c.code}</span>
                  <span className="bh-mis-tag">组织者</span>
                </div>
                <p className="bh-mis-stem">{c.name}</p>
                <div className="bh-mis-ans">
                  <span>{c.desc || '暂无简介'}</span>
                </div>
                <div className="bh-mis-foot">
                  <button
                    type="button"
                    className="bh-mis-act is-main"
                    onClick={() => {
                      const text = `${location.origin}/classes?code=${c.code}`
                      const task = navigator.clipboard?.writeText(text)
                      if (task) {
                        task
                          .then(() => toast('邀请链接已复制', 'ok'))
                          .catch(() => toast(`邀请码：${c.code}`))
                      } else {
                        toast(`邀请码：${c.code}`)
                      }
                    }}
                  >
                    复制邀请链接
                  </button>
                  <button
                    type="button"
                    className="bh-mis-act"
                    onClick={() => toast('成员管理属于 P1，接口就绪后接上')}
                  >
                    管理成员
                  </button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div
            className="flex flex-col items-center justify-center rounded-2xl py-16"
            style={{ background: 'var(--card)', border: '1px solid var(--line)' }}
          >
            <span className="text-[34px]">👥</span>
            <p className="mt-3 text-[14px] font-bold" style={{ color: 'var(--ink)' }}>
              还没有班级
            </p>
            <p className="mt-1 text-[12px]" style={{ color: 'var(--ink-faint)' }}>
              创建一个班，就能给成员布置作业了
            </p>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="mt-5 rounded-full px-5 py-2 text-[13px] font-bold text-white v41-btn-grape"
            >
              创建班级
            </button>
          </div>
        )}

        <div className="v3-sec-head mt-8">
          <div className="v3-sec-title">
            我的申请{' '}
            <span className="ml-1.5 text-xs font-normal text-[var(--ink-faint)]">
              共 {joined.length} 条
            </span>
          </div>
          <div className="flex items-center gap-2" />
        </div>

        {joined.length ? (
          <div
            className="overflow-hidden rounded-2xl"
            style={{ background: 'var(--card)', border: '1px solid var(--line)' }}
          >
            {joined.map((j, i) => (
              <div
                key={`${j.code}-${j.at}`}
                className="flex items-center gap-3 px-4 py-3"
                style={{ borderTop: i === 0 ? 'none' : '1px solid var(--line)' }}
              >
                <span className="text-[16px]">📨</span>
                <span className="min-w-0 flex-1">
                  <b className="block text-[13px] font-bold" style={{ color: 'var(--ink)' }}>
                    邀请码 {j.code}
                  </b>
                  <em className="text-[11px] not-italic" style={{ color: 'var(--ink-faint)' }}>
                    {new Date(j.at).toLocaleString('zh-CN')} 提交
                  </em>
                </span>
                <span className="text-[11px] font-bold" style={{ color: 'var(--mango-deep)' }}>
                  等待管理员确认
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div
            className="rounded-2xl px-4 py-6 text-center text-[12px]"
            style={{
              background: 'var(--card)',
              border: '1px solid var(--line)',
              color: 'var(--ink-faint)',
            }}
          >
            还没有申请记录。拿到同学的邀请码，点右上角「加入班级」
          </div>
        )}
      </div>

      <Modal
        open={createOpen}
        title="创建班级"
        onClose={() => setCreateOpen(false)}
        footer={
          <>
            <button
              type="button"
              className="bh-btn bh-btn-ghost"
              onClick={() => setCreateOpen(false)}
            >
              取消
            </button>
            <button type="button" className="bh-btn bh-btn-grape" onClick={create}>
              创建
            </button>
          </>
        }
      >
        <div className="bh-field">
          <label htmlFor="cls-name">班级名称</label>
          <input
            id="cls-name"
            className="bh-input"
            placeholder="如：2026 考研 408 冲刺班"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="bh-field">
          <label htmlFor="cls-desc">班级简介</label>
          <input
            id="cls-desc"
            className="bh-input"
            placeholder="一句话说明这个班"
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
          />
        </div>
      </Modal>

      <Modal
        open={joinOpen}
        title="加入班级"
        onClose={() => setJoinOpen(false)}
        footer={
          <>
            <button type="button" className="bh-btn bh-btn-ghost" onClick={() => setJoinOpen(false)}>
              取消
            </button>
            <button type="button" className="bh-btn bh-btn-grape" onClick={join}>
              加入
            </button>
          </>
        }
      >
        <div className="bh-field">
          <label htmlFor="cls-code">邀请码</label>
          <input
            id="cls-code"
            className="bh-input"
            placeholder="输入 6 位邀请码"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
          />
        </div>
        <p className="bh-hint">提交后需要班级管理员确认才能进班。</p>
      </Modal>
    </main>
  )
}
