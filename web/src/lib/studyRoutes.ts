export const practiceMinePath = '/practice/mine'
export const libraryMinePath = '/library/mine'
export const mindMapMinePath = '/mind-map/mine'
export const practiceOfficialPath = '/practice/official'
export const libraryOfficialPath = '/library/official'
export const mindMapOfficialPath = '/mind-map/official'
export const notesDraftsPath = '/notes/drafts'
export const notesDeletedPath = '/notes/deleted'
export const classPaperPattern = '/classes/:classId/papers/:paperId'
export const classAttemptPattern = classPaperPattern + '/attempts/:attemptId'

export const practiceQuestionPath = (id: string) => '/practice/questions/' + encodeURIComponent(id)
export const practiceAttemptPath = (id: string) => '/practice/attempts/' + encodeURIComponent(id)
export const practicePaperPath = (id: string) => '/practice/papers/' + encodeURIComponent(id)
export const classPath = (id: number) => '/classes/' + id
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
      return withSearch(mine ? practiceMinePath : practiceOfficialPath, params)
    }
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
      if (!view || params.has('at')) return null
      const draft = params.get('draft')
      params.delete('view')
      params.delete('draft')
      const target = view === 'drafts'
        ? draft ? `${notesDraftsPath}/${encodeURIComponent(draft)}` : notesDraftsPath
        : view === 'deleted' ? notesDeletedPath : '/notes'
      return withSearch(target, params)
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
    if (!Number.isSafeInteger(classId) || classId <= 0) return null
    if (Number.isSafeInteger(paperId) && paperId > 0 && (!classMatch[2] || params.has('attempt'))) {
      params.delete('class')
      params.delete('paper')
      params.delete('attempt')
      return withSearch(Number.isSafeInteger(attemptId) && attemptId > 0
        ? classAttemptPath(classId, paperId, attemptId) : classPaperPath(classId, paperId), params)
    }
    if (!classMatch[1]) {
      params.delete('class')
      return withSearch(classPath(classId), params)
    }
  }
  return null
}
