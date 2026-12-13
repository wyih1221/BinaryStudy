export const practiceMinePath = '/practice/mine'
export const libraryMinePath = '/library/mine'
export const mindMapMinePath = '/mind-map/mine'

export const practiceQuestionPath = (id: string) => '/practice/questions/' + encodeURIComponent(id)
export const practiceAttemptPath = (id: string) => '/practice/attempts/' + encodeURIComponent(id)
export const classPath = (id: number) => '/classes/' + id

export function withSearch(path: string, params: URLSearchParams) {
  const search = params.toString()
  return search ? `${path}?${search}` : path
}

export function legacyStudyPath(path: string, search: string) {
  const params = new URLSearchParams(search)
  switch (path.replace(/\/$/, '')) {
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
      if (params.get('mode') !== 'redo-all' && params.get('tab') === 'mine') {
        params.delete('tab')
        return withSearch(practiceMinePath, params)
      }
      break
    }
    case '/library':
      if (params.get('tab') === 'mine') {
        params.delete('tab')
        return withSearch(libraryMinePath, params)
      }
      break
    case '/mind-map': {
      const view = params.get('view')
      if (view === 'my' || view === 'official') {
        params.delete('view')
        return withSearch(view === 'my' ? mindMapMinePath : '/mind-map', params)
      }
      break
    }
    case '/classes': {
      const id = Number(params.get('class'))
      if (Number.isSafeInteger(id) && id > 0) {
        params.delete('class')
        return withSearch(classPath(id), params)
      }
      break
    }
  }
  return null
}
