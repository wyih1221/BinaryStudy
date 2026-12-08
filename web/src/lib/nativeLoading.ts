interface NavigateEventLike extends Event {
  readonly canIntercept: boolean
  readonly info: unknown
  readonly signal: AbortSignal
  intercept(options?: {
    focusReset?: 'after-transition' | 'manual'
    scroll?: 'after-transition' | 'manual'
    handler?: () => Promise<void>
  }): void
}

interface NavigationLike extends EventTarget {
  navigate(
    url: string,
    options?: {
      history?: 'auto' | 'push' | 'replace'
      state?: unknown
      info?: unknown
    },
  ): { committed: Promise<unknown>; finished: Promise<unknown> }
}

interface LoadingSession {
  promise: Promise<void>
  resolve: () => void
  finished: Promise<unknown>
  startedHref: string
  endingByUs: boolean
  interruptedByExternalNav: boolean
  onStop?: () => void
}

const INDICATOR_INFO = { binaryStudyNativeLoading: true }

let activeCount = 0
let session: LoadingSession | null = null
let pendingHistoryState: { href: string; state: unknown } | null = null
let listenerAttached = false

function getNavigation(): NavigationLike | undefined {
  if (typeof window === 'undefined') return undefined
  const nav = (window as Window & { navigation?: NavigationLike }).navigation
  return nav && typeof nav.navigate === 'function' && typeof nav.addEventListener === 'function'
    ? nav
    : undefined
}

function ensureListener(nav: NavigationLike) {
  if (listenerAttached) return
  listenerAttached = true
  nav.addEventListener('navigate', (rawEvent) => {
    const event = rawEvent as NavigateEventLike
    if (event.info === INDICATOR_INFO && event.canIntercept && session) {
      const current = session
      event.intercept({
        focusReset: 'manual',
        scroll: 'manual',
        handler: () => current.promise,
      })
      event.signal.addEventListener(
        'abort',
        () => {
          if (!current.endingByUs && !current.interruptedByExternalNav) {
            current.onStop?.()
          }
        },
        { once: true },
      )
      return
    }

    if (session) {
      session.interruptedByExternalNav = true
      session = null
    }
    pendingHistoryState = null
  })
}

function startSession(nav: NavigationLike, onStop?: () => void) {
  ensureListener(nav)
  activeCount += 1

  if (session) {
    session.onStop = onStop
    return
  }

  const startedHref = window.location.href
  if (!pendingHistoryState || pendingHistoryState.href !== startedHref) {
    pendingHistoryState = { href: startedHref, state: window.history.state }
  }

  let resolve!: () => void
  const promise = new Promise<void>((res) => {
    resolve = res
  })

  const nextSession: LoadingSession = {
    promise,
    resolve,
    finished: Promise.resolve(),
    startedHref,
    endingByUs: false,
    interruptedByExternalNav: false,
    onStop,
  }
  session = nextSession

  try {
    const result = nav.navigate(startedHref, {
      history: 'replace',
      info: INDICATOR_INFO,
    })
    result.committed.catch(() => undefined)
    nextSession.finished = result.finished.catch(() => undefined)
  } catch {
    nextSession.interruptedByExternalNav = true
    if (session === nextSession) session = null
    pendingHistoryState = null
    resolve()
  }
}

async function endSession() {
  if (activeCount > 0) activeCount -= 1
  if (activeCount > 0 || !session) return

  const closing = session
  session = null
  closing.endingByUs = true
  closing.resolve()

  await closing.finished

  if (
    activeCount === 0 &&
    !closing.interruptedByExternalNav &&
    pendingHistoryState &&
    window.location.href === pendingHistoryState.href
  ) {
    const restored = pendingHistoryState.state
    pendingHistoryState = null
    window.history.replaceState(restored, '')
  } else if (activeCount === 0) {
    pendingHistoryState = null
  }
}

export async function runWithNativeLoading<T>(
  task: () => Promise<T>,
  options?: { onStop?: () => void },
): Promise<T> {
  const nav = getNavigation()
  if (!nav) return task()

  const promise = task()
  let started = false
  const timer = window.setTimeout(() => {
    started = true
    startSession(nav, options?.onStop)
  }, 0)

  try {
    return await promise
  } finally {
    window.clearTimeout(timer)
    if (started) {
      await endSession()
    }
  }
}
