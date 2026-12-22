import { readFileSync, writeFileSync } from 'node:fs'

const [source, destination] = process.argv.slice(2)
if (!source || !destination) throw new Error('用法: node prepare-408-quiz.mjs <原始 JSON> <导入 JSON>')

const input = JSON.parse(readFileSync(source, 'utf8'))
if (!Array.isArray(input) || input.length !== 720) throw new Error('期待 720 道题')

const entities = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  times: '×', divide: '÷', minus: '−', le: '≤', ge: '≥', ne: '≠',
  alpha: 'α', beta: 'β', theta: 'θ', pi: 'π', sum: '∑', hellip: '…',
}

function plainText(html = '') {
  return String(html)
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, '')
    .replace(/<(?:script|style)\b[\s\S]*?<\/(?:script|style)>/gi, '')
    .replace(/<\/?(?:br|p|div|pre|li|tr)\b[^>]*>/gi, '\n')
    .replace(/<\/(?:td|th)>/gi, '  ')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#(?:x[\da-f]+|\d+)|[a-z]+);/gi, (whole, name) => {
      if (!name.startsWith('#')) return entities[name] ?? whole
      const hex = name[1]?.toLowerCase() === 'x'
      const value = Number.parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10)
      return value <= 0x10ffff ? String.fromCodePoint(value) : whole
    })
    .replace(/\n[ \t]*\n+/g, '\n\n')
    .trim()
}

function readFigures(html = '') {
  return (String(html).match(/<svg\b[\s\S]*?<\/svg>/gi) ?? []).map((figure) =>
    /^<svg\b[^>]*\sxmlns=/.test(figure) ? figure : figure.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"'),
  )
}

function topicsFor(value) {
  const terms = (Array.isArray(value) ? value : [value]).flatMap((text) =>
    String(text ?? '').split(/[,，、;；|]+/).map((part) => part.trim()).filter(Boolean),
  )
  if (terms.some((term) => /^(?:栈|顺序栈|链栈|共享栈|栈和队列|栈与队列|出栈|入栈)|(?:^|[（(])Stack(?:$|[）)])/i.test(term))) {
    terms.push('栈')
  }
  return [...new Set(terms)]
}

const questions = input.map((item) => {
  const id = `${item.year} 年第 ${item.num} 题`
  const topics = topicsFor(item.tags).filter((topic) => topic !== '未分类' && topic !== '待分类')
  if (topics.length === 0) throw new Error(`${id} 缺少知识点标签`)
  const figures = readFigures(item.stem_html)
  const sourceOptions = item.options.length === 0 && item.options_in_svg && figures.length
    ? [...'ABCD'].map((label) => ({ label, text: '见题图' }))
    : item.options
  const options = sourceOptions.map((entry, index) => {
    const optionFigures = readFigures(entry.html)
    const text = plainText(entry.html) || String(entry.text ?? '').trim()
    if (!text && !optionFigures.length && !(item.options_in_svg && figures.length)) {
      throw new Error(`${id} 缺少选项 ${'ABCD'[index]} 的内容`)
    }
    return {
      key: entry.label,
      text: text || (optionFigures.length ? '' : '见题图'),
      analysis: '',
      ...(optionFigures.length ? { figures: optionFigures } : {}),
    }
  })

  const url = new URL(item.url)
  if (url.hostname === 'www.csgraduates.com') url.protocol = 'https:'
  return {
    year: item.year,
    number: item.num,
    difficulty: '未标注',
    topics,
    stem: plainText(item.stem_html) || String(item.stem_text ?? '').trim(),
    ...(figures.length ? { figures } : {}),
    options,
    answer: item.answer,
    explanation: plainText(item.explanation_html) || String(item.explanation_text ?? '').trim(),
    sourceUrl: url.href,
  }
})

writeFileSync(destination, JSON.stringify(questions), { flag: 'wx' })
console.log(JSON.stringify({
  questions: questions.length,
  years: new Set(questions.map((question) => question.year)).size,
  withFigures: questions.filter((question) => question.figures?.length || question.options.some((option) => option.figures?.length)).length,
  stack: questions.filter((question) => question.topics.includes('栈')).length,
}))
