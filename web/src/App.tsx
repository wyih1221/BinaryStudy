import type { ComponentType, ReactNode } from 'react'
import { useEffect, useState } from 'react'
import { SchedulePage } from './pages/schedule/SchedulePage'
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { AppShell } from './components/AppShell/AppShell'
import { PageLoading } from './components/PageLoading/PageLoading'
import { Skeleton, SkeletonRows } from './components/Skeleton/Skeleton'
import { Toaster } from './components/Toaster'
import { CalendarPage } from './pages/calendar/CalendarPage'
import { ClassesPage } from './pages/classes/ClassesPage'
import { DashboardPage } from './pages/dashboard/DashboardPage'
import { DiaryEditor } from './pages/diary/DiaryEditor'
import { DiaryPage } from './pages/diary/DiaryPage'
import { AssistantPage } from './pages/assistant/AssistantPage'
import { FocusPage } from './pages/focus/FocusPage'
import { FortunePage } from './pages/fortune/FortunePage'
import { ForgotPasswordPage } from './pages/forgot/ForgotPassword'
import { LibraryPage } from './pages/library/LibraryPage'
import { LoginPage } from './pages/login/Login'
import { MistakesPage } from './pages/mistakes/MistakesPage'
import { MindMapPage } from './pages/mind-map/MindMapPage'
import { PlaceholderPage } from './pages/Placeholder'
import {
  AdminPage,
  AiUsagePage,
  ContentPage,
  DemoPage,
  EventsPage,
  IndexPage,
  PrivacyPage,
  ReportsPage,
  TermsPage,
  UsersPage,
} from './pages/ported'
import { PracticePage } from './pages/practice/PracticePage'
import { ProfilePage } from './pages/profile/ProfilePage'
import { RecordsPage } from './pages/records/RecordsPage'
import { RegisterPage } from './pages/register/Register'
import { SettingsPage } from './pages/settings/SettingsPage'
import { useAuth } from './stores/auth'
import { authApi } from './api/auth'
import { ApiError, USE_MOCK } from './api/http'
import { loadPractice, usePracticeStore } from './stores/practice'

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
  const { pathname } = useLocation()
  const routePath = pathname.toLowerCase().replace(/\/+$/, '')
  const needsPractice = !routePath || SHELL_ROUTES.some((route) => route.path === routePath && route.practice)
  const currentToken = useAuth((s) => s.token)
  const [token] = useState(() => USE_MOCK ? null : useAuth.getState().token)
  const [cycleComplete, setCycleComplete] = useState(!token)
  const [status, setStatus] = useState<'pending' | 'practice' | 'ready' | 'error' | 'practice-error'>(
    token ? 'pending' : 'ready',
  )

  useEffect(() => {
    if (!token || status !== 'pending') return

    let active = true
    authApi.me().then((user) => {
      if (!active) return
      const sameSession = useAuth.getState().token === token
      if (sameSession) useAuth.getState().setUser(user)
      setStatus(sameSession && needsPractice ? 'practice' : 'ready')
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
  }, [needsPractice, status, token])

  useEffect(() => {
    if (!token || status !== 'practice') return
    let active = true
    void loadPractice(token).then(() => {
      if (active) setStatus('ready')
    }, () => {
      if (active) setStatus(useAuth.getState().token === token ? 'practice-error' : 'ready')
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
  if (status === 'practice-error') {
    return needsPractice && currentToken === token ? (
      <AppShell>
        <PracticeLoadError onRetry={() => {
          setCycleComplete(false)
          setStatus('practice')
        }} />
      </AppShell>
    ) : <>{children}</>
  }
  if (status === 'pending' || status === 'practice' || !cycleComplete) {
    const label = status === 'practice' ? '正在加载学习数据' : '正在加载页面'
    return <PageLoading label={label} ready={status === 'ready'} onCycleComplete={setCycleComplete} />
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
              <LoginPage />
            </PublicOnly>
          }
        />
        <Route
          path="/register"
          element={
            <PublicOnly>
              <RegisterPage />
            </PublicOnly>
          }
        />

        <Route path="/forgot" element={<ForgotPasswordPage />} />
        <Route path="/landing" element={<IndexPage />} />

        {SHELL_ROUTES.map(({ path, Page, practice }) => (
          <Route
            key={path}
            path={path}
            element={
              <RequireAuth>
                {practice ? <PracticeGate><Page /></PracticeGate> : <AppShell><Page /></AppShell>}
              </RequireAuth>
            }
          />
        ))}

        {STANDALONE_ROUTES.map(({ path, Page }) => (
          <Route key={path} path={path} element={<Page />} />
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
