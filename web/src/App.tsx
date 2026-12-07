import type { ComponentType, ReactNode } from 'react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { AppShell } from './components/AppShell/AppShell'
import { PageLoading } from './components/PageLoading/PageLoading'
import { Skeleton, SkeletonRows } from './components/Skeleton/Skeleton'
import { Toaster } from './components/Toaster'
import { PlaceholderPage } from './pages/Placeholder'
import { useAuth } from './stores/auth'
import { authApi } from './api/auth'
import { ApiError, USE_MOCK } from './api/http'
import { loadPractice, usePracticeStore } from './stores/practice'

const SchedulePage = lazy(() => import('./pages/schedule/SchedulePage').then((module) => ({ default: module.SchedulePage })))
const CalendarPage = lazy(() => import('./pages/calendar/CalendarPage').then((module) => ({ default: module.CalendarPage })))
const ClassesPage = lazy(() => import('./pages/classes/ClassesPage').then((module) => ({ default: module.ClassesPage })))
const DashboardPage = lazy(() => import('./pages/dashboard/DashboardPage').then((module) => ({ default: module.DashboardPage })))
const DiaryEditor = lazy(() => import('./pages/diary/DiaryEditor').then((module) => ({ default: module.DiaryEditor })))
const DiaryPage = lazy(() => import('./pages/diary/DiaryPage').then((module) => ({ default: module.DiaryPage })))
const AssistantPage = lazy(() => import('./pages/assistant/AssistantPage').then((module) => ({ default: module.AssistantPage })))
const FocusPage = lazy(() => import('./pages/focus/FocusPage').then((module) => ({ default: module.FocusPage })))
const FortunePage = lazy(() => import('./pages/fortune/FortunePage').then((module) => ({ default: module.FortunePage })))
const ForgotPasswordPage = lazy(() => import('./pages/forgot/ForgotPassword').then((module) => ({ default: module.ForgotPasswordPage })))
const LibraryPage = lazy(() => import('./pages/library/LibraryPage').then((module) => ({ default: module.LibraryPage })))
const LoginPage = lazy(() => import('./pages/login/Login').then((module) => ({ default: module.LoginPage })))
const MistakesPage = lazy(() => import('./pages/mistakes/MistakesPage').then((module) => ({ default: module.MistakesPage })))
const MindMapPage = lazy(() => import('./pages/mind-map/MindMapPage').then((module) => ({ default: module.MindMapPage })))
const PracticePage = lazy(() => import('./pages/practice/PracticePage').then((module) => ({ default: module.PracticePage })))
const ProfilePage = lazy(() => import('./pages/profile/ProfilePage').then((module) => ({ default: module.ProfilePage })))
const RecordsPage = lazy(() => import('./pages/records/RecordsPage').then((module) => ({ default: module.RecordsPage })))
const RegisterPage = lazy(() => import('./pages/register/Register').then((module) => ({ default: module.RegisterPage })))
const SettingsPage = lazy(() => import('./pages/settings/SettingsPage').then((module) => ({ default: module.SettingsPage })))
const AdminPage = lazy(() => import('./pages/ported/AdminPage').then((module) => ({ default: module.AdminPage })))
const AiUsagePage = lazy(() => import('./pages/ported/AiUsagePage').then((module) => ({ default: module.AiUsagePage })))
const ContentPage = lazy(() => import('./pages/ported/ContentPage').then((module) => ({ default: module.ContentPage })))
const DemoPage = lazy(() => import('./pages/ported/DemoPage').then((module) => ({ default: module.DemoPage })))
const EventsPage = lazy(() => import('./pages/ported/EventsPage').then((module) => ({ default: module.EventsPage })))
const IndexPage = lazy(() => import('./pages/ported/IndexPage').then((module) => ({ default: module.IndexPage })))
const PrivacyPage = lazy(() => import('./pages/ported/PrivacyPage').then((module) => ({ default: module.PrivacyPage })))
const ReportsPage = lazy(() => import('./pages/ported/ReportsPage').then((module) => ({ default: module.ReportsPage })))
const TermsPage = lazy(() => import('./pages/ported/TermsPage').then((module) => ({ default: module.TermsPage })))
const UsersPage = lazy(() => import('./pages/ported/UsersPage').then((module) => ({ default: module.UsersPage })))

/** 带侧边栏/顶栏的应用页 */
const SHELL_ROUTES: Array<{ path: string; Page: ComponentType; practice?: boolean }> = [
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
const STANDALONE_ROUTES: Array<{ path: string; Page: ComponentType }> = [
  { path: '/terms', Page: TermsPage },
  { path: '/privacy', Page: PrivacyPage },
  { path: '/admin', Page: AdminPage },
  { path: '/ai-usage', Page: AiUsagePage },
  { path: '/content', Page: ContentPage },
  { path: '/events', Page: EventsPage },
  { path: '/reports', Page: ReportsPage },
  { path: '/users', Page: UsersPage },
]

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

  if (USE_MOCK) return <AppShell>{children}</AppShell>

  return (
    <AppShell>
      <Skeleton pending={!error && loadedToken !== token} label="正在加载学习数据" placeholder={
        <main className="v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main">
          <div className="app-page-content"><section className="v3-card"><SkeletonRows count={6} /></section></div>
        </main>
      }>
        {loadedToken === token ? children : <PracticeLoadError onRetry={() => {
          setError(false)
          setAttempt((value) => value + 1)
        }} />}
      </Skeleton>
    </AppShell>
  )
}

function RouteContent({ children, shell = false }: { children: ReactNode; shell?: boolean }) {
  return <Suspense fallback={
    <main className={shell ? 'v3-theme min-h-screen pt-16 md:ml-[260px] md:pt-0 v41-main' : 'v3-theme min-h-screen'}>
      <div className="app-page-content">
        <Skeleton pending label="正在打开页面" placeholder={<section className="v3-card"><SkeletonRows count={3} /></section>} />
      </div>
    </main>
  }>{children}</Suspense>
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
    return () => document.removeEventListener('click', onClick)
  }, [navigate])

  return null
}

function SessionGate({ children }: { children: ReactNode }) {
  const [token] = useState(() => USE_MOCK ? null : useAuth.getState().token)
  const [cycleComplete, setCycleComplete] = useState(!token)
  const [status, setStatus] = useState<'pending' | 'ready' | 'error'>(
    token ? 'pending' : 'ready',
  )

  useEffect(() => {
    if (!token || status !== 'pending') return

    let active = true
    authApi.me().then((user) => {
      if (!active) return
      if (useAuth.getState().token === token) useAuth.getState().setUser(user)
      setStatus('ready')
    }).catch((error: unknown) => {
      if (!active) return
      if (error instanceof ApiError && (error.code === 40102 || error.code === 401)) {
        if (useAuth.getState().token === token) useAuth.getState().logout()
        setStatus('ready')
        return
      }
      setStatus('error')
    })

    return () => { active = false }
  }, [status, token])

  if (status === 'error') {
    return (
      <main>
        <p role="alert">暂时无法验证登录状态，请检查后端是否启动。</p>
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
                {practice ? <PracticeGate><RouteContent shell><Page /></RouteContent></PracticeGate> : <AppShell><RouteContent shell><Page /></RouteContent></AppShell>}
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
