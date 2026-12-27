import { request } from './http'

export type Role = '' | 'owner' | 'assistant' | 'member'
export const roleName: Record<Role, string> = { '': '未加入', owner: '组织者', assistant: '助教', member: '成员' }
interface Page<T> { items: T[]; hasMore: boolean }
export interface Member { id: number; username: string; role: Role }
export interface StudyClass {
  id: number
  name: string
  description: string
  role: Role
  memberCount: number
  joinPending?: boolean
  inviteCode?: string
  autoApprove?: boolean
  archivedAt?: string | null
}
export interface LobbyRequest { id: number; userId: number; username: string; createdAt?: string }
interface Invitation { id: number; classId: number; className: string; invitedBy: string }
export interface StudyQuestion {
  type: 'choice' | 'judge' | 'comprehensive'
  stem: string
  points: number
  officialId?: string
  subject?: string
  topic?: string
  options?: { key: string; text: string; figures?: string[] }[]
  figures?: string[]
}
export interface Paper {
  id: number; classId: number; title: string; kind: 'exam' | 'homework'; dueAt: string
  durationMinutes: number; attemptLimit: number; releaseMode: 'immediate' | 'after_due'
  showAnalysis: boolean; totalOnly: boolean; totalPoints: number; questions?: StudyQuestion[]
}
export interface PaperPatch {
  title?: string; dueAt?: string; attemptLimit?: number; releaseMode?: 'immediate' | 'after_due'
  showAnalysis?: boolean; totalOnly?: boolean
}
export interface PaperPick { officialId?: string; customId?: number; points: number }
export type PaperStatus = '' | 'open' | 'closed'
export type PaperStrategy = 'coverage' | 'difficulty' | 'weak'
export type PaperInput = Pick<Paper, 'classId' | 'title' | 'kind' | 'dueAt' | 'durationMinutes' | 'attemptLimit' | 'releaseMode' | 'showAnalysis' | 'totalOnly'> & {
  questions?: PaperPick[]
  random?: { subject: string; topic: string; count: number; points: number; strategies?: PaperStrategy[] }
}
export interface Attempt {
  id: number; attempt: number; expiresAt: string; submittedAt?: string | null
  returnedAt?: string | null; returnReason?: string
}
export interface QuestionFeedback {
  comment?: string; aiScore?: number | null; aiFeedback?: string; aiModel?: string
}
export interface Submission extends Attempt {
  paperId: number; userId: number; status: string; answers: Record<string, string>; score?: number | null; totalPoints: number
  grades?: Record<string, number>
  feedbacks?: Record<string, QuestionFeedback>
  analysis?: Record<string, { answer?: string; analysis?: string; referenceAnswer?: string; scorePoints?: string[] }>
}
export interface RosterRow {
  id: number; userId: number; username: string; attempt: number; status: string
  score?: number | null; submittedAt?: string | null; returnedAt?: string | null; returnReason?: string
}
export interface PaperAnalytics {
  paperId: number; title: string; memberCount: number; submittedCount: number; gradedCount: number
  totalPoints: number; avgScore: number | null; maxScore: number | null; minScore: number | null
  unsubmitted: { userId: number; username: string }[]
  scoreBuckets: { label: string; count: number }[]
  questionStats: {
    number: number; type: string; stem: string; subject: string; topic: string; points: number
    officialId?: string; answeredCount: number; correctCount: number; wrongCount: number
    gradedCount: number; errorRate: number; avgScore: number | null
    answer?: string; analysis?: string; referenceAnswer?: string; scorePoints?: string[]
  }[]
  weakTopics: { subject: string; topic: string; total: number; wrong: number; errorRate: number }[]
}
export interface Announcement {
  id: number; classId: number; authorId: number; authorName: string
  title: string; content: string; pinned: boolean; createdAt: string; updatedAt: string
}
export interface ClassNotices {
  reminders: { id: number; classId: number; className: string; paperId: number; paperTitle: string; message: string; createdAt: string }[]
  announcements: { id: number; classId: number; className: string; title: string; pinned: boolean; createdAt: string }[]
}
export interface CheckinTask {
  status: 'active' | 'upcoming' | 'ended'
  id: number; classId: number; title: string; description: string; subject: string
  targetCount: number; questionId: string; startDate: string; endDate: string
  memberCount: number; todayCheckinCount: number; checkedToday: boolean
  myNote: string; myTotalDays: number; todayProgress: number
}
export interface CheckinMember {
  userId: number; username: string; checkedToday: boolean; note: string; totalDays: number
}
export type ResourceKind = 'note' | 'mindmap' | 'question'
export interface ClassResource {
  id: number; classId: number; sharedBy: number; sharerName: string; kind: ResourceKind
  sourceId: number; title: string; summary: string; createdAt: string
  snapshot?: Record<string, unknown> & { photos?: Array<{ id: string; name: string }> }
}
export interface Discussion {
  id: number; classId: number; paperId: number | null; paperTitle: string; questionNo: number | null
  authorId: number; authorName: string; title: string; content: string
  pinned: boolean; resolved: boolean; commentCount: number; createdAt: string; updatedAt: string
}
export interface DiscussionComment {
  id: number; authorId: number; authorName: string; content: string; isFeatured: boolean; createdAt: string
}
export interface DiscussionDetail extends Omit<Discussion, 'commentCount'> {
  comments: DiscussionComment[]
}

export const studyApi = {
  classes: (name: string, mine: boolean, page: number) =>
    request<Page<StudyClass>>('GET', '/api/classes?' + new URLSearchParams({ name, mine: String(mine), page: String(page) })),
  createClass: (name: string, description: string, autoApprove = false) =>
    request<StudyClass>('POST', '/api/classes', { name, description, autoApprove }),
  classDetail: (id: number) => request<StudyClass & { members: Member[] }>('GET', '/api/classes/' + id),
  updateClass: (id: number, patch: { name?: string; description?: string; autoApprove?: boolean; archived?: boolean }) =>
    request<StudyClass & { members: Member[] }>('PATCH', '/api/classes/' + id, patch),
  deleteClass: (id: number) => request<{ deleted: boolean }>('DELETE', '/api/classes/' + id),
  transferClass: (id: number, targetUserId: number) =>
    request<StudyClass & { members: Member[] }>('POST', '/api/classes/' + id + '/transfer', { targetUserId }),
  joinByCode: (code: string) =>
    request<{ classId: number; className: string; status: 'member' | 'pending'; role?: Role }>('POST', '/api/classes/join-by-code', { code }),
  join: (id: number, token?: string) => request<{ status: 'member' | 'pending' }>('POST', '/api/classes/' + id + '/join', { token }),
  link: (id: number) => request<{ token: string }>('POST', '/api/classes/' + id + '/invite-link'),
  resetInviteCode: (id: number) => request<{ classId: number; inviteCode: string }>('POST', '/api/classes/' + id + '/invite-code/reset'),
  invite: (id: number, field: { userId: number } | { email: string } | { username: string }) =>
    request<unknown>('POST', '/api/classes/' + id + '/invitations', field),
  invitations: (page: number) => request<Page<Invitation>>('GET', '/api/me/class-invitations?page=' + page),
  respond: (id: number, accept: boolean) => request<unknown>('POST', '/api/me/class-invitations/' + id, { accept }),
  requests: (id: number) => request<LobbyRequest[]>('GET', '/api/classes/' + id + '/requests'),
  approve: (id: number, requestId: number, approve: boolean) =>
    request<unknown>('POST', '/api/classes/' + id + '/requests/' + requestId, { approve }),
  changeRole: (id: number, member: number, role: Role) =>
    request<unknown>('PATCH', '/api/classes/' + id + '/members/' + member, { role }),
  removeMember: (id: number, member: number) =>
    request<unknown>('DELETE', '/api/classes/' + id + '/members/' + member),

  papers: (id: number, page: number, kind: Paper['kind'] | '', status: PaperStatus) =>
    request<Page<Paper>>('GET', '/api/classes/' + id + '/papers?' + new URLSearchParams({ page: String(page), kind, status })),
  publish: (input: PaperInput) => request<Paper>('POST', '/api/papers', input),
  paper: (id: number) => request<Paper>('GET', '/api/papers/' + id),
  updatePaper: (id: number, patch: PaperPatch) => request<Paper>('PATCH', '/api/papers/' + id, patch),
  paperAnalytics: (id: number) => request<PaperAnalytics>('GET', '/api/papers/' + id + '/analytics'),
  remindPaper: (id: number, body?: { userIds?: number[]; message?: string }) =>
    request<{ remindedCount: number }>('POST', '/api/papers/' + id + '/remind', body ?? {}),
  attempts: (id: number) => request<Attempt[]>('GET', '/api/papers/' + id + '/my-submissions'),
  start: (id: number) => request<Submission>('POST', '/api/papers/' + id + '/submissions'),
  roster: (id: number, page: number) => request<Page<RosterRow>>('GET', '/api/papers/' + id + '/submissions?page=' + page),
  exportRoster: (id: number) => request<Page<RosterRow>>('GET', '/api/papers/' + id + '/submissions?export=all'),
  submission: (id: number) => request<Submission>('GET', '/api/submissions/' + id),
  answer: (id: number, question: number, answer: string, base: string[]) =>
    request<Submission>('POST', '/api/submissions/' + id + '/answers', { question, answer, base }),
  submit: (id: number) => request<Submission>('POST', '/api/submissions/' + id + '/submit'),
  grade: (id: number, grades: Record<string, number>, comments?: Record<string, string>) =>
    request<Submission>('PATCH', '/api/submissions/' + id + '/grade', { grades, comments }),
  aiGrade: (id: number, question: number) =>
    request<Submission>('POST', '/api/submissions/' + id + '/ai-grade', { question }),
  returnSubmission: (id: number, reason: string) =>
    request<Submission>('POST', '/api/submissions/' + id + '/return', { reason }),
  syncWrongBook: (id: number) =>
    request<{ eligible: number; added: number }>('POST', '/api/submissions/' + id + '/sync-wrongbook'),

  classNotices: () => request<ClassNotices>('GET', '/api/me/class-notices'),
  markReminderRead: (id: number) => request<{ read: boolean }>('POST', '/api/me/class-reminders/' + id + '/read'),

  announcements: (classId: number) => request<Announcement[]>('GET', '/api/classes/' + classId + '/announcements'),
  createAnnouncement: (classId: number, input: { title: string; content: string; pinned?: boolean }) =>
    request<Announcement>('POST', '/api/classes/' + classId + '/announcements', input),
  updateAnnouncement: (classId: number, id: number, patch: { title?: string; content?: string; pinned?: boolean }) =>
    request<Announcement>('PATCH', '/api/classes/' + classId + '/announcements/' + id, patch),
  deleteAnnouncement: (classId: number, id: number) =>
    request<{ deleted: boolean }>('DELETE', '/api/classes/' + classId + '/announcements/' + id),

  checkins: (classId: number, page: number) =>
    request<{ items: CheckinTask[]; pageCount: number }>('GET', `/api/classes/${classId}/checkins?page=${page}`),
  createCheckin: (classId: number, input: { title: string; description?: string; subject?: string; targetCount?: number; startDate?: string; endDate?: string }) =>
    request<{ id: number }>('POST', '/api/classes/' + classId + '/checkins', input),
  deleteCheckin: (classId: number, taskId: number) =>
    request<{ deleted: boolean }>('DELETE', '/api/classes/' + classId + '/checkins/' + taskId),
  completeCheckin: (classId: number, taskId: number, note = '') =>
    request<{ checkedToday: boolean }>('POST', '/api/classes/' + classId + '/checkins/' + taskId + '/complete', { note }),
  checkinMembers: (classId: number, taskId: number) =>
    request<CheckinMember[]>('GET', '/api/classes/' + classId + '/checkins/' + taskId + '/members'),

  resources: (classId: number, kind: ResourceKind | '', page: number, anchor: number) =>
    request<{ items: ClassResource[]; pageCount: number; anchor: number }>('GET',
      `/api/classes/${classId}/resources?` + new URLSearchParams({ kind, page: String(page), anchor: String(anchor) })),
  shareResource: (classId: number, kind: ResourceKind, sourceId: number) =>
    request<{ id: number }>('POST', '/api/classes/' + classId + '/resources', { kind, sourceId }),
  readResource: (classId: number, id: number) =>
    request<ClassResource>('GET', '/api/classes/' + classId + '/resources/' + id),
  copyResource: (classId: number, id: number) =>
    request<{ kind: ResourceKind; id: number }>('POST', '/api/classes/' + classId + '/resources/' + id + '/copy'),
  deleteResource: (classId: number, id: number) =>
    request<{ deleted: boolean }>('DELETE', '/api/classes/' + classId + '/resources/' + id),

  discussions: (classId: number, page = 1, paperId?: number) => {
    const p = new URLSearchParams({ page: String(page) })
    if (paperId) p.set('paperId', String(paperId))
    return request<Page<Discussion>>('GET', '/api/classes/' + classId + '/discussions?' + p)
  },
  createDiscussion: (classId: number, input: { title: string; content: string; paperId?: number | null; questionNo?: number | null }) =>
    request<{ id: number }>('POST', '/api/classes/' + classId + '/discussions', input),
  discussionDetail: (classId: number, id: number) =>
    request<DiscussionDetail>('GET', '/api/classes/' + classId + '/discussions/' + id),
  updateDiscussion: (classId: number, id: number, patch: { pinned?: boolean; resolved?: boolean }) =>
    request<{ id: number; pinned: boolean; resolved: boolean }>('PATCH', '/api/classes/' + classId + '/discussions/' + id, patch),
  deleteDiscussion: (classId: number, id: number) =>
    request<{ deleted: boolean }>('DELETE', '/api/classes/' + classId + '/discussions/' + id),
  createComment: (classId: number, discussionId: number, content: string) =>
    request<{ id: number }>('POST', '/api/classes/' + classId + '/discussions/' + discussionId + '/comments', { content }),
  featureComment: (classId: number, discussionId: number, commentId: number, isFeatured: boolean) =>
    request<{ id: number; isFeatured: boolean }>('PATCH', '/api/classes/' + classId + '/discussions/' + discussionId + '/comments/' + commentId, { isFeatured }),
}
