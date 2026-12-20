let mermaidInitialized = false
let mermaidCounter = 0

export async function renderMermaidSvg(code: string): Promise<string> {
  const { default: mermaid } = await import('mermaid')
  if (!mermaidInitialized) {
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'default' })
    mermaidInitialized = true
  }
  const id = `bh-mermaid-${++mermaidCounter}`
  const { svg } = await mermaid.render(id, code)
  return svg
}

export function hydrateMermaidBlocks(
  root: HTMLElement,
  options: { diagramClass: string; editable?: boolean },
): () => void {
  const pres = Array.from(root.querySelectorAll<HTMLPreElement>('pre[data-language]')).filter(
    (pre) => pre.dataset.language?.toLowerCase() === 'mermaid',
  )
  if (pres.length === 0) return () => {}

  let cancelled = false
  const placeholders = pres.map((pre) => {
    const code = pre.querySelector('code')?.textContent?.trim() ?? ''
    const container = document.createElement('div')
    container.className = options.diagramClass
    container.dataset.mermaidSource = code
    container.textContent = '正在渲染图表…'
    if (options.editable) {
      container.contentEditable = 'false'
    }
    pre.before(container)
    return { pre, container, code, rendered: false }
  })

  void (async () => {
    for (const item of placeholders) {
      const { pre, container, code } = item
      if (cancelled) return
      if (!code) {
        container.remove()
        continue
      }
      try {
        const svg = await renderMermaidSvg(code)
        if (cancelled) return
        container.innerHTML = svg
        item.rendered = true
        if (options.editable) {
          pre.remove()
        } else {
          pre.hidden = true
        }
      } catch {
        if (cancelled) return
        container.remove()
        pre.hidden = false
      }
    }
  })()

  return () => {
    cancelled = true
    for (const item of placeholders) {
      if (!item.rendered || !options.editable) {
        item.container.remove()
        item.pre.hidden = false
      }
    }
  }
}
