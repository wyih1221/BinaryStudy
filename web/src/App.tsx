import type { ComponentType, ReactNode } from 'react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { matchPath, matchRoutes, Navigate, Outlet, Route, Routes, useLocation, useNavigate, type LoaderFunctionArgs } from 'react-router-dom'
import { AppShell } from './components/AppShell/AppShell'
import { PageLoading } from './components/PageLoading/PageLoading'
import { Toaster } from './components/Toaster'
import { PlaceholderPage } from './pages/Placeholder'
import { FocusTimerProvider } from './pages/focus/FocusTimerProvider'
import { useAuth } from './stores/auth'
import { authApi } from './api/auth'
import { ApiError, USE_MOCK } from './api/http'
import { loadPractice, loadPracticeSnapshot, questionsWithHistory, usePracticeStore } from './stores/practice'
import { queryClient } from './lib/queryClient'
import { runWithNativeLoading } from './lib/nativeLoading'
import {
  calendarModes, calendarPath, classAttemptPattern, classPaperPattern, classesLobbyPath, classesMinePath,
  classSectionPatterns, legacyStudyPath, libraryCustomQuestionPattern, libraryMinePath, libraryOfficialPath, libraryQuestionCode, libraryQuestionPattern, mindMapMinePath,
  mindMapOfficialPath, mistakesQuestionPattern, notesDeletedPath, notesDraftsPath, notesMinePath, practiceComprehensivePaperPattern,
  practiceMinePaperPattern, practiceMinePath, practiceOfficialComprehensivePath, practiceOfficialPaperPattern, practiceOfficialPath,
  officialPracticePaperKey, practicePaperEditPattern, practicePaperNewPath, practicePaperPreviewPath, recordsQuestionPattern,
} from './lib/studyRoutes'
import { toast } from './lib/toast'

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
const LibraryQuestionPage = lazyPage(() => import('./pages/library/LibraryQuestionPage').then((module) => ({ default: module.LibraryQuestionPage })))
const LoginPage = lazyPage(() => import('./pages/login/Login').then((module) => ({ default: module.LoginPage })))
const MistakesPage = lazyPage(() => import('./pages/mistakes/MistakesPage').then((module) => ({ default: module.MistakesPage })))
const MindMapPage = lazyPage(() => import('./pages/mind-map/MindMapPage').then((module) => ({ default: module.MindMapPage })))
const MindMapEditorPage = lazyPage(() => import('./pages/mind-map/MindMapEditorPage').then((module) => ({ default: module.MindMapEditorPage })))
const PracticePage = lazyPage(() => import('./pages/practice/PracticePage').then((module) => ({ default: module.PracticePage })))
const PracticeAttemptPage = lazyPage(() => import('./pages/practice/PracticeAttemptPage').then((module) => ({ default: module.PracticeAttemptPage })))
const PracticeQuestionPage = lazyPage(() => import('./pages/practice/PracticeQuestionPage').then((module) => ({ default: module.PracticeQuestionPage })))
const PracticePaperPage = lazyPage(() => import('./pages/practice/PracticePaperPage').then((module) => ({ default: module.PracticePaperPage })))
const PracticePaperEditPage = lazyPage(() => import('./pages/practice/PracticePaperEditPage').then((module) => ({ default: module.PracticePaperEditPage })))
const PracticePaperPreviewPage = lazyPage(() => import('./pages/practice/PracticePaperPreviewPage').then((module) => ({ default: module.PracticePaperPreviewPage })))
const PracticeComprehensivePage = lazyPage(() => import('./pages/practice/PracticeComprehensivePage').then((module) => ({ default: module.PracticeComprehensivePage })))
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
  { path: libraryOfficialPath, Page: LibraryPage, practice: true },
  { path: libraryMinePath, Page: LibraryPage, practice: true },
  { path: libraryQuestionPattern, Page: LibraryQuestionPage, practice: true },
  { path: libraryCustomQuestionPattern, Page: LibraryQuestionPage },
  { path: '/classes', Page: ClassesPage },
  { path: classesMinePath, Page: ClassesPage },
  { path: classesLobbyPath, Page: ClassesPage },
  { path: '/classes/:classId', Page: ClassesPage },
  ...classSectionPatterns.map((path) => ({ path, Page: ClassesPage })),
  { path: classPaperPattern, Page: ClassesPage },
  { path: classAttemptPattern, Page: ClassesPage },
  { path: '/assistant', Page: AssistantPage },
  { path: '/practice', Page: PracticePage, practice: true },
  { path: practiceOfficialPath, Page: PracticePage, practice: true },
  { path: practiceOfficialComprehensivePath, Page: PracticePage, practice: true },
  { path: practiceComprehensivePaperPattern, Page: PracticeComprehensivePage, practice: true },
  { path: practiceMinePath, Page: PracticePage, practice: true },
  { path: practiceOfficialPaperPattern, Page: PracticePaperPage, practice: true },
  { path: practiceMinePaperPattern, Page: PracticePaperPage, practice: true },
  { path: '/practice/questions/:questionId', Page: PracticeQuestionPage, practice: true },
  { path: practicePaperNewPath, Page: PracticePaperEditPage, practice: true },
  { path: practicePaperPreviewPath, Page: PracticePaperPreviewPage, practice: true },
  { path: '/practice/papers/new', Page: PracticePaperEditPage, practice: true },
  { path: '/practice/papers/:legacyPaperKey/edit', Page: PracticePaperEditPage, practice: true },
  { path: '/practice/papers/:paperId', Page: PracticePaperPage, practice: true },
  { path: practicePaperEditPattern, Page: PracticePaperEditPage, practice: true },
  { path: '/practice/attempts/:attemptId', Page: PracticeAttemptPage, practice: true },
  { path: '/mistakes', Page: MistakesPage, practice: true },
  { path: mistakesQuestionPattern, Page: LibraryQuestionPage, practice: true },
  { path: '/records', Page: RecordsPage, practice: true },
  { path: recordsQuestionPattern, Page: LibraryQuestionPage, practice: true },
  { path: '/calendar', Page: CalendarPage },
  ...calendarModes.map((mode) => ({ path: calendarPath(mode), Page: CalendarPage })),
  { path: '/focus', Page: FocusPage },
  { path: '/fortune', Page: FortunePage },
  { path: '/notes/write', Page: DiaryEditor },
  { path: '/notes/write/:at', Page: DiaryEditor },
  { path: notesDraftsPath + '/:draftId?', Page: DiaryPage },
  { path: notesDeletedPath + '/:noteId?', Page: DiaryPage },
  { path: notesMinePath, Page: DiaryPage },
  { path: '/notes/:noteId?', Page: DiaryPage },
  { path: '/mind-map', Page: MindMapPage },
  { path: mindMapOfficialPath, Page: MindMapPage },
  { path: mindMapMinePath, Page: MindMapPage },
  { path: '/mind-map/:id', Page: MindMapEditorPage },
  { path: '/schedule', Page: SchedulePage },
  { path: '/schedule/:tableId', Page: SchedulePage },
  { path: '/settings', Page: SettingsPage },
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

let sessionBooted = false
let cancelBypassHref: string | null = null

function resolveEffectivePath(pathname: string, authenticated: boolean) {
  if (pathname === '/') return authenticated ? '/dashboard' : '/login'
  if (authenticated && (pathname === '/login' || pathname === '/register')) return '/dashboard'
  if (pathname === '/profile') return authenticated ? '/settings' : '/login'
  if (!authenticated && SHELL_ROUTES.some(({ path }) => matchPath(path, pathname))) return '/login'
  return pathname
}

function findPage(pathname: string, authenticated: boolean) {
  const publicPage = [
    { path: '/login', Page: LoginPage },
    { path: '/register', Page: RegisterPage },
    { path: '/forgot', Page: ForgotPasswordPage },
    { path: '/landing', Page: IndexPage },
  ].find(({ path }) => matchPath(path, pathname))
  return publicPage ?? STANDALONE_ROUTES.find(({ path }) => matchPath(path, pathname)) ??
    (authenticated ? matchRoutes(SHELL_ROUTES, pathname === '/' ? '/dashboard' : pathname)?.[0]?.route : undefined)
}

function preloadPage(pathname: string) {
  const page = findPage(pathname, Boolean(useAuth.getState().user))
  void page?.Page.preload().catch(() => { /* Navigation can retry the import. */ })
}

async function preloadRoute(url: URL) {
  const canonical = legacyStudyPath(url.pathname, url.search)
  if (canonical) url = new URL(canonical, url)
  const { user, token } = useAuth.getState()
  const authenticated = Boolean(user)
  const effectivePath = resolveEffectivePath(url.pathname, authenticated)
  const page = findPage(effectivePath, authenticated)
  if (!page) return

  const route = SHELL_ROUTES.find((item) => item === page)
  const tasks: Promise<unknown>[] = [page.Page.preload()]

  if (page.Page === DashboardPage) {
    tasks.push(import('./pages/dashboard/DashboardCharts'))
  }

  if (!USE_MOCK && user && token) {
    const historyResult = page.Page === PracticePaperPage && url.searchParams.has('round')
    const catalogReady = usePracticeStore.getState().loadedToken === token
    const practiceReady = route?.practice && !historyResult && !catalogReady
      ? loadPractice(token) : Promise.resolve()
    tasks.push(practiceReady)
    if (page.Page === MistakesPage && catalogReady) tasks.push(loadPracticeSnapshot())
    if (historyResult && !catalogReady) {
      void queryClient.prefetchQuery({
        queryKey: ['practice-review-snapshot', user.id],
        queryFn: async () => {
          await loadPracticeSnapshot()
          return true
        },
      })
    }
    const params = matchRoutes([page], effectivePath)?.[0]?.params ?? {}
    const search = url.searchParams
    const pushData = (task: Promise<unknown>) => { tasks.push(task) }

    if (page.Page === DashboardPage) {
      tasks.push(import('./pages/dashboard/DashboardPage').then(({ preloadDashboardData }) => preloadDashboardData(user.id)))
      pushData(import('./pages/schedule/schedule').then(({ scheduleQuery }) => queryClient.ensureQueryData(scheduleQuery(user.id))))
      pushData(import('./api/stats').then(({ statsSummaryQuery, leaderboardQuery }) => Promise.all([
        queryClient.ensureQueryData(statsSummaryQuery(user.id)),
        queryClient.ensureQueryData(leaderboardQuery(user.id, 'all', undefined, 'checkin')),
      ])))
    } else if (page.Page === SchedulePage) {
      pushData(import('./pages/schedule/schedule').then(({ scheduleQuery }) => queryClient.ensureQueryData(scheduleQuery(user.id))))
    } else if (page.Page === CalendarPage) {
      pushData(import('./pages/schedule/schedule').then(({ scheduleQuery }) => queryClient.ensureQueryData(scheduleQuery(user.id))))
      pushData(import('./api/diary').then(({ diaryListQuery }) => queryClient.ensureQueryData(diaryListQuery(user.id))))
    } else if (page.Page === DiaryPage) {
      pushData(import('./api/diary').then(({ diaryIndexQuery }) => queryClient.ensureQueryData(diaryIndexQuery(user.id))))
    } else if (page.Page === DiaryEditor) {
      const editMatch = matchPath('/notes/write/:at', effectivePath)
      const editAt = editMatch?.params.at ? Number(editMatch.params.at) : NaN
      pushData(import('./api/diary').then(({ diaryIndexQuery, diaryDetailQuery }) => Promise.all([
        queryClient.ensureQueryData(diaryIndexQuery(user.id)),
        Number.isFinite(editAt) ? queryClient.ensureQueryData(diaryDetailQuery(user.id, editAt)) : Promise.resolve(),
      ])))
    } else if (page.Page === ClassesPage) {
      const attemptMatch = matchPath(classAttemptPattern, effectivePath)
      const paperMatch = attemptMatch ?? matchPath(classPaperPattern, effectivePath)
      const classId = Number(matchPath({ path: '/classes/:classId', end: false }, effectivePath)?.params.classId) || null
      const paperId = Number(paperMatch?.params.paperId) || null
      const invite = url.searchParams.get('invite')
      pushData(import('./api/study').then(({ studyApi }) => {
        if (classId === null) {
          const mine = !matchPath(classesLobbyPath, effectivePath)
          return Promise.all([
            queryClient.ensureQueryData({
              queryKey: ['study', user.id, 'classes', mine, '', 1],
              queryFn: () => studyApi.classes('', mine, 1),
            }),
            queryClient.ensureQueryData({
              queryKey: ['study', user.id, 'invitations'],
              queryFn: () => studyApi.invitations(1),
            }),
          ])
        }
        if (invite) return
        return queryClient.ensureQueryData({
          queryKey: ['study', user.id, 'class', classId],
          queryFn: () => studyApi.classDetail(classId),
        }).then(async (detail) => {
          if (paperId !== null) {
            const attemptId = Number(attemptMatch?.params.attemptId) || null
            const work: Promise<unknown>[] = [queryClient.ensureQueryData({
              queryKey: ['study', user.id, 'paper', paperId], queryFn: () => studyApi.paper(paperId),
            })]
            work.push(detail.role === 'member' ? queryClient.ensureQueryData({
              queryKey: ['study', user.id, 'attempts', paperId], queryFn: () => studyApi.attempts(paperId),
            }) : queryClient.ensureQueryData({
              queryKey: ['study', user.id, 'roster', paperId, 1], queryFn: () => studyApi.roster(paperId, 1),
            }))
            if (attemptId !== null) work.push(queryClient.ensureQueryData({
              queryKey: ['study', user.id, 'submission', attemptId], queryFn: () => studyApi.submission(attemptId),
            }))
            return Promise.all(work)
          }
          const section = effectivePath.replace(/\/$/, '').split('/').pop()
          if (section === 'members') return
          if (section === 'requests' && (detail.role === 'owner' || detail.role === 'assistant')) {
            return queryClient.ensureQueryData({
              queryKey: ['study', user.id, 'requests', classId], queryFn: () => studyApi.requests(classId),
            })
          }
          return queryClient.ensureQueryData({
            queryKey: ['study', user.id, 'papers', classId, 1, '', ''], queryFn: () => studyApi.papers(classId, 1, '', ''),
          })
        })
      }))
    } else if (page.Page === LibraryPage && matchPath(libraryMinePath, effectivePath)) {
      pushData(import('./api/customQuestions').then(({ customQuestionListQuery }) => queryClient.ensureQueryData(customQuestionListQuery(user.id))))
    } else if (page.Page === LibraryQuestionPage) {
      if (params.customQuestionId && /^\d+$/.test(params.customQuestionId)) {
        const id = Number(params.customQuestionId)
        if (Number.isSafeInteger(id) && id > 0) {
          pushData(import('./api/customQuestions').then(({ customQuestionApi }) => queryClient.ensureQueryData({
            queryKey: ['custom-question', user.id, id], queryFn: () => customQuestionApi.detail(id),
          })))
        }
      } else if (params.questionCode && !matchPath(mistakesQuestionPattern, effectivePath)) {
        pushData(practiceReady.then(async () => {
          const code = params.questionCode
          const question = questionsWithHistory(usePracticeStore.getState()).find((item) => (libraryQuestionCode(item) ?? item.id) === code)
          if (!question || question.type === '综合题') return
          const { practiceApi } = await import('./api/practice')
          await queryClient.ensureQueryData({
            queryKey: ['question-history', user.id, question.id], queryFn: () => practiceApi.questionHistory(question.id),
          })
        }))
      }
    } else if (page.Page === PracticePage || page.Page === PracticePaperPage || page.Page === PracticeAttemptPage) {
      if (page.Page !== PracticePage || search.get('mode') !== 'redo-all' || matchPath(practiceMinePath, effectivePath)) {
        pushData(import('./api/practicePapers').then(async ({ practicePapersQuery }) => {
          const { attempts } = await queryClient.ensureQueryData(practicePapersQuery(user.id))
          if (page.Page === PracticePage) return
          const { findPaperAttempt } = await import('./pages/practice/PracticePaperPage')
          const paperKey = params.paperCode ? officialPracticePaperKey(params.paperCode)
            : params.paperNumber ? `mine-${params.paperNumber}` : params.paperId
          const attempt = params.attemptId ? attempts.find(({ id }) => id === params.attemptId)
            : paperKey ? findPaperAttempt(attempts, paperKey, search.get('round')) : undefined
          if (!attempt) return
          const { practiceAttemptQuery } = await import('./pages/practice/PracticeAttemptPage')
          await practiceReady
          await queryClient.ensureQueryData(practiceAttemptQuery(user.id, attempt.id))
        }))
      }
    } else if (page.Page === PracticePaperEditPage) {
      const paperKey = params.paperNumber ? `mine-${params.paperNumber}` : params.legacyPaperKey
      if (paperKey?.startsWith('mine-')) {
        pushData(import('./pages/practice/PracticePaperEditPage').then(({ practicePaperDetailQuery }) =>
          queryClient.fetchQuery(practicePaperDetailQuery(user.id, paperKey)),
        ))
      }
    } else if (page.Page === PracticePaperPreviewPage) {
      pushData(practiceReady.then(async () => {
        const { readPreviewQuestionsQuery } = await import('./pages/practice/PracticePaperPreviewPage')
        const query = readPreviewQuestionsQuery(user.id)
        if (query) await queryClient.ensureQueryData(query)
      }))
    } else if (page.Page === PracticeComprehensivePage) {
      const { paperKey } = params
      if (paperKey && (paperKey === 'all' || /^year-\d{4}$/.test(paperKey))) {
        pushData(practiceReady.then(async () => {
          const { comprehensivePracticeQuery } = await import('./pages/practice/PracticeComprehensivePage')
          await queryClient.fetchQuery({ ...comprehensivePracticeQuery(user.id, paperKey), staleTime: 0 })
        }))
      }
    } else if (page.Page === AssistantPage || page.Page === SettingsPage) {
      pushData(import('./api/aiModels').then(({ listAIModels }) => queryClient.ensureQueryData({
        queryKey: ['ai-models', user.id], queryFn: listAIModels,
      })))
      if (page.Page === AssistantPage) {
        const conversationId = search.get('conversation')
        pushData(import('./pages/assistant/assistantApi').then(({ listConversations, getConversation }) => Promise.all([
          queryClient.ensureQueryData({ queryKey: ['assistant-conversations', user.id], queryFn: listConversations, retry: false }),
          conversationId === null ? undefined : queryClient.ensureQueryData({
            queryKey: ['assistant-conversations', user.id, conversationId], queryFn: () => getConversation(conversationId), retry: false,
          }),
        ])))
      }
    } else if (page.Page === FortunePage) {
      pushData(import('./pages/fortune/FortunePage').then(({ fortunePageQuery }) => queryClient.ensureQueryData(fortunePageQuery(user.id, search).options)))
    } else if (page.Page === FocusPage) {
      pushData(import('./pages/focus/FocusPage').then(({ focusPageQuery }) => queryClient.ensureQueryData(focusPageQuery(user.id, search).options)))
    } else if (page.Page === MindMapPage) {
      pushData(import('./pages/mind-map/MindMapPage').then(({ preloadMindMapPage }) =>
        preloadMindMapPage(user.id, matchPath(mindMapMinePath, effectivePath) ? 'mine' : 'official', search),
      ))
    } else if (page.Page === MindMapEditorPage) {
      const mapMatch = matchPath('/mind-map/:id', effectivePath)
      const mapId = mapMatch?.params.id && /^\d+$/.test(mapMatch.params.id) ? Number(mapMatch.params.id) : null
      if (mapId !== null) {
        pushData(
          import('./api/mindmap').then(({ mindMapDetailQuery }) =>
            queryClient.ensureQueryData(mindMapDetailQuery(user.id, mapId)),
          ),
        )
      }
    }
  }

  await Promise.all(tasks)
}

export function shouldRevalidateRoute({ currentUrl, nextUrl }: { currentUrl: URL; nextUrl: URL }) {
  if (!sessionBooted) return false
  if (cancelBypassHref && nextUrl.href === cancelBypassHref) {
    cancelBypassHref = null
    return false
  }
  if (currentUrl.pathname !== nextUrl.pathname) return true
  if (legacyStudyPath(nextUrl.pathname, nextUrl.search)) return true
  if (nextUrl.pathname === '/assistant') return currentUrl.searchParams.get('conversation') !== nextUrl.searchParams.get('conversation')
  if (nextUrl.pathname === '/focus' || nextUrl.pathname === '/fortune') return currentUrl.search !== nextUrl.search
  if (matchRoutes(SHELL_ROUTES, nextUrl.pathname)?.[0]?.route.Page === PracticePaperPage) {
    return currentUrl.searchParams.get('round') !== nextUrl.searchParams.get('round')
  }
  if (
    matchPath({ path: '/classes/:classId', end: false }, nextUrl.pathname) &&
    currentUrl.searchParams.get('invite') !== nextUrl.searchParams.get('invite')
  ) {
    return true
  }
  return false
}

export function createAppRouteLoader(cancelTo: (to: string, state: unknown) => void) {
  return async ({ request }: LoaderFunctionArgs) => {
    if (!sessionBooted) return null
    const fromHref = window.location.href
    const fromPath = window.location.pathname + window.location.search + window.location.hash
    const fromState = (window.history.state as { usr?: unknown } | null)?.usr
    try {
      await runWithNativeLoading(() => preloadRoute(new URL(request.url)), {
        onStop: () => {
          cancelBypassHref = fromHref
          cancelTo(fromPath, fromState)
        },
      })
    } catch {
      if (!request.signal.aborted) {
        toast('页面加载失败，请检查网络后重试', 'error')
        cancelBypassHref = fromHref
        cancelTo(fromPath, fromState)
      }
    }
    return null
  }
}

function RequireAuth({ children }: { children: ReactNode }) {
  const user = useAuth((s) => s.user)
  return user ? <>{children}</> : <Navigate to="/login" replace />
}

function StudyRouteContent({ children }: { children: ReactNode }) {
  const { pathname, search, hash, state } = useLocation()
  const canonical = legacyStudyPath(pathname, search)
  return canonical ? <Navigate to={canonical + hash} state={state} replace /> : <>{children}</>
}

function PracticeGate({ children, allowHistoryResult = false }: { children: ReactNode; allowHistoryResult?: boolean }) {
  const token = useAuth((s) => s.token)
  const loadedToken = usePracticeStore((s) => s.loadedToken)
  const { search } = useLocation()
  const historyResult = allowHistoryResult && new URLSearchParams(search).has('round')
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState(false)

  useEffect(() => {
    if (historyResult || USE_MOCK || !token || loadedToken === token) return
    let active = true
    void loadPractice(token).catch(() => {
      if (active) setError(true)
    })
    return () => { active = false }
  }, [attempt, historyResult, loadedToken, token])

  if (historyResult || USE_MOCK || loadedToken === token) return <>{children}</>
  if (!error) return <main className="v3-theme min-h-screen md:ml-[260px] v41-main" aria-busy="true" />
  return <PracticeLoadError onRetry={() => {
    setError(false)
    setAttempt((value) => value + 1)
  }} />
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
      const currentToken = useAuth.getState().token
      const entryUrl = new URL(window.location.href)
      entryUrl.pathname = initialPath
      try {
        await preloadRoute(entryUrl)
        if (active) {
          sessionBooted = true
          setStatus('ready')
        }
      } catch {
        if (!active) return
        if (currentToken && !useAuth.getState().token) {
          await LoginPage.preload()
          if (active) {
            sessionBooted = true
            setStatus('ready')
          }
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
  const userId = useAuth((state) => state.user?.id)
  return (
    <SessionGate>
      <FocusTimerProvider key={userId} userId={userId}>
        <AppRoutes />
      </FocusTimerProvider>
    </SessionGate>
  )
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

        <Route element={<RequireAuth><AppShell><Outlet /></AppShell></RequireAuth>}>
          <Route path="/profile" element={<Navigate to="/settings#profile" replace />} />
          <Route
            path="/library"
            element={
              <StudyRouteContent>
                <PracticeGate>
                  <RouteContent><LibraryPage /></RouteContent>
                </PracticeGate>
              </StudyRouteContent>
            }
          >
            <Route index element={null} />
            <Route path="official" element={null} />
            <Route path="mine" element={null} />
          </Route>
          {SHELL_ROUTES.filter(({ Page }) => Page !== LibraryPage).map(({ path, Page, practice }) => {
            const content = <RouteContent><Page /></RouteContent>
            return <Route key={path} path={path} element={
              <StudyRouteContent>{practice ? <PracticeGate allowHistoryResult={Page === PracticePaperPage}>{content}</PracticeGate> : content}</StudyRouteContent>
            } />
          })}
        </Route>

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
