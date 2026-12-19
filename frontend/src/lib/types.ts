// Types from docs/app-003-contract-2026-12-19.md. Shapes the contract leaves open are marked ASSUMED.
export type Role = 'student' | 'caseworker' | 'approver' | 'analyst'

export type Status =
  | 'NEW' | 'TRIAGED' | 'IN_REVIEW' | 'NEEDS_INFO' | 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'CLOSED'

export const STATUSES: Status[] = [
  'NEW', 'TRIAGED', 'IN_REVIEW', 'NEEDS_INFO', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CLOSED',
]

export type Priority = 'low' | 'medium' | 'high'

export type EventType =
  | 'SUBMITTED' | 'AI_SUGGESTED' | 'STATUS_CHANGED' | 'NOTE_ADDED' | 'INFO_REQUESTED'
  | 'INFO_PROVIDED' | 'APPROVED' | 'REJECTED' | 'REQUEST_DECLINED'

export interface DemoUser {
  user_id: string
  name: string
  role: Role
  student_id?: string | null
}

export interface CaseInput {
  case_type: string
  course: string
  description: string
  requested_days: number
  has_evidence: boolean
}

// ASSUMED: list rows carry the cases-table columns.
export interface CaseRow extends CaseInput {
  case_id: string
  student_id: string
  status: Status
  priority: Priority | null
  risk_score: number | null
  assigned_to: string | null
  created_at: string
  updated_at: string
  closed_at: string | null
  student_name?: string | null
  // Approver-only extras (see the contract): pending rows carry the AI note, decided rows the decision.
  student_program?: string | null
  ai_summary?: string | null
  policy_ids?: string[]
  mismatch?: string | null
  reasons?: string[]
  reviewer_note?: string | null
  decision?: 'APPROVED' | 'REJECTED'
  decision_note?: string | null
  decided_at?: string
}

export interface Student {
  student_id: string
  name: string
  program: string
  prior_extensions: number
  gpa_band: string
}

export interface AiSuggestion {
  summary: string
  next_step: string
  policy_ids: string[]
  confidence: number
  mismatch?: string | null
}

export interface Score {
  priority: Priority
  risk_score: number
  reasons: string[]
}

export interface CaseEvent {
  event_id: string
  case_id: string
  ts: string
  actor_id: string
  actor_role: string
  event_type: EventType
  from_status: Status | null
  to_status: Status | null
  detail: string | null
}

// ASSUMED: allowed_transitions is a list of target statuses.
export interface CaseDetail extends CaseRow {
  student: Student | null
  ai_suggestion: AiSuggestion | null
  score: Score | null
  events: CaseEvent[]
  allowed_transitions: Status[]
}

export interface Declined {
  declined: true
  message: string
  redirect: string
}

export interface TransitionInput {
  to_status: Status
  note: string
}

// Matches GET /api/metrics in backend/app/routes.py (numbers may arrive as strings; the dashboard coerces them).
export interface Metrics {
  total_cases: number
  open_cases: number
  avg_hours_to_close: number | null
  sla_breaches: number
  volume_per_week: { week: string; cases: number }[]
  status_mix: { status: Status; cases: number }[]
  avg_hours_per_status: { status: Status; avg_hours: number }[]
  bottleneck?: { status: Status; avg_hours: number } | null
  overdue_now: number
  breach_rate_pct: number
  approval_rate_pct: number | null
  median_hours_to_close: number | null
  first_response_hours: number | null
  awaiting_student: number
  trends: { cases: number | null; avg_hours_to_close: number | null; breach_rate_pct: number | null; approval_rate_pct: number | null }
  attention: { case_id: string; student_name: string; case_type: string; status: Status; hours_open: number; risk_score: number | null; assigned_to: string | null }[]
  ai_agreement: { compared: number; agreed: number; pct: number | null }
  risk_histogram: { bucket: string; cases: number }[]
  evidence_gap: { without_evidence_pct: number | null; approval_rate_with: number | null; approval_rate_without: number | null }
  repeat_students: { student_id: string; name: string; prior_extensions: number; open_cases: number }[]
  workload: { assignee: string; open_cases: number; avg_hours_open: number }[]
  type_breach: { case_type: string; cases: number; breach_rate_pct: number }[]
  type_status_heatmap: { case_type: string; status: string; cases: number }[]
}
