import type { Question } from '../data/types'

export const practiceMinePath = '/practice/mine'
export const libraryMinePath = '/library/mine'
export const mindMapMinePath = '/mind-map/mine'
export const practiceOfficialPath = '/practice/official'
export const practiceOfficialPaperPattern = practiceOfficialPath + '/:paperCode'
export const practiceMinePaperPattern = practiceMinePath + '/:paperNumber'
export const practiceOfficialComprehensivePath = '/practice/official/comprehensive'
export const practiceComprehensivePaperPattern = practiceOfficialComprehensivePath + '/:paperKey'
export const practicePaperNewPath = practiceMinePath + '/new'
export const practicePaperEditPattern = practiceMinePaperPattern + '/edit'
export const practicePaperPreviewPath = practiceMinePath + '/preview'
export const libraryOfficialPath = '/library/official'
export const mindMapOfficialPath = '/mind-map/official'
export const notesDraftsPath = '/notes/drafts'
export const notesDeletedPath = '/notes/deleted'
export const notesMinePath = '/notes/mine'
export const classesMinePath = '/classes/mine'
export const classesLobbyPath = '/classes/lobby'
export const classSectionPatterns = [
  '/classes/:classId/overview',
  '/classes/:classId/tasks',
  '/classes/:classId/resources',
  '/classes/:classId/discussions',
  '/classes/:classId/members',
  '/classes/:classId/requests',
]
export const calendarModes = ['month', 'year', 'list'] as const
export type CalendarMode = (typeof calendarModes)[number]
export type ClassSection = 'overview' | 'tasks' | 'resources' | 'discussions' | 'members'
export const classPaperPattern = '/classes/:classId/papers/:paperId'
export const classAttemptPattern = classPaperPattern + '/attempts/:attemptId'
export const libraryQuestionPattern = '/library/:questionCode'
export const libraryCustomQuestionPattern = libraryMinePath + '/:customQuestionId'
export const mistakesQuestionPattern = '/mistakes/:questionCode'
export const recordsQuestionPattern = '/records/:questionCode'

export function libraryQuestionCode({ year, number, type }: Question) {
  if (year === undefined || number === undefined) return undefined
  const typeDigit = type === '综合题' ? '1' : '0'
  return String(year) + typeDigit + String(number).padStart(2, '0')
}

export const libraryQuestionPath = (question: Question) =>
  '/library/' + encodeURIComponent(libraryQuestionCode(question) ?? question.id)
export const mistakesQuestionPath = (question: Question) =>
  '/mistakes/' + encodeURIComponent(libraryQuestionCode(question) ?? question.id)
export const recordsQuestionPath = (question: Question) =>
  '/records/' + encodeURIComponent(libraryQuestionCode(question) ?? question.id)
export const libraryCustomQuestionPath = (id: number) => libraryMinePath + '/' + id
export const practiceQuestionPath = (id: string) => '/practice/questions/' + encodeURIComponent(id)
export const practiceAttemptPath = (id: string) => '/practice/attempts/' + encodeURIComponent(id)
export type PracticePaperKind = 'all' | 'choice' | 'comprehensive'

export function practiceOfficialListPath(kind: PracticePaperKind, searchParams?: URLSearchParams) {
  const params = new URLSearchParams(searchParams)
  params.set('kind', kind)
  return withSearch(practiceOfficialPath, params)
}

export function practicePaperKind(key: string): PracticePaperKind {
  if (key.startsWith('mixed-')) return 'all'
  return key.startsWith('comprehensive-') ? 'comprehensive' : 'choice'
}

export function practicePaperPath(key: string, round?: number) {
  const kind = practicePaperKind(key)
  const suffix = kind === 'all' ? '1' : kind === 'choice' ? '2' : '3'
  const path = key.startsWith('mine-')
    ? `${practiceMinePath}/${encodeURIComponent(key.slice(5))}`
    : `${practiceOfficialPath}/${key.replace(/^(?:(?:mixed|comprehensive)-)?(?:year-)?/, '')}${suffix}`
  return round === undefined ? path : `${path}?round=${round}`
}

export function officialPracticePaperKey(code: string) {
  const match = /^([1-9]\d{3}|all)([123])$/.exec(code)
  if (!match) return undefined
  const [, year, kind] = match
  if (year === 'all') return kind === '1' ? 'mixed-all' : kind === '2' ? 'all' : 'comprehensive-all'
  const prefix = kind === '1' ? 'mixed-' : kind === '3' ? 'comprehensive-' : ''
  return `${prefix}year-${year}`
}
export const practicePaperEditPath = (key: string) => practicePaperPath(key) + '/edit'
export const classPath = (id: number) => '/classes/' + id
export const classSectionPath = (id: number, section: ClassSection) => `${classPath(id)}/${section}`
export const calendarPath = (mode: CalendarMode) => '/calendar/' + mode
export const classPaperPath = (classId: number, paperId: number) => `${classPath(classId)}/papers/${paperId}`
export const classAttemptPath = (classId: number, paperId: number, attemptId: number) => `${classPaperPath(classId, paperId)}/attempts/${attemptId}`
export const schedulePath = (id: string) => '/schedule/' + encodeURIComponent(id)

export function withSearch(path: string, params: URLSearchParams) {
  const search = params.toString()
  return search ? `${path}?${search}` : path
}

export function legacyStudyPath(path: string, search: string) {
  const params = new URLSearchParams(search)
  const pathname = path.replace(/\/$/, '')
  switch (pathname) {
    case '/practice': {
      const attempt = params.get('attempt')
      const question = params.get('q')
      const target = attempt ? practiceAttemptPath(attempt) : question ? practiceQuestionPath(question) : null
      if (target) {
        params.delete('attempt')
        params.delete('q')
        params.delete('tab')
        return withSearch(target, params)
      }
      if (params.get('mode') === 'redo-all') return null
      const mine = params.get('tab') === 'mine'
      params.delete('tab')
      if (mine) params.delete('kind')
      else if (!params.has('kind')) params.set('kind', 'all')
      return withSearch(mine ? practiceMinePath : practiceOfficialPath, params)
    }
    case practiceOfficialPath:
      return params.has('kind') || params.get('mode') === 'redo-all' ? null : practiceOfficialListPath('all', params)
    case practiceOfficialComprehensivePath:
      return practiceOfficialListPath('comprehensive', params)
    case practiceMinePath:
      if (!params.has('kind')) return null
      params.delete('kind')
      return withSearch(practiceMinePath, params)
    case '/library': {
      const mine = params.get('tab') === 'mine'
      params.delete('tab')
      return withSearch(mine ? libraryMinePath : libraryOfficialPath, params)
    }
    case '/mind-map': {
      const mine = params.get('view') === 'my'
      params.delete('view')
      return withSearch(mine ? mindMapMinePath : mindMapOfficialPath, params)
    }
    case '/notes': {
      const view = params.get('view')
      if (params.has('at')) return null
      const draft = params.get('draft')
      params.delete('view')
      params.delete('draft')
      const target = view === 'drafts'
        ? draft ? `${notesDraftsPath}/${encodeURIComponent(draft)}` : notesDraftsPath
        : view === 'deleted' ? notesDeletedPath : notesMinePath
      return withSearch(target, params)
    }
    case '/calendar': {
      const mode = calendarModes.find((item) => item === params.get('view'))
      if (!mode) return null
      params.delete('view')
      return withSearch(calendarPath(mode), params)
    }
  }
  if (/^\/notes\/\d+$/.test(pathname) && params.get('view') === 'deleted') {
    params.delete('view')
    return withSearch(pathname.replace('/notes/', notesDeletedPath + '/'), params)
  }
  const classMatch = pathname.match(/^\/classes(?:\/(\d+)(?:\/papers\/(\d+))?)?$/)
  if (classMatch) {
    const classId = Number(classMatch[1] ?? params.get('class'))
    const paperId = Number(classMatch[2] ?? params.get('paper'))
    const attemptId = Number(params.get('attempt'))
    if (!Number.isSafeInteger(classId) || classId <= 0) {
      if (pathname !== '/classes') return null
      params.delete('class')
      return withSearch(params.has('invite') ? classesLobbyPath : classesMinePath, params)
    }
    if (Number.isSafeInteger(paperId) && paperId > 0 && (!classMatch[2] || params.has('attempt'))) {
      params.delete('class')
      params.delete('paper')
      params.delete('attempt')
      return withSearch(Number.isSafeInteger(attemptId) && attemptId > 0
        ? classAttemptPath(classId, paperId, attemptId) : classPaperPath(classId, paperId), params)
    }
    if (!classMatch[2]) {
      params.delete('class')
      if (params.has('invite')) return pathname === classPath(classId) ? null : withSearch(classPath(classId), params)
      const tab = params.get('tab')
      params.delete('tab')
      if (tab === 'requests') return withSearch(classSectionPath(classId, 'members') + '?focus=requests', params)
      const next: ClassSection = tab === 'tasks' || tab === 'resources' || tab === 'discussions' || tab === 'members' ? tab : 'overview'
      return withSearch(classSectionPath(classId, next), params)
    }
  }
  return null
}
