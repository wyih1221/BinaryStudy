import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { data, answers } from './read-legacy-408.mjs'

const require = createRequire(new URL('../../web/package.json', import.meta.url))
const Turndown = require('turndown')
const domino = require(require.resolve('@mixmark-io/domino', { paths: [require.resolve('turndown')] }))
const { gfm } = require('turndown-plugin-gfm')

const [source, output] = process.argv.slice(2)
if (!source || !output) throw new Error('用法：node server/scripts/rebuild-408-markdown.mjs <题源 HTML 目录> <输出目录>')
const turndown = new Turndown({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' })
turndown.use(gfm)
turndown.addRule('sourceLinks', { filter: 'a', replacement: (text) => text })

const symbols = new Map(Object.entries({
  '≥': '\\ge ', '≤': '\\le ', '≠': '\\ne ', '×': '\\times ', '÷': '\\div ',
  '−': '-', '⋅': '\\cdot ', '·': '\\cdot ', '⋯': '\\cdots ', '…': '\\ldots ', '∞': '\\infty ',
  '→': '\\to ', '←': '\\leftarrow ', '⇒': '\\Rightarrow ', '∈': '\\in ', '∼': '\\sim ',
  'Σ': '\\Sigma ', '∑': '\\sum ', 'π': '\\pi ', 'θ': '\\theta ', 'Θ': '\\Theta ',
  'α': '\\alpha ', 'β': '\\beta ', 'λ': '\\lambda ', 'μ': '\\mu ', 'φ': '\\phi ',
  '%': '\\%', '#': '\\#', '&': '\\&', '{': '\\{', '}': '\\}', '_': '\\_', '$': '\\$',
  '\u200B': '', '\uFEFF': '', '\u00A0': '\\;',
}))

function mathText(value) {
  return Array.from(value, char => symbols.get(char) ?? char).join('')
}

function math(node) {
  if (!node) return ''
  if (node.nodeType === 3) return mathText(node.data)
  if (node.nodeType !== 1) return ''
  const has = (name) => node.classList.contains(name)
  const rows = () => Array.from(node.querySelector('.vlist')?.children ?? [])
    .filter(row => row.lastElementChild && !row.lastElementChild.classList.contains('pstrut'))
  const children = () => Array.from(node.childNodes, math).join('')
  if (has('msupsub')) {
    return rows().map(row => {
      const top = parseFloat(row.style.top)
      const strut = parseFloat(row.firstElementChild.style.height)
      const marker = top + strut < 0 ? '^' : '_'
      return marker + '{' + math(row.lastElementChild) + '}'
    }).join('')
  }
  if (has('mfrac')) {
    const parts = rows().filter(row => !row.lastElementChild.classList.contains('frac-line'))
    if (parts.length === 2) return '\\frac{' + math(parts[1].lastElementChild) + '}{' + math(parts[0].lastElementChild) + '}'
  }
  if (has('mtable')) {
    const columns = Array.from(node.children).filter(column => /\bcol-align-/.test(column.className))
      .map(column => Array.from(column.querySelector('.vlist')?.children ?? [], row => math(row.lastElementChild)))
    if (columns.length && columns.every(column => column.length === columns[0].length)) {
      return '\\begin{matrix}' + columns[0].map((_, i) => columns.map(column => column[i]).join('&')).join('\\\\') + '\\end{matrix}'
    }
  }
  if (has('sqrt')) {
    const value = rows().map(row => math(row.lastElementChild)).find(Boolean)
    if (value) return '\\sqrt{' + value + '}'
  }
  if (has('mopen') && node.querySelector('svg') && !node.textContent.replace(/\u200b/g, '').trim()) return '\\left['
  if (has('mclose') && node.querySelector('svg') && !node.textContent.replace(/\u200b/g, '').trim()) return '\\right]'
  if (has('overline')) {
    const value = rows().map(row => math(row.lastElementChild)).find(Boolean)
    if (value) return '\\overline{' + value + '}'
  }
  if (has('strut') || has('pstrut') || has('vlist-s') || node.localName === 'svg') return ''
  if (has('mop') && node.textContent === 'lim') return '\\lim '
  return children()
}

function normalizeSVG(svg, label) {
  for (const foreign of Array.from(svg.querySelectorAll('foreignObject'))) {
    let fallback = foreign.nextElementSibling
    if (!fallback) {
      const box = foreign.firstElementChild
      const x = parseFloat(box?.style.marginLeft)
      const y = parseFloat(box?.style.paddingTop)
      const width = parseFloat(box?.style.width)
      const size = parseFloat(box?.querySelector('font, span')?.style.fontSize ?? box?.firstElementChild?.firstElementChild?.style.fontSize)
      if (![x, y, width, size].every(Number.isFinite)) throw new Error(label + ' 的 SVG 标签缺少定位')
      fallback = svg.ownerDocument.createElementNS(svg.namespaceURI, 'text')
      fallback.setAttribute('x', String(x + width / 2))
      fallback.setAttribute('y', String(y))
      fallback.setAttribute('dominant-baseline', 'central')
      fallback.setAttribute('text-anchor', 'middle')
      fallback.setAttribute('font-family', 'sans-serif')
      fallback.setAttribute('font-size', String(size))
      fallback.textContent = foreign.textContent.trim()
    }
    if (foreign.parentNode.localName !== 'switch' || !fallback || !['image', 'text'].includes(fallback.localName)) {
      throw new Error(label + ' 的 SVG 缺少可独立显示的文字图层')
    }
    foreign.parentNode.parentNode.replaceChild(fallback, foreign.parentNode)
  }
  for (const node of Array.from(svg.querySelectorAll('script, a'))) throw new Error(label + ' 的 SVG 含主动内容：' + node.localName)
  svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  svg.removeAttribute('content')
  svg.style.setProperty('color-scheme', 'light')
  return svg.outerHTML.replaceAll('&nbsp;', '&#160;')
}

function markdown(container, id, section, assets) {
  const doc = container.ownerDocument
  const equations = []
  for (const element of Array.from(container.querySelectorAll('.katex'))) {
    const display = element.parentNode.classList.contains('katex-display')
    const target = display ? element.parentNode : element
    const formula = math(element.querySelector('.katex-html')).replace(/\uE020\s*=/g, '\\ne ').trim()
    const prefix = display ? '\n\n$$\n' : '$'
    const suffix = display ? '\n$$\n\n' : '$'
    equations.push(prefix + formula + suffix)
    target.parentNode.replaceChild(doc.createTextNode('BINARYSTUDYMATH' + equations.length + 'TOKEN'), target)
  }
  let index = 0
  for (const img of Array.from(container.querySelectorAll('img'))) {
    const match = /^\/images\/([\w-]+\.(png|jpg))$/.exec(img.getAttribute('src'))
    if (!match) throw new Error(id + ' 的题图地址需要核实：' + img.getAttribute('src'))
    const name = section + '-source' + (++index) + '.' + match[2]
    assets.set(name, readFileSync(join(source, match[1])))
    img.setAttribute('src', id + '/' + name)
    img.setAttribute('alt', '题目附图 ' + index)
  }
  for (const svg of Array.from(container.querySelectorAll('svg')).filter(svg => !svg.parentElement.closest('svg'))) {
    const name = section + '-' + (++index) + '.svg'
    assets.set(name, normalizeSVG(svg, id))
    const img = doc.createElement('img')
    img.setAttribute('src', id + '/' + name)
    img.setAttribute('alt', '题目附图 ' + index)
    svg.parentNode.replaceChild(img, svg)
  }
  for (const br of Array.from(container.querySelectorAll('br'))) {
    // Marked opens single Markdown line breaks in question content.
    br.parentNode.replaceChild(doc.createTextNode('BINARYSTUDYBREAKTOKEN'), br)
  }
  return turndown.turndown(container)
    .replace(/BINARYSTUDYMATH(\d+)TOKEN/g, (_, number) => equations[Number(number) - 1])
    .replace(/BINARYSTUDYBREAKTOKEN/g, '\n')
    .replace(/[\u200B\u2060\uFEFF]/g, '')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

let written = 0
for (let year = 2009; year <= 2026; year++) {
  const input = join(source, 'binarystudy-408-' + year + '.html')
  if (!existsSync(input)) continue
  const doc = domino.createDocument(readFileSync(input, 'utf8'))
  for (const original of data.filter(q => q.id.startsWith('exam-' + year + '-'))) {
    const { id } = original
    const number = Number(id.slice(-2))
    const heading = doc.getElementById(String(number))
    if (!heading || !/^H[45]$/.test(heading.tagName)) continue
    const stem = doc.createElement('div')
    let node = heading.nextElementSibling
    while (node && !node.matches('.choice-container, h3, h4, h5')) {
      stem.appendChild(node.cloneNode(true))
      node = node.nextElementSibling
    }
    if (!node?.matches('.choice-container')) {
      console.log(id + ' 未找到答题区域')
      continue
    }
    const answer = node.getAttribute('data-answer')
    if (!answers.has(id) || answers.get(id) !== answer) {
      console.log(id + ' 答案有差异，保留原题，待复核')
      continue
    }
    const explanation = node.querySelector('.explanation')
    if (!explanation) continue
    for (const strong of Array.from(explanation.querySelectorAll('strong')).filter(el => el.querySelector('.correct-answer-text'))) {
      if (strong.nextElementSibling?.localName === 'br') strong.parentNode.removeChild(strong.nextElementSibling)
      strong.parentNode.removeChild(strong)
    }
    const assets = new Map()
    const sections = [['题干', markdown(stem, id, 'stem', assets)]]
    const options = Array.from(node.querySelectorAll('.choice-option'))
    for (const key of 'ABCD') {
      const option = options.find(el => el.querySelector('input')?.getAttribute('value') === key)
      const content = option?.querySelector('.choice-text')
      sections.push([key, content ? markdown(content, id, key, assets) : '见题图'])
    }
    sections.push(['解析', markdown(explanation, id, 'explanation', assets)])
    if (sections.some(([, body]) => !body || /[\uFFFD\uE000-\uF8FF]/.test(body)) ||
        (sections.some(([, body]) => body === '见题图') && !assets.has('stem-1.svg'))) {
      console.log(id + ' 存在缺失内容或未识别字符，保留原题，待复核')
      continue
    }
    if (assets.size) {
      mkdirSync(join(output, id), { recursive: true })
      for (const [name, asset] of assets) writeFileSync(join(output, id, name), asset)
    }
    const header = '# ' + id + '\n\n来源：<' + original.source + '#' + number + '>\n\n答案：' + answer
    writeFileSync(join(output, id + '.md'), header + '\n\n' + sections.map(([name, body]) => '## ' + name + '\n\n' + body).join('\n\n') + '\n')
    written++
  }
}
console.log('原网页重构 ' + written + ' 题')
