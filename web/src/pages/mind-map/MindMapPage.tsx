import { useEffect, useRef, useState } from 'react'
import type MindElixir from 'mind-elixir'
import type { MindElixirData } from 'mind-elixir'
import { PageTitleIcon } from '../../components/AppShell/NavigationIcon'
import { Skeleton, SkeletonBlock } from '../../components/Skeleton/Skeleton'
import { toast } from '../../lib/toast'
import { useTheme } from '../../lib/theme'
import { useAuth } from '../../stores/auth'
import styles from './MindMapPage.module.css'

const starter: MindElixirData = {
  direction: 2,
  nodeData: {
    id: 'root', topic: '学习计划', children: [
      {
        id: 'goals', topic: '学习目标', direction: 0, children: [
          { id: 'core', topic: '梳理核心概念' },
          { id: 'tasks', topic: '拆解本周任务' },
        ],
      },
      {
        id: 'practice', topic: '练习巩固', direction: 1, children: [
          { id: 'examples', topic: '完成经典例题' },
          { id: 'errors', topic: '整理错题' },
        ],
      },
      {
        id: 'review', topic: '阶段复盘', direction: 1, children: [
          { id: 'notes', topic: '记录薄弱环节' },
          { id: 'next', topic: '安排下次复习' },
        ],
      },
    ],
  },
}

const palette = ['#8165e6', '#0eaa98', '#e7785f', '#398dec', '#cc69a1', '#c58d21']

export function MindMapPage() {
  const userId = useAuth((state) => state.user?.id)

  return (
    <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main" style={{ background: 'var(--color-bg)' }}>
      <div className="app-page-content">
        <header className="v3-page-head">
          <h1 className="v41-page-title flex items-center gap-2"><PageTitleIcon route="/mind-map" />思维导图</h1>
        </header>
        {userId !== undefined && <MapEditor key={userId} storageKey={`bh.mind-map.${userId}`} />}
      </div>
    </main>
  )
}

function MapEditor({ storageKey }: { storageKey: string }) {
  const canvas = useRef<HTMLDivElement>(null)
  const instance = useRef<MindElixir>()
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [saved, setSaved] = useState<'new' | 'saved' | 'error'>('new')
  const [selection, setSelection] = useState({ editable: false, removable: false })
  const [history, setHistory] = useState({ undo: false, redo: false })
  const [scale, setScale] = useState(100)
  const [exporting, setExporting] = useState(false)

  useEffect(() => {
    const el = canvas.current!
    let disposed = false
    let mind: MindElixir | undefined
    let initialized = false
    let unsubscribeTheme: (() => void) | undefined

    async function init() {
      const [{ default: Editor }] = await Promise.all([import('mind-elixir'), import('mind-elixir/style.css')])
      if (disposed) return

      const theme = (dark: boolean) => {
        const base = dark ? Editor.DARK_THEME : Editor.THEME
        return {
          ...base, palette, cssVar: {
            ...base.cssVar,
            '--bgcolor': 'transparent',
            '--root-bgcolor': '#5142ba',
            '--root-color': '#fff',
            '--root-border-color': '#8c80ec',
            '--root-radius': '14px',
            '--main-radius': '10px',
            '--main-bgcolor': dark ? '#292842' : '#fff',
            '--selected': dark ? '#aaa0ff' : '#6b55dc',
            '--topic-padding': '7px 12px',
          },
        }
      }
      const currentTheme = () => theme(useTheme.getState().dark)
      let restored: MindElixirData | undefined
      try {
        const raw = localStorage.getItem(storageKey)
        if (raw) restored = JSON.parse(raw) as MindElixirData
      } catch {
        setSaved('error')
      }

      const editor = new Editor({
        el, theme: currentTheme(), direction: Editor.SIDE, newTopicName: '新主题',
        toolBar: false, contextMenu: false, allowUndo: true, scaleMin: 0.15,
        handleWheel(event) {
          if (!event.ctrlKey && !event.metaKey) return
          event.preventDefault()
          editor.scale(editor.scaleVal * (event.deltaY < 0 ? 1.1 : 1 / 1.1))
        },
      })
      mind = editor
      const error = await editor.init({ ...structuredClone(restored ?? starter), theme: currentTheme() })
      initialized = true
      if (disposed) {
        editor.destroy()
        return
      }
      if (error) throw error

      const updateSelection = () => setSelection({
        editable: !!editor.currentNode,
        removable: editor.currentNodes.some((node) => node.nodeObj.id !== editor.nodeData.id),
      })
      const updateHistory = () => setHistory({
        undo: !!editor.historyStack?.canUndo,
        redo: !!editor.historyStack?.canRedo,
      })
      const save = () => {
        const data = editor.getData()
        delete data.theme
        try {
          localStorage.setItem(storageKey, JSON.stringify(data))
          setSaved('saved')
        } catch {
          setSaved('error')
        }
      }
      editor.bus.addListener('operation', save)
      editor.bus.addListener('selectNodes', updateSelection)
      editor.bus.addListener('unselectNodes', updateSelection)
      editor.bus.addListener('scale', (value) => setScale(Math.round(value * 100)))
      const unsubscribeHistory = editor.historyStack?.subscribe(() => {
        updateHistory()
        updateSelection()
        save()
      })
      if (unsubscribeHistory) editor.disposable.push(unsubscribeHistory)
      unsubscribeTheme = useTheme.subscribe((state, previous) => {
        if (state.dark !== previous.dark) editor.changeTheme(currentTheme())
      })
      instance.current = editor
      if (restored) setSaved('saved')
      editor.scaleFit()
      if (el.clientWidth < 500 && editor.scaleVal < 0.65) editor.scale(0.65)
      setScale(Math.round(editor.scaleVal * 100))
      setReady(true)
    }

    void init().catch(() => {
      if (!disposed) setFailed(true)
    })
    return () => {
      disposed = true
      instance.current = undefined
      unsubscribeTheme?.()
      if (initialized) mind?.destroy()
    }
  }, [storageKey])

  function addChild() {
    const editor = instance.current
    if (editor) void editor.addChild(editor.currentNode ?? editor.findEle(editor.nodeData.id))
  }

  function removeNodes() {
    const editor = instance.current
    if (editor) void editor.removeNodes(editor.currentNodes.filter((node) => node.nodeObj.id !== editor.nodeData.id))
  }

  async function download() {
    const editor = instance.current
    if (!editor) return
    setExporting(true)
    try {
      const { downloadImage } = await import('@mind-elixir/export-mindmap')
      if (instance.current === editor) await downloadImage(editor, 'png')
    } catch {
      toast('导出失败，请重试', 'error')
    } finally {
      setExporting(false)
    }
  }

  return (
    <section className={styles.workspace} aria-label="导图编辑器">
      <div className={styles.toolbar}>
        <div className={styles.tools} role="group" aria-label="编辑节点">
          <button className="bh-btn bh-btn-primary" disabled={!ready} onClick={addChild}>＋ 子节点</button>
          <button className="bh-btn bh-btn-ghost" disabled={!selection.editable} onClick={() => void instance.current?.beginEdit()}>编辑</button>
          <button className="bh-btn bh-btn-ghost" disabled={!selection.removable} onClick={removeNodes}>删除</button>
          <button className="bh-btn bh-btn-ghost" disabled={!history.undo} onClick={() => instance.current?.undo()}>撤销</button>
          <button className="bh-btn bh-btn-ghost" disabled={!history.redo} onClick={() => instance.current?.redo()}>重做</button>
        </div>
        <button className="bh-btn bh-btn-ghost" disabled={!ready || exporting} onClick={() => void download()}>
          {exporting ? '导出中…' : '导出 PNG'}
        </button>
      </div>
      <div className={styles.stage}>
        <div ref={canvas} className={styles.canvas} aria-label="思维导图画布" data-ready={ready || undefined} />
        <div className={styles.message}>
          <Skeleton pending={!ready && !failed} label="正在打开导图" placeholder={
            <div className={styles.mapSkeleton}>
              <SkeletonBlock width="72%" height={28} />
              <SkeletonBlock width="86%" height={40} />
              <SkeletonBlock width="72%" height={28} />
            </div>
          }>{failed && <p role="alert">导图打开失败，请刷新重试</p>}</Skeleton>
        </div>
        <div className={styles.zoom} role="group" aria-label="画布缩放">
          <button className="bh-btn bh-btn-ghost" aria-label="缩小" disabled={!ready} onClick={() => {
            const editor = instance.current
            if (editor) editor.scale(editor.scaleVal / 1.2)
          }}>−</button>
          <span>{scale}%</span>
          <button className="bh-btn bh-btn-ghost" aria-label="放大" disabled={!ready} onClick={() => {
            const editor = instance.current
            if (editor) editor.scale(editor.scaleVal * 1.2)
          }}>＋</button>
          <button className="bh-btn bh-btn-ghost" disabled={!ready} onClick={() => instance.current?.scaleFit()}>适应画布</button>
        </div>
      </div>
      <footer className={styles.footer}>
        <span>双击编辑节点 · 拖动画布移动</span>
        <span role="status" data-save={saved}>{saved === 'error' ? '浏览器保存失败' : saved === 'saved' ? '已保存在此浏览器' : '编辑后自动保存到此浏览器'}</span>
      </footer>
    </section>
  )
}
