import { request } from './http'

export type Role = '' | 'owner' | 'assistant' | 'member'
export const roleName: Record<Role, string> = { '': '未加入', owner: '组织者', assistant: '助教', member: '成员' }
interface Page<T> { items: T[]; hasMore: boolean }
export interface Member { id: number; username: string; role: Role }
export interface StudyClass { id: number; name: string; description: string; role: Role; memberCount: number; joinPending?: boolean }
export interface LobbyRequest { id: number; userId: number; username: string }
interface Invitation { id: number; classId: number; className: string; invitedBy: string }
export interface StudyQuestion {
  type: 'choice' | 'judge' | 'comprehensive'
  stem: string
  points: number
  options?: { key: string; text: string; figures?: string[] }[]
  figures?: string[]
}
export interface Paper {
  id: number; classId: number; title: string; kind: 'exam' | 'homework'; dueAt: string
  durationMinutes: number; attemptLimit: number; releaseMode: 'immediate' | 'after_due'
  showAnalysis: boolean; totalOnly: boolean; totalPoints: number; questions?: StudyQuestion[]
}
export interface PaperPick { officialId?: string; customId?: number; points: number }
export type PaperStatus = '' | 'open' | 'closed'
export type PaperStrategy = 'coverage' | 'difficulty' | 'weak'
export type PaperInput = Pick<Paper, 'classId' | 'title' | 'kind' | 'dueAt' | 'durationMinutes' | 'attemptLimit' | 'releaseMode' | 'showAnalysis' | 'totalOnly'> & {
  questions?: PaperPick[]
  random?: { subject: string; topic: string; count: number; points: number; strategies?: PaperStrategy[] }
}
export interface Attempt { id: number; attempt: number; expiresAt: string; submittedAt?: string | null }
export interface Submission extends Attempt {
  paperId: number; userId: number; status: string; answers: Record<string, string>; score?: number | null; totalPoints: number
  grades?: Record<string, number>
  analysis?: Record<string, { answer?: string; analysis?: string; referenceAnswer?: string; scorePoints?: string[] }>
}
interface RosterRow { id: number; username: string; attempt: number; status: string; score?: number | null }

export const studyApi = {
  classes: (name: string, mine: boolean, page: number) =>
    request<Page<StudyClass>>('GET', '/api/classes?' + new URLSearchParams({ name, mine: String(mine), page: String(page) })),
  createClass: (name: string, description: string) => request<StudyClass>('POST', '/api/classes', { name, description }),
  classDetail: (id: number) => request<StudyClass & { members: Member[] }>('GET', '/api/classes/' + id),
  join: (id: number, token?: string) => request<{ status: 'member' | 'pending' }>('POST', '/api/classes/' + id + '/join', { token }),
  link: (id: number) => request<{ token: string }>('POST', '/api/classes/' + id + '/invite-link'),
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
  attempts: (id: number) => request<Attempt[]>('GET', '/api/papers/' + id + '/my-submissions'),
  start: (id: number) => request<Submission>('POST', '/api/papers/' + id + '/submissions'),
  roster: (id: number, page: number) => request<Page<RosterRow>>('GET', '/api/papers/' + id + '/submissions?page=' + page),
  submission: (id: number) => request<Submission>('GET', '/api/submissions/' + id),
  answer: (id: number, question: number, answer: string) =>
    request<Submission>('POST', '/api/submissions/' + id + '/answers', { question, answer }),
  submit: (id: number) => request<Submission>('POST', '/api/submissions/' + id + '/submit'),
  grade: (id: number, grades: Record<string, number>) =>
    request<Submission>('PATCH', '/api/submissions/' + id + '/grade', { grades }),
}
