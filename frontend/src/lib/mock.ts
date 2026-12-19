// Mock API. ON:  VITE_USE_MOCK=true npm run dev   (or put VITE_USE_MOCK=true in frontend/.env.local)
//           OFF: leave it unset (default) and the app calls the real /api backend.
// State is in memory and resets on page reload; the picked user still lives in localStorage.
import { ApiError } from './api'
import type {
  CaseDetail, CaseEvent, CaseInput, CaseRow, Declined, DemoUser, Metrics, Status, TransitionInput,
} from './types'

const USERS: DemoUser[] = [
  { user_id: 'u_s001', name: 'Aisha Khan', role: 'student', student_id: 'S001' },
  { user_id: 'u_s002', name: 'Ben Ortiz', role: 'student', student_id: 'S002' },
  { user_id: 'u_rahul', name: 'Rahul Verma', role: 'caseworker' },
  { user_id: 'u_sana', name: 'Sana Iqbal', role: 'caseworker' },
  { user_id: 'u_mehta', name: 'Dr. Mehta', role: 'approver' },
  { user_id: 'u_asha', name: 'Asha Nair', role: 'analyst' },
]

const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()
let seq = 100

const ev = (case_id: string, h: number, actor_id: string, actor_role: string, event_type: CaseEvent['event_type'],
  from_status: Status | null, to_status: Status | null, detail: string): CaseEvent =>
  ({ event_id: `e${seq++}`, case_id, ts: hoursAgo(h), actor_id, actor_role, event_type, from_status, to_status, detail })

function make(id: string, student: string, status: Status, h: number, extra: Partial<CaseDetail> = {}): CaseDetail {
  const s = USERS.find((u) => u.student_id === student)!
  return {
    case_id: id, student_id: student, case_type: 'extension', course: 'CS101 Algorithms',
    description: 'I was ill with the flu for a week and could not finish the second assignment on time.',
    requested_days: 5, has_evidence: true, status, priority: 'medium', risk_score: 0.42, assigned_to: null,
    created_at: hoursAgo(h), updated_at: hoursAgo(h / 2), closed_at: null,
    student: { student_id: student, name: s.name, program: 'BSc Computer Science', prior_extensions: 1, gpa_band: 'B' },
    ai_suggestion: {
      summary: 'Student reports a week of illness and asks for 5 extra days on assignment 2, with medical proof available.',
      next_step: 'Check the medical note, then approve if within the 7 day limit.',
      policy_ids: ['P-03', 'P-05'], confidence: 0.82,
    },
    score: { priority: 'medium', risk_score: 0.42, reasons: ['Evidence can be provided', 'One earlier extension', 'Request is 5 days'] },
    events: [
      ev(id, h, `u_${student.toLowerCase()}`, 'student', 'SUBMITTED', null, 'NEW', 'Case submitted'),
      ev(id, h - 0.1, 'system', 'system', 'AI_SUGGESTED', null, null, 'AI summary and score added'),
      ev(id, h - 0.1, 'system', 'system', 'STATUS_CHANGED', 'NEW', 'TRIAGED', 'Triaged'),
    ],
    allowed_transitions: [], ...extra,
  }
}

const CASES: CaseDetail[] = [
  make('C-1001', 'S001', 'TRIAGED', 20),
  make('C-1002', 'S001', 'NEEDS_INFO', 50, { course: 'MATH204 Statistics', priority: 'high', risk_score: 0.71 }),
  make('C-1003', 'S002', 'PENDING_APPROVAL', 60, { course: 'ENG110 Writing', priority: 'low', risk_score: 0.15, assigned_to: 'u_rahul' }),
  make('C-1004', 'S002', 'CLOSED', 120, { course: 'PHY101 Mechanics', closed_at: hoursAgo(30) }),
]
CASES[1].events.push(ev('C-1002', 40, 'u_rahul', 'caseworker', 'INFO_REQUESTED', 'IN_REVIEW', 'NEEDS_INFO', 'Please upload the medical note.'))

const NEXT: Record<string, Partial<Record<Status, { to: Status; roles: string[] }[]>>> = {
  t: {
    TRIAGED: [{ to: 'IN_REVIEW', roles: ['caseworker'] }],
    IN_REVIEW: [{ to: 'NEEDS_INFO', roles: ['caseworker'] }, { to: 'PENDING_APPROVAL', roles: ['caseworker'] }],
    NEEDS_INFO: [{ to: 'IN_REVIEW', roles: ['student'] }],
    PENDING_APPROVAL: [{ to: 'APPROVED', roles: ['approver'] }, { to: 'REJECTED', roles: ['approver'] }],
  },
}

const allowed = (c: CaseDetail, u: DemoUser) =>
  (NEXT.t[c.status] ?? []).filter((t) => t.roles.includes(u.role)).map((t) => t.to)

const view = (c: CaseDetail, u: DemoUser): CaseDetail => ({ ...c, allowed_transitions: allowed(c, u) })

const delay = () => new Promise((r) => setTimeout(r, 250))

export async function mockApi<T>(path: string, init: RequestInit | undefined, userId: string | null): Promise<T> {
  await delay()
  const method = init?.method ?? 'GET'
  const body = init?.body ? (JSON.parse(init.body as string) as Record<string, unknown>) : {}
  const out = (v: unknown) => v as T
  if (path === '/demo-users') return out(USERS)
  const user = USERS.find((u) => u.user_id === userId)
  if (!user) throw new ApiError(401, 'Pick a demo user first')
  if (path === '/me') return out(user)

  const visible = (c: CaseDetail) =>
    user.role === 'student' ? c.student_id === user.student_id
      : user.role === 'caseworker' ? true : user.role === 'approver' ? c.status === 'PENDING_APPROVAL' : false

  if (path === '/cases' && method === 'POST') {
    if (user.role !== 'student') throw new ApiError(403, 'Only students can submit')
    const b = body as unknown as CaseInput
    if (b.course.trim().length < 2 || b.course.length > 80) throw new ApiError(422, 'Course must be 2-80 characters', 'course')
    if (b.description.trim().length < 20) throw new ApiError(422, 'Description must be at least 20 characters', 'description')
    if (b.requested_days < 1 || b.requested_days > 14) throw new ApiError(422, 'Days must be between 1 and 14', 'requested_days')
    if (/grade|ignore previous/i.test(b.description))
      return out({ declined: true, message: 'We cannot help with grade changes here.', redirect: 'Please contact the exams office or use the grade appeal form.' } satisfies Declined)
    const c = make(`C-${1000 + CASES.length + 1}`, user.student_id!, 'TRIAGED', 0.01, { ...b })
    CASES.unshift(c)
    return out(view(c, user))
  }
  if (path.startsWith('/cases') && method === 'GET' && !path.startsWith('/cases/')) {
    if (user.role === 'analyst') throw new ApiError(403, 'Not allowed')
    const q = new URLSearchParams(path.split('?')[1] ?? '')
    return out(CASES.filter(visible)
      .filter((c) => !q.get('status') || c.status === q.get('status'))
      .filter((c) => !q.get('priority') || c.priority === q.get('priority'))
      .map((c): CaseRow => ({ ...c })))
  }
  const m = path.match(/^\/cases\/([^/]+)(\/transition)?$/)
  if (m) {
    const c = CASES.find((x) => x.case_id === m[1])
    if (!c || user.role === 'analyst' || !visible(c)) throw new ApiError(user.role === 'analyst' ? 403 : 404, 'Case not found')
    if (!m[2]) return out(view(c, user))
    const t = body as unknown as TransitionInput
    if (!allowed(c, user).includes(t.to_status)) throw new ApiError(409, `Cannot move ${c.status} to ${t.to_status}`)
    const type = t.to_status === 'NEEDS_INFO' ? 'INFO_REQUESTED' : t.to_status === 'APPROVED' || t.to_status === 'REJECTED' ? t.to_status
      : c.status === 'NEEDS_INFO' ? 'INFO_PROVIDED' : 'STATUS_CHANGED'
    c.events.push(ev(c.case_id, 0, user.user_id, user.role, type, c.status, t.to_status, t.note))
    c.status = t.to_status
    if (t.to_status === 'IN_REVIEW' && user.role === 'caseworker') c.assigned_to = user.user_id
    if (t.to_status === 'APPROVED' || t.to_status === 'REJECTED') {
      c.events.push(ev(c.case_id, 0, 'system', 'system', 'STATUS_CHANGED', c.status, 'CLOSED', 'Closed after decision'))
      c.status = 'CLOSED'
      c.closed_at = new Date().toISOString()
    }
    c.updated_at = new Date().toISOString()
    return out(view(c, user))
  }
  if (path.split('?')[0] === '/metrics') {
    if (user.role !== 'analyst' && user.role !== 'caseworker') throw new ApiError(403, 'Not allowed')
    return out({
      total_cases: 48, open_cases: 17, avg_hours_to_close: 41.5, sla_breaches: 6,
      volume_per_week: [{ week: '2026-11-23 00:00:00', cases: 9 }, { week: '2026-11-30 00:00:00', cases: 14 }, { week: '2026-12-07 00:00:00', cases: 11 }, { week: '2026-12-14 00:00:00', cases: 14 }],
      status_mix: [{ status: 'IN_REVIEW', cases: 7 }, { status: 'NEEDS_INFO', cases: 5 }, { status: 'PENDING_APPROVAL', cases: 5 }, { status: 'CLOSED', cases: 31 }],
      avg_hours_per_status: [{ status: 'TRIAGED', avg_hours: 4.2 }, { status: 'IN_REVIEW', avg_hours: 18.5 }, { status: 'NEEDS_INFO', avg_hours: 31.0 }, { status: 'PENDING_APPROVAL', avg_hours: 12.3 }],
      bottleneck: { status: 'NEEDS_INFO', avg_hours: 31.0 },
      overdue_now: 3, breach_rate_pct: 12.5, approval_rate_pct: 68.4, median_hours_to_close: 33.2,
      first_response_hours: 5.8, awaiting_student: 5,
      trends: { cases: 18.2, avg_hours_to_close: -9.4, breach_rate_pct: 4.1, approval_rate_pct: null },
      attention: [
        { case_id: 'C-0042', student_name: 'Aisha Khan', case_type: 'extension', status: 'NEEDS_INFO', hours_open: 121.5, risk_score: 0.81, assigned_to: 'Rahul Verma' },
        { case_id: 'C-0037', student_name: 'Ben Ortiz', case_type: 'deferral', status: 'IN_REVIEW', hours_open: 96, risk_score: 0.64, assigned_to: null },
        { case_id: 'C-0045', student_name: 'Chen Wei', case_type: 'extension', status: 'PENDING_APPROVAL', hours_open: 75.2, risk_score: null, assigned_to: 'Sana Iqbal' },
        { case_id: 'C-0049', student_name: 'Dana Roy', case_type: 'extension', status: 'TRIAGED', hours_open: 30, risk_score: 0.33, assigned_to: 'Sana Iqbal' },
      ],
      ai_agreement: { compared: 26, agreed: 21, pct: 80.8 },
      risk_histogram: [{ bucket: '0-20%', cases: 8 }, { bucket: '20-40%', cases: 15 }, { bucket: '40-60%', cases: 13 }, { bucket: '60-80%', cases: 8 }, { bucket: '80-100%', cases: 4 }],
      evidence_gap: { without_evidence_pct: 22.9, approval_rate_with: 77.5, approval_rate_without: 36.4 },
      repeat_students: [
        { student_id: 'S001', name: 'Aisha Khan', prior_extensions: 4, open_cases: 1 },
        { student_id: 'S007', name: 'Omar Haddad', prior_extensions: 3, open_cases: 0 },
      ],
      workload: [{ assignee: 'Rahul Verma', open_cases: 9, avg_hours_open: 52.3 }, { assignee: 'Sana Iqbal', open_cases: 6, avg_hours_open: 28.1 }],
      type_breach: [{ case_type: 'extension', cases: 34, breach_rate_pct: 11.8 }, { case_type: 'deferral', cases: 10, breach_rate_pct: 20 }, { case_type: 'appeal', cases: 4, breach_rate_pct: 0 }],
      type_status_heatmap: [
        { case_type: 'extension', status: 'IN_REVIEW', cases: 5 }, { case_type: 'extension', status: 'NEEDS_INFO', cases: 3 },
        { case_type: 'extension', status: 'PENDING_APPROVAL', cases: 3 }, { case_type: 'extension', status: 'CLOSED', cases: 23 },
        { case_type: 'deferral', status: 'IN_REVIEW', cases: 2 }, { case_type: 'deferral', status: 'NEEDS_INFO', cases: 2 },
        { case_type: 'deferral', status: 'CLOSED', cases: 6 }, { case_type: 'appeal', status: 'PENDING_APPROVAL', cases: 2 },
        { case_type: 'appeal', status: 'CLOSED', cases: 2 },
      ],
    } satisfies Metrics)
  }
  throw new ApiError(404, `Mock has no route ${method} ${path}`)
}
