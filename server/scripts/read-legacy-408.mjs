import { readFileSync } from 'node:fs'

// Migration 9 remains the source of existing IDs, URLs and grading keys.
const sql = readFileSync(new URL('../migrations/000009_seed_exam_questions.up.sql', import.meta.url), 'utf8')
const inserts = sql.split('\n').filter(line => line.startsWith('INSERT INTO'))
const escapes = { 0: '\0', b: '\b', n: '\n', r: '\r', t: '\t', Z: '\x1a' }

function rows(statement) {
  const tuples = statement.split(' VALUES ')[1]
  return [...tuples.matchAll(/\(((?:'(?:[^'\\]|\\.)*'|-?\d+)(?:,(?:'(?:[^'\\]|\\.)*'|-?\d+))*)\)(?:,|;)/gs)]
    .map(([, row]) => [...row.matchAll(/'((?:[^'\\]|\\.)*)'|(-?\d+)/gs)]
      .map(([, value, number]) => value === undefined ? Number(number) : value.replace(/\\(.)/gs, (_, char) => escapes[char] ?? char)))
}

export const answers = new Map(rows(inserts[0]).map(([id, , answer]) => [id, answer]))
export const data = inserts.filter(line => line.startsWith('INSERT INTO `practice_question_detail`'))
  .flatMap(rows)
  .map(([id, , , chapter, , , stem, options, explanation, , , source]) =>
    ({ id, chapter, stem, ...JSON.parse(options), explanation, source }))

if (data.length !== 720 || answers.size !== 720 || new Set(data.map(q => q.id)).size !== 720) {
  throw new Error('历史题库的题目数量或题号不正确')
}
