const FENCE_RE = /^ {0,3}```/gm

function wrapBareMath(text: string): string {
  return text
    .split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$|https?:\/\/\S+)/g)
    .map((part, idx) => {
      if (idx % 2 === 1) return part
      return part
        .replace(
          /(?<![\w$])(\d+(?:\.\d+)?)\s*×\s*(\d+)\^(?:\{([^}]+)\}|(-?\d+))(?![\w$])/g,
          (_m, coef: string, base: string, bracedExp: string | undefined, plainExp: string | undefined) =>
            `$${coef} \\times ${base}^{${bracedExp ?? plainExp}}$`,
        )
        .replace(
          /(?<![\w$])(\d+|[a-zA-Z])\^(?:\{([^}]+)\}|(-?\d+))(?![\w$])/g,
          (_m, base: string, bracedExp: string | undefined, plainExp: string | undefined) =>
            `$${base}^{${bracedExp ?? plainExp}}$`,
        )
    })
    .join('')
}

function transformNonCodeMarkdown(text: string): string {
  // Split by inline code spans so LaTeX delimiters inside `...` are left untouched.
  return text
    .split(/(`+[^`]*?`+)/g)
    .map((part, idx) => {
      if (idx % 2 === 1) return part
      const normalized = part
        .replace(/\\\[([\s\S]+?)\\\]/g, (_m, inner: string) => `\n$$\n${inner.trim()}\n$$\n`)
        .replace(/\\\((.+?)\\\)/g, (_m, inner: string) => `$${inner.trim()}$`)
      return wrapBareMath(normalized)
    })
    .join('')
}

/**
 * 预处理 AI 输出的 Markdown：
 * 1. 非代码区域将 `\( \)` / `\[ \]` 转为 KaTeX 支持的 `$` / `$$`；
 * 2. 流式输出时临时闭合未结束的围栏代码块，避免渲染抖动。
 */
export function preprocessAssistantMarkdown(content: string, streaming = false): string {
  if (!content) return content
  let normalized = content.replace(/\r\n?/g, '\n')
  if (streaming) {
    const fenceCount = normalized.match(FENCE_RE)?.length ?? 0
    if (fenceCount % 2 === 1) {
      normalized += '\n```'
    }
  }
  return normalized
    .split(/(^ {0,3}```[\s\S]*?^ {0,3}```[ \t]*$)/gm)
    .map((segment, idx) => (idx % 2 === 1 ? segment : transformNonCodeMarkdown(segment)))
    .join('')
}

/**
 * 兜底修复 CommonMark 对中文标点紧贴 `**`（如 `**先进先出（FIFO）**的`）漏解析的问题。
 * 跳过 `<pre>`、`<code>` 与 HTML 标签，仅处理正文文本节点。
 */
export function fixResidualCjkBold(html: string): string {
  if (!html || !html.includes('**')) return html
  return html
    .split(/(<pre\b[\s\S]*?<\/pre>|<code\b[\s\S]*?<\/code>|<[^>]+>)/gi)
    .map((segment, idx) => {
      if (idx % 2 === 1 || !segment.includes('**')) return segment
      return segment.replace(/\*\*([^\n*](?:[^\n]*?[^\n\s*])?)\s*\*\*/g, '<strong>$1</strong>')
    })
    .join('')
}
