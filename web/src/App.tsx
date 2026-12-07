import type { ComponentType, ReactNode } from 'react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { matchPath, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { AppShell } from './components/AppShell/AppShell'
import { PageLoading } from './components/PageLoading/PageLoading'
import { Toaster } from './components/Toaster'
import { PlaceholderPage } from './pages/Placeholder'
import { useAuth } from './stores/auth'
import { authApi } from './api/auth'
import { ApiError, USE_MOCK } from './api/http'
import { loadPractice, usePracticeStore } from './stores/practice'
import { queryClient } from './lib/queryClient'

function lazyPage(load: () => Promise<{ default: ComponentType }>) {
  let pending: ReturnType<typeof load> | undefined
  function preload() {
    return pending ??= load().catch((error: unknown) => {
      pending = undefined
      throw error
    })
  }
  return Object.assign(lazy(preload), { preload })
}

const SchedulePage = lazyPage(() => import('./pages/schedule/SchedulePage').then((module) => ({ default: module.SchedulePage })))
const CalendarPage = lazyPage(() => import('./pages/calendar/CalendarPage').then((module) => ({ default: module.CalendarPage })))
const ClassesPage = lazyPage(() => import('./pages/classes/ClassesPage').then((module) => ({ default: module.ClassesPage })))
const DashboardPage = lazyPage(() => import('./pages/dashboard/DashboardPage').then((module) => ({ default: module.DashboardPage })))
const DiaryEditor = lazyPage(() => import('./pages/diary/DiaryEditor').then((module) => ({ default: module.DiaryEditor })))
const DiaryPage = lazyPage(() => import('./pages/diary/DiaryPage').then((module) => ({ default: module.DiaryPage })))
const AssistantPage = lazyPage(() => import('./pages/assistant/AssistantPage').then((module) => ({ default: module.AssistantPage })))
const FocusPage = lazyPage(() => import('./pages/focus/FocusPage').then((module) => ({ default: module.FocusPage })))
const FortunePage = lazyPage(() => import('./pages/fortune/FortunePage').then((module) => ({ default: module.FortunePage })))
const ForgotPasswordPage = lazyPage(() => import('./pages/forgot/ForgotPassword').then((module) => ({ default: module.ForgotPasswordPage })))
const LibraryPage = lazyPage(() => import('./pages/library/LibraryPage').then((module) => ({ default: module.LibraryPage })))
const LoginPage = lazyPage(() => import('./pages/login/Login').then((module) => ({ default: module.LoginPage })))
const MistakesPage = lazyPage(() => import('./pages/mistakes/MistakesPage').then((module) => ({ default: module.MistakesPage })))
const MindMapPage = lazyPage(() => import('./pages/mind-map/MindMapPage').then((module) => ({ default: module.MindMapPage })))
const PracticePage = lazyPage(() => import('./pages/practice/PracticePage').then((module) => ({ default: module.PracticePage })))
const ProfilePage = lazyPage(() => import('./pages/profile/ProfilePage').then((module) => ({ default: module.ProfilePage })))
const RecordsPage = lazyPage(() => import('./pages/records/RecordsPage').then((module) => ({ default: module.RecordsPage })))
const RegisterPage = lazyPage(() => import('./pages/register/Register').then((module) => ({ default: module.RegisterPage })))
const SettingsPage = lazyPage(() => import('./pages/settings/SettingsPage').then((module) => ({ default: module.SettingsPage })))
const AdminPage = lazyPage(() => import('./pages/ported/AdminPage').then((module) => ({ default: module.AdminPage })))
const AiUsagePage = lazyPage(() => import('./pages/ported/AiUsagePage').then((module) => ({ default: module.AiUsagePage })))
const ContentPage = lazyPage(() => import('./pages/ported/ContentPage').then((module) => ({ default: module.ContentPage })))
const DemoPage = lazyPage(() => import('./pages/ported/DemoPage').then((module) => ({ default: module.DemoPage })))
const EventsPage = lazyPage(() => import('./pages/ported/EventsPage').then((module) => ({ default: module.EventsPage })))
const IndexPage = lazyPage(() => import('./pages/ported/IndexPage').then((module) => ({ default: module.IndexPage })))
const PrivacyPage = lazyPage(() => import('./pages/ported/PrivacyPage').then((module) => ({ default: module.PrivacyPage })))
const ReportsPage = lazyPage(() => import('./pages/ported/ReportsPage').then((module) => ({ default: module.ReportsPage })))
const TermsPage = lazyPage(() => import('./pages/ported/TermsPage').then((module) => ({ default: module.TermsPage })))
const UsersPage = lazyPage(() => import('./pages/ported/UsersPage').then((module) => ({ default: module.UsersPage })))

/** 带侧边栏/顶栏的应用页 */
const SHELL_ROUTES: Array<{ path: string; Page: ReturnType<typeof lazyPage>; practice?: boolean }> = [
  { path: '/dashboard', Page: DashboardPage, practice: true },
  { path: '/library', Page: LibraryPage, practice: true },
  { path: '/classes', Page: ClassesPage },
  { path: '/assistant', Page: AssistantPage },
  { path: '/practice', Page: PracticePage, practice: true },
  { path: '/mistakes', Page: MistakesPage, practice: true },
  { path: '/records', Page: RecordsPage, practice: true },
  { path: '/calendar', Page: CalendarPage },
  { path: '/focus', Page: FocusPage },
  { path: '/fortune', Page: FortunePage },
  { path: '/diary', Page: DiaryPage },
  { path: '/diary/write', Page: DiaryEditor },
  { path: '/diary/write/:at', Page: DiaryEditor },
  { path: '/mind-map', Page: MindMapPage },
  { path: '/schedule', Page: SchedulePage },
  { path: '/settings', Page: SettingsPage },
  { path: '/profile', Page: ProfilePage },
  { path: '/demo', Page: DemoPage },
]

/** 独立页（无外框） */
const STANDALONE_ROUTES: Array<{ path: string; Page: ReturnType<typeof lazyPage> }> = [
  { path: '/terms', Page: TermsPage },
  { path: '/privacy', Page: PrivacyPage },
  { path: '/admin', Page: AdminPage },
  { path: '/ai-usage', Page: AiUsagePage },
  { path: '/content', Page: ContentPage },
  { path: '/events', Page: EventsPage },
  { path: '/reports', Page: ReportsPage },
  { path: '/users', Page: UsersPage },
]

function findPage(pathname: string, authenticated: boolean) {
  const publicPage = [
    { path: '/login', Page: LoginPage },
    { path: '/register', Page: RegisterPage },
    { path: '/forgot', Page: ForgotPasswordPage },
    { path: '/landing', Page: IndexPage },
  ].find(({ path }) => matchPath(path, pathname))
  return publicPage ?? STANDALONE_ROUTES.find(({ path }) => matchPath(path, pathname)) ??
    (authenticated ? SHELL_ROUTES.find(({ path }) => matchPath(path, pathname === '/' ? '/dashboard' : pathname)) : undefined)
}

function preloadPage(pathname: string) {
  const page = findPage(pathname, Boolean(useAuth.getState().user))
  void page?.Page.preload().catch(() => { /* Navigation can retry the import. */ })
}

function RequireAuth({ children }: { children: ReactNode }) {
  const user = useAuth((s) => s.user)
  return user ? <>{children}</> : <Navigate to="/login" replace />
}

function PracticeGate({ children }: { children: ReactNode }) {
  const token = useAuth((s) => s.token)
  const loadedToken = usePracticeStore((s) => s.loadedToken)
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState(false)

  useEffect(() => {
    if (USE_MOCK || !token || loadedToken === token) return
    let active = true
    void loadPractice(token).catch(() => {
      if (active) setError(true)
    })
    return () => { active = false }
  }, [attempt, loadedToken, token])

  return (
    <AppShell>
      {USE_MOCK || loadedToken === token ? children : error ? (
        <PracticeLoadError onRetry={() => {
          setError(false)
          setAttempt((value) => value + 1)
        }} />
      ) : <main className="v3-theme min-h-screen md:ml-[260px] v41-main" aria-busy="true" />}
    </AppShell>
  )
}

function RouteContent({ children }: { children: ReactNode }) {
  return <Suspense fallback={null}>{children}</Suspense>
}

function PracticeLoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <main className="v3-theme min-h-screen md:ml-[260px] v41-main">
      <div className="app-page-content">
        <p role="alert">暂时无法读取题库或学习记录。</p>
        <button type="button" className="bh-btn bh-btn-ghost" onClick={onRetry}>重试</button>
      </div>
    </main>
  )
}

function PublicOnly({ children }: { children: ReactNode }) {
  const user = useAuth((s) => s.user)
  return user ? <Navigate to="/dashboard" replace /> : <>{children}</>
}

/** 移植页面里的链接是原生 a[href="/xxx"]，这里统一改成 SPA 跳转，避免整页刷新 */
function LinkInterceptor() {
  const navigate = useNavigate()
  const { pathname } = useLocation()

  useEffect(() => { preloadPage(pathname) }, [pathname])

  useEffect(() => {
    function onClick(event: MouseEvent) {
      if (event.defaultPrevented) return
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      if (event.button !== 0) return

      const anchor = (event.target as HTMLElement | null)?.closest?.('a[href]')
      if (!anchor) return

      const href = anchor.getAttribute('href') ?? ''
      if (!href.startsWith('/') || href.startsWith('//')) return
      if (anchor.getAttribute('target') === '_blank') return
      if (anchor.hasAttribute('download')) return

      event.preventDefault()
      navigate(href)
    }

    document.addEventListener('click', onClick)
    function onLinkIntent(event: Event) {
      if (event.type === 'pointerover' && (event as PointerEvent).pointerType !== 'mouse') return
      const link = (event.target as Element | null)?.closest<HTMLAnchorElement>('a[href]')
      if (link && link.origin === location.origin && !link.hasAttribute('download') && link.target !== '_blank') preloadPage(link.pathname)
    }
    document.addEventListener('pointerover', onLinkIntent)
    document.addEventListener('focusin', onLinkIntent)
    return () => {
      document.removeEventListener('click', onClick)
      document.removeEventListener('pointerover', onLinkIntent)
      document.removeEventListener('focusin', onLinkIntent)
    }
  }, [navigate])

  return null
}

function SessionGate({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const [initialPath] = useState(pathname)
  const [token] = useState(() => USE_MOCK ? null : useAuth.getState().token)
  const [cycleComplete, setCycleComplete] = useState(false)
  const [status, setStatus] = useState<'pending' | 'ready' | 'session-error' | 'data-error'>('pending')

  useEffect(() => {
    if (status !== 'pending') return

    let active = true
    const resolveSession = token ? authApi.me().then((user) => {
      if (!active) return
      if (useAuth.getState().token === token) useAuth.getState().setUser(user)
    }).catch((error: unknown) => {
      if (!active) return
      if (error instanceof ApiError && (error.code === 40102 || error.code === 401)) {
        if (useAuth.getState().token === token) useAuth.getState().logout()
        return
      }
      throw error
    }) : Promise.resolve()
    const likelyPage = findPage(initialPath, Boolean(token || useAuth.getState().user))
    if (likelyPage) void likelyPage.Page.preload().catch(() => {})

    void resolveSession.then(async () => {
      if (!active) return
      const { user, token: currentToken } = useAuth.getState()
      const authenticated = Boolean(user)
      const entryPath = authenticated && ['/login', '/register'].includes(initialPath) ? '/dashboard' : initialPath
      const page = findPage(entryPath, authenticated)
      const route = SHELL_ROUTES.find((route) => route.Page === page?.Page)
      try {
        await Promise.all([
          (page?.Page ?? LoginPage).preload(),
          !USE_MOCK && currentToken && route?.practice && usePracticeStore.getState().loadedToken !== currentToken
            ? loadPractice(currentToken) : undefined,
          !USE_MOCK && user && (route?.Page === DashboardPage || route?.Page === SchedulePage)
            ? import('./pages/schedule/schedule').then(({ scheduleQuery }) => queryClient.fetchQuery(scheduleQuery(user.id)))
            : undefined,
        ])
        if (active) setStatus('ready')
      } catch {
        if (!active) return
        if (currentToken && !useAuth.getState().token) {
          await LoginPage.preload()
          if (active) setStatus('ready')
          return
        }
        setStatus('data-error')
      }
    }).catch(() => {
      if (active) setStatus('session-error')
    })

    return () => { active = false }
  }, [initialPath, status, token])

  if (status === 'session-error' || status === 'data-error') {
    return (
      <main>
        <p role="alert">{status === 'session-error' ? '暂时无法验证登录状态，请检查后端是否启动。' : '暂时无法读取进站页面或数据。'}</p>
        <button type="button" onClick={() => {
          setCycleComplete(false)
          setStatus('pending')
        }}>重试</button>
      </main>
    )
  }
  if (status === 'pending' || !cycleComplete) {
    return <PageLoading label="正在加载页面" ready={status === 'ready'} onCycleComplete={setCycleComplete} />
  }
  return <>{children}</>
}

export function App() {
  return <SessionGate><AppRoutes /></SessionGate>
}

function AppRoutes() {
  return (
    <>
      <LinkInterceptor />
      <Routes>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />

        <Route
          path="/login"
          element={
            <PublicOnly>
              <RouteContent><LoginPage /></RouteContent>
            </PublicOnly>
          }
        />
        <Route
          path="/register"
          element={
            <PublicOnly>
              <RouteContent><RegisterPage /></RouteContent>
            </PublicOnly>
          }
        />

        <Route path="/forgot" element={<RouteContent><ForgotPasswordPage /></RouteContent>} />
        <Route path="/landing" element={<RouteContent><IndexPage /></RouteContent>} />

        {SHELL_ROUTES.map(({ path, Page, practice }) => (
          <Route
            key={path}
            path={path}
            element={
              <RequireAuth>
                {practice ? <PracticeGate><RouteContent><Page /></RouteContent></PracticeGate> : <AppShell><RouteContent><Page /></RouteContent></AppShell>}
              </RequireAuth>
            }
          />
        ))}

        {STANDALONE_ROUTES.map(({ path, Page }) => (
          <Route key={path} path={path} element={<RouteContent><Page /></RouteContent>} />
        ))}

        <Route
          path="*"
          element={<PlaceholderPage title="页面不存在" note="这个地址还没有对应的页面。" />}
        />
      </Routes>
      <Toaster />
    </>
  )
}
