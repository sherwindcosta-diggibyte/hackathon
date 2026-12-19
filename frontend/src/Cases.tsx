import { useState, type FormEvent } from 'react'
import { ApiError, post } from './lib/api'
import { STATUSES, type CaseDetail, type CaseInput, type CaseRow, type DemoUser, type Declined, type Status } from './lib/types'
import { Badge, btnDanger, btnPrimary, btnSecondary, card, Empty, ErrorBox, Fetched, fmt, Icon, input, label, PageHeader, select, useFetch } from './ui'
import { formIssues, type FormIssue } from './lib/consistency'

export const go = (hash: string) => { window.location.hash = hash }

// Button text for a transition; the server decides which ones are allowed.
function actionLabel(from: Status, to: Status, role: string): string {
  if (from === 'NEEDS_INFO' && role === 'student') return 'Send reply'
  if (to === 'IN_REVIEW') return 'Start review'
  if (to === 'NEEDS_INFO') return 'Ask student for info'
  if (to === 'PENDING_APPROVAL') return 'Send to approver'
  if (to === 'APPROVED') return 'Approve'
  if (to === 'REJECTED') return 'Reject'
  return label(to)
}
const needsNote = (to: Status) => to === 'REJECTED' || to === 'NEEDS_INFO'

function CaseTable({ rows, showStudent }: { rows: CaseRow[]; showStudent: boolean }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-surface shadow-card">
      <table className="w-full border-collapse text-left text-sm">
        <caption className="sr-only">Cases</caption>
        <thead>
          <tr className="border-b border-border bg-surface-canvas text-xs font-medium uppercase tracking-wider text-on-surface-muted">
            <th scope="col" className="px-4 py-3 whitespace-nowrap">Case ID</th>
            {showStudent && <th scope="col" className="px-4 py-3 whitespace-nowrap">Student</th>}
            <th scope="col" className="px-4 py-3">Course</th>
            <th scope="col" className="px-4 py-3 whitespace-nowrap">Days</th>
            <th scope="col" className="px-4 py-3 whitespace-nowrap">Status</th>
            <th scope="col" className="px-4 py-3 whitespace-nowrap">Priority</th>
            <th scope="col" className="px-4 py-3 whitespace-nowrap">Updated</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((c) => (
            <tr key={c.case_id} onClick={() => go(`/case/${c.case_id}`)} className="cursor-pointer transition-colors duration-150 ease-out hover:bg-primary-tint/50">
              <td className="px-4 py-3.5 whitespace-nowrap">
                <a href={`#/case/${c.case_id}`} className="font-mono text-[13px] font-medium tabular-nums text-primary hover:underline rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                  {c.case_id}
                </a>
              </td>
              {showStudent && (
                <td className="px-4 py-3.5 whitespace-nowrap text-sm text-on-surface">
                  {c.student_name ?? c.student_id}
                </td>
              )}
              <td className="px-4 py-3.5 font-medium text-on-surface">{c.course}</td>
              <td className="px-4 py-3.5 whitespace-nowrap font-mono text-[13px] font-medium tabular-nums text-on-surface">
                {c.requested_days}
              </td>
              <td className="px-4 py-3.5 whitespace-nowrap"><Badge value={c.status} /></td>
              <td className="px-4 py-3.5 whitespace-nowrap"><Badge value={c.priority} /></td>
              <td className="px-4 py-3.5 whitespace-nowrap font-mono text-xs tabular-nums text-on-surface-muted">
                {fmt(c.updated_at)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function StudentCases({ user }: { user: DemoUser }) {
  const [state, reload] = useFetch<CaseRow[]>('/cases', user.user_id)
  return (
    <section aria-labelledby="h" className="flex flex-col gap-6">
      <PageHeader
        title="My cases"
        subtitle="Track your assignment extension requests and reply when staff need more information."
        actions={<a href="#/new" className={btnPrimary}><Icon name="add" /><span>New request</span></a>}
      />
      <Fetched state={state} reload={reload}>
        {(rows) => rows.length ? <CaseTable rows={rows} showStudent={false} /> : <Empty>You have no cases yet. Start with a new request.</Empty>}
      </Fetched>
    </section>
  )
}

export function StaffCases({ user }: { user: DemoUser }) {
  const [status, setStatus] = useState('')
  const [priority, setPriority] = useState('')
  const qs = new URLSearchParams()
  if (status) qs.set('status', status)
  if (priority) qs.set('priority', priority)
  const [state, reload] = useFetch<CaseRow[]>(`/cases${qs.size ? `?${qs}` : ''}`, user.user_id)
  return (
    <section aria-labelledby="h" className="flex flex-col gap-6">
      <PageHeader
        title="All cases"
        subtitle="Triage incoming student requests, request supporting documentation, and escalate for approval."
      />
      <div className="flex flex-wrap items-end gap-4 rounded-xl border border-border bg-surface p-4 shadow-card">
        <div className="flex flex-col gap-1.5 min-w-[200px]">
          <label htmlFor="f-status" className="text-xs font-medium text-on-surface-muted">Status</label>
          <select id="f-status" className={select} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All</option>
            {STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
          </select>
        </div>
        <div className="flex flex-col gap-1.5 min-w-[160px]">
          <label htmlFor="f-prio" className="text-xs font-medium text-on-surface-muted">Priority</label>
          <select id="f-prio" className={select} value={priority} onChange={(e) => setPriority(e.target.value)}>
            <option value="">All</option>
            {['low', 'medium', 'high'].map((s) => <option key={s} value={s}>{label(s)}</option>)}
          </select>
        </div>
      </div>
      <Fetched state={state} reload={reload}>
        {(rows) => rows.length ? <CaseTable rows={rows} showStudent /> : <Empty>No cases match these filters.</Empty>}
      </Fetched>
    </section>
  )
}

function QueueRow({ c, onDone }: { c: CaseRow; onDone: () => void }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  async function decide(to: Status) {
    if (to === 'REJECTED' && !note.trim()) { setErr('A note is required to reject.'); return }
    setBusy(true); setErr('')
    try { await post(`/cases/${c.case_id}/transition`, { to_status: to, note }); onDone() }
    catch (e) { setErr((e as Error).message); setBusy(false) }
  }
  return (
    <li className={`${card} flex flex-col gap-4 border-l-4 ${c.priority === 'high' ? 'border-l-danger' : c.priority === 'medium' ? 'border-l-status-needs-info-text' : 'border-l-status-approved-text'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <a href={`#/case/${c.case_id}`} className="font-mono text-[13px] font-medium tabular-nums text-primary hover:underline rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
            {c.case_id}
          </a>
          <a href={`#/case/${c.case_id}`} className="font-headline text-[15px] font-semibold text-on-surface hover:text-primary transition-colors duration-150 ease-out">
            {c.course}
          </a>
        </div>
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs tabular-nums text-on-surface-muted">{c.requested_days} days</span>
          <Badge value={c.priority} />
        </div>
      </div>
      <div className="flex flex-col gap-2 border-t border-border pt-4 text-sm">
        <p className="text-xs text-on-surface-muted">
          {c.student_name}{c.student_program ? ` · ${c.student_program}` : ''} · Submitted {fmt(c.created_at)} · Proof: {c.has_evidence ? 'Yes' : 'No'}
        </p>
        <p className="line-clamp-3 text-on-surface">&ldquo;{c.description}&rdquo;</p>
        {c.ai_summary && (
          <p className="text-on-surface">
            <span className="font-medium">AI summary:</span> {c.ai_summary}
            {!!c.policy_ids?.length && <span className="ml-2 font-mono text-xs text-on-surface-muted">{c.policy_ids.join(' ')}</span>}
          </p>
        )}
        {!!c.reasons?.length && <p className="text-xs text-on-surface-muted">Why this priority: {c.reasons.join(' · ')}</p>}
        {c.mismatch && (
          <div role="note" className="flex items-start gap-2 rounded-lg border border-status-needs-info-border bg-status-needs-info-bg p-3 text-status-needs-info-text">
            <Icon name="warning" className="text-[18px] mt-0.5" />
            <p><strong className="font-semibold">Check the form:</strong> {c.mismatch}</p>
          </div>
        )}
        {c.reviewer_note && <p className="text-on-surface"><span className="font-medium">Caseworker note:</span> {c.reviewer_note}</p>}
      </div>
      <div className="border-t border-border pt-4 flex flex-col sm:flex-row sm:items-end gap-3">
        <div className="min-w-48 flex-1">
          <label htmlFor={`n-${c.case_id}`} className="mb-1.5 block text-xs font-medium text-on-surface-muted">
            Decision note (required to reject)
          </label>
          <input
            id={`n-${c.case_id}`}
            className={input}
            placeholder="Decision note (required to reject)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button className={btnPrimary} disabled={busy} onClick={() => decide('APPROVED')}>Approve</button>
          <button className={btnDanger} disabled={busy} onClick={() => decide('REJECTED')}>Reject</button>
        </div>
      </div>
      {err && <ErrorBox message={err} />}
    </li>
  )
}

function DecidedRow({ c }: { c: CaseRow }) {
  return (
    <li className={`${card} flex flex-col gap-3`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <a href={`#/case/${c.case_id}`} className="font-mono text-[13px] font-medium tabular-nums text-primary hover:underline rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
            {c.case_id}
          </a>
          <a href={`#/case/${c.case_id}`} className="font-headline text-[15px] font-semibold text-on-surface hover:text-primary transition-colors duration-150 ease-out">
            {c.course}
          </a>
        </div>
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs tabular-nums text-on-surface-muted">{c.requested_days} days</span>
          <Badge value={c.decision ?? null} />
        </div>
      </div>
      <p className="text-xs text-on-surface-muted">
        {c.student_name}{c.student_program ? ` · ${c.student_program}` : ''} · Decided {c.decided_at ? fmt(c.decided_at) : ''}
      </p>
      {c.decision_note && <p className="text-sm text-on-surface"><span className="font-medium">Your note:</span> {c.decision_note}</p>}
    </li>
  )
}

type Tab = 'pending' | 'APPROVED' | 'REJECTED'

export function ApproverQueue({ user }: { user: DemoUser }) {
  const [tab, setTab] = useState<Tab>('pending')
  const [pend, reloadPend] = useFetch<CaseRow[]>('/cases', user.user_id)
  const [dec, reloadDec] = useFetch<CaseRow[]>('/cases?view=decided', user.user_id)
  const reload = () => { reloadPend(); reloadDec() }
  const pending = pend.status === 'ok' ? pend.data.filter((c) => c.status === 'PENDING_APPROVAL') : null
  const decided = dec.status === 'ok' ? dec.data : null
  const count = (t: Tab) => (t === 'pending' ? pending?.length : decided?.filter((c) => c.decision === t).length)
  const tabs: [Tab, string][] = [['pending', 'Pending'], ['APPROVED', 'Approved'], ['REJECTED', 'Rejected']]
  return (
    <section aria-labelledby="h" className="flex flex-col gap-6">
      <PageHeader
        title="Approval queue"
        subtitle="Review escalated requests awaiting final decision, and look back at what you decided."
      />
      <div role="tablist" aria-label="Queue view" className="inline-flex w-fit flex-wrap gap-1 rounded-xl border border-border bg-surface-subtle p-1">
        {tabs.map(([t, name]) => (
          <button key={t} role="tab" aria-selected={tab === t} className={`inline-flex min-h-9 cursor-pointer items-center rounded-lg px-4 text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${tab === t ? 'bg-surface text-primary shadow-card' : 'text-on-surface-muted hover:text-on-surface'}`} onClick={() => setTab(t)}>
            {name}{count(t) !== undefined ? ` (${count(t)})` : ''}
          </button>
        ))}
      </div>
      {tab === 'pending' ? (
        <Fetched state={pend} reload={reload}>
          {() => pending && pending.length
            ? <ul className="flex flex-col gap-4">{pending.map((c) => <QueueRow key={c.case_id} c={c} onDone={reload} />)}</ul>
            : <Empty>Nothing is waiting for approval.</Empty>}
        </Fetched>
      ) : (
        <Fetched state={dec} reload={reload}>
          {() => {
            const rows = (decided ?? []).filter((c) => c.decision === tab)
            return rows.length
              ? <ul className="flex flex-col gap-4">{rows.map((c) => <DecidedRow key={c.case_id} c={c} />)}</ul>
              : <Empty>{tab === 'APPROVED' ? 'You have not approved any cases yet.' : 'You have not rejected any cases yet.'}</Empty>
          }}
        </Fetched>
      )}
    </section>
  )
}

const EMPTY: CaseInput = { case_type: 'extension', course: '', description: '', requested_days: 0, has_evidence: false }

export function NewCase() {
  const [f, setF] = useState<CaseInput>(EMPTY)
  const [days, setDays] = useState('') // starts empty so a default is never submitted by accident
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<{ message: string; field?: string } | null>(null)
  const [declined, setDeclined] = useState<Declined | null>(null)
  const [issues, setIssues] = useState<FormIssue[]>([])

  async function submit(e: FormEvent, force = false) {
    e.preventDefault()
    setErr(null); setDeclined(null)
    const n = days.trim() === '' ? NaN : Number(days)
    if (!force && Number.isInteger(n) && n >= 1 && n <= 14) {
      const found = formIssues(f.description, n, f.has_evidence)
      setIssues(found)
      if (found.length) return
    }
    setIssues([])
    setBusy(true)
    try {
      const r = await post<CaseDetail | Declined>('/cases', { ...f, requested_days: Number.isNaN(n) ? null : n })
      if ('declined' in r && r.declined) setDeclined(r)
      else go(`/case/${(r as CaseDetail).case_id}`)
    } catch (x) {
      setErr({ message: (x as Error).message, field: x instanceof ApiError ? x.field : undefined })
    } finally { setBusy(false) }
  }
  const fe = (name: string) => (err?.field === name ? err.message : null)
  const bad = (name: string) => ({ 'aria-invalid': fe(name) ? true : undefined, 'aria-describedby': fe(name) ? `${name}-err` : undefined })
  const fieldErr = (name: string) => fe(name) ? <p id={`${name}-err`} role="alert" className="mt-1 text-sm text-on-danger-tint">{fe(name)}</p> : null

  return (
    <section aria-labelledby="h" className="mx-auto max-w-2xl flex flex-col gap-4">
      <div>
        <a href="#/" className="inline-flex items-center gap-1.5 text-sm font-medium text-on-surface-muted hover:text-primary rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors duration-150 ease-out">
          <Icon name="arrow_back" />
          <span>Back to my cases</span>
        </a>
      </div>

      <div className="rounded-xl border border-border bg-surface p-6 sm:p-8 shadow-card flex flex-col gap-6">
        <header className="flex flex-col gap-1">
          <h1 id="h" className="font-headline text-2xl font-semibold tracking-tight text-on-surface">New request</h1>
          <p className="text-sm text-on-surface-muted">Submit an assignment extension request for review by student services.</p>
        </header>

        {declined && (
          <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-status-needs-info-border bg-status-needs-info-bg p-4 text-sm text-status-needs-info-text">
            <Icon name="warning" className="text-[20px] mt-0.5" />
            <div className="flex flex-col gap-1.5">
              <p className="font-medium">We could not create a case for this request</p>
              <p>{declined.message}</p>
              <p><strong className="font-semibold">What to do instead:</strong> {declined.redirect}</p>
              <p className="text-xs">No case was created. You can edit your request below and try again.</p>
            </div>
          </div>
        )}

        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          {err && !err.field && <ErrorBox message={err.message} />}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="case_type" className="text-sm font-medium text-on-surface">Request type</label>
            <select id="case_type" className={input} value={f.case_type} onChange={(e) => setF({ ...f, case_type: e.target.value })} {...bad('case_type')}>
              <option value="extension">Assignment extension</option>
            </select>
            {fieldErr('case_type')}
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="course" className="text-sm font-medium text-on-surface">Course</label>
            <input id="course" className={input} placeholder="e.g. CS 401 — Distributed Systems" value={f.course} maxLength={80} onChange={(e) => setF({ ...f, course: e.target.value })} {...bad('course')} />
            {fieldErr('course')}
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="description" className="text-sm font-medium text-on-surface">Description</label>
            <textarea id="description" rows={5} className={input} placeholder="Describe your situation and which assignment is affected..." value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} {...bad('description')} />
            <p className="text-xs text-on-surface-muted">20 to 2000 characters. Explain what happened and why you need more time.</p>
            {fieldErr('description')}
          </div>
          <div className="flex flex-col gap-1.5 max-w-xs">
            <label htmlFor="requested_days" className="text-sm font-medium text-on-surface">Days requested (1-14)</label>
            <input id="requested_days" type="number" min={1} max={14} className={`${input} font-mono tabular-nums`} value={days}
              onChange={(e) => setDays(e.target.value)} {...bad('requested_days')} />
            {fieldErr('requested_days')}
          </div>
          <label htmlFor="has_evidence" className="flex items-center gap-2.5 rounded-lg border border-border bg-surface-canvas p-3 hover:border-border-strong cursor-pointer transition-colors duration-150 ease-out">
            <input id="has_evidence" type="checkbox" className="h-4 w-4 rounded-sm border-border-strong text-primary focus:ring-primary"
              checked={f.has_evidence} onChange={(e) => setF({ ...f, has_evidence: e.target.checked })} />
            <span className="text-sm font-medium text-on-surface">I can provide proof</span>
          </label>
          {issues.length > 0 && (
            <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-status-needs-info-border bg-status-needs-info-bg p-4 text-sm text-status-needs-info-text">
              <Icon name="warning" className="text-[20px] mt-0.5" />
              <div className="flex flex-col gap-2">
                <p className="font-medium">Please check the form matches your description</p>
                <ul className="list-disc pl-5">{issues.map((i) => <li key={i.message}>{i.message}</li>)}</ul>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button type="button" className={btnSecondary} onClick={() => {
                    const fixDays = issues.find((i) => i.fixDays)?.fixDays
                    if (fixDays) setDays(String(fixDays))
                    if (issues.some((i) => i.fixProof)) setF({ ...f, has_evidence: true })
                    setIssues([])
                  }}>Fix the form</button>
                  <button type="button" className={btnSecondary} onClick={(e) => submit(e as unknown as FormEvent, true)}>Submit anyway</button>
                </div>
              </div>
            </div>
          )}
          <div className="pt-2 flex items-center justify-end">
            <button type="submit" className={btnPrimary} disabled={busy}>{busy ? 'Reviewing your request...' : 'Submit request'}</button>
          </div>
        </form>
      </div>
    </section>
  )
}

const EVENT_ICON: Record<string, string> = {
  SUBMITTED: 'send', AI_SUGGESTED: 'auto_awesome', STATUS_CHANGED: 'sync_alt', NOTE_ADDED: 'sticky_note_2',
  INFO_REQUESTED: 'help', INFO_PROVIDED: 'reply', APPROVED: 'check_circle', REJECTED: 'cancel', REQUEST_DECLINED: 'block',
}
const EVENT_TONE: Record<string, string> = {
  APPROVED: 'bg-status-approved-bg text-status-approved-text', REJECTED: 'bg-status-rejected-bg text-status-rejected-text',
  REQUEST_DECLINED: 'bg-status-rejected-bg text-status-rejected-text', AI_SUGGESTED: 'bg-primary-tint text-primary',
}

export function CaseView({ id, user }: { id: string; user: DemoUser }) {
  const [state, reload] = useFetch<CaseDetail>(`/cases/${encodeURIComponent(id)}`, user.user_id)
  const back = user.role === 'student' ? 'My cases' : user.role === 'approver' ? 'Approval queue' : 'All cases'
  return (
    <section aria-label="Case detail" className="flex flex-col gap-6">
      <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-xs font-medium text-on-surface-subtle">
        <a href="#/" className="inline-flex items-center gap-1 rounded-sm hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
          <Icon name="arrow_back" className="text-[14px]" />{back}
        </a>
        <Icon name="chevron_right" className="text-[14px]" />
        <span className="font-mono text-on-surface-muted">{id}</span>
      </nav>
      <Fetched state={state} reload={reload}>{(c) => <Detail c={c} user={user} reload={reload} />}</Fetched>
    </section>
  )
}

function Fact({ icon, name, children }: { icon: string; name: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-lg bg-surface-canvas p-3">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary-tint text-primary"><Icon name={icon} /></span>
      <div className="min-w-0">
        <dt className="text-xs font-medium text-on-surface-muted">{name}</dt>
        <dd className="text-sm font-medium text-on-surface">{children}</dd>
      </div>
    </div>
  )
}

function Detail({ c, user, reload }: { c: CaseDetail; user: DemoUser; reload: () => void }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const isStudent = user.role === 'student'
  // Tolerate the server sending objects such as {to_status} instead of plain strings.
  const actions = c.allowed_transitions.map((t) => (typeof t === 'string' ? t : (t as { to_status: Status }).to_status))
  // A closed case shows how it was decided, e.g. "Closed" + "Approved".
  const outcome = c.status === 'CLOSED' ? c.events.find((e) => e.event_type === 'APPROVED' || e.event_type === 'REJECTED')?.event_type : undefined

  async function run(to: Status) {
    if (needsNote(to) && !note.trim()) { setErr('Please add a note first.'); return }
    setBusy(true); setErr('')
    try { await post(`/cases/${c.case_id}/transition`, { to_status: to, note }); setNote(''); reload() }
    catch (e) { setErr((e as Error).message) }
    finally { setBusy(false) }
  }

  const conf = c.ai_suggestion ? Math.round(c.ai_suggestion.confidence * 100) : 0

  return (
    <div className="flex flex-col gap-6">
      <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-card">
        <div className="h-1.5 bg-gradient-to-r from-primary via-emerald-500 to-teal-400" aria-hidden="true" />
        <div className="flex flex-col gap-6 p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex flex-col gap-1">
              <span className="font-mono text-[13px] font-medium tabular-nums text-primary">{c.case_id}</span>
              <h1 className="font-headline text-[26px] font-semibold leading-tight tracking-tight text-on-surface">{c.course}</h1>
              {c.student && <p className="text-sm text-on-surface-muted">{c.student.name} · {c.student.program}</p>}
            </div>
            <span className="flex flex-wrap items-center gap-2">
              <Badge value={c.status} />
              {outcome && <Badge value={outcome} />}
              {!isStudent && <Badge value={c.priority} />}
            </span>
          </div>

          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Fact icon="category" name="Type">{label(c.case_type)}</Fact>
            <Fact icon="event" name="Days requested"><span className="font-mono tabular-nums">{c.requested_days}</span></Fact>
            <Fact icon="attach_file" name="Proof available">{c.has_evidence ? 'Yes' : 'No'}</Fact>
            <Fact icon="schedule" name="Submitted"><span className="font-mono text-xs tabular-nums">{fmt(c.created_at)}</span></Fact>
            {c.student && <Fact icon="history" name="Prior extensions"><span className="font-mono tabular-nums">{c.student.prior_extensions}</span></Fact>}
            {c.student && <Fact icon="grade" name="GPA band"><span className="font-mono text-xs tabular-nums">{c.student.gpa_band}</span></Fact>}
          </dl>

          <div className="flex flex-col gap-1.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-on-surface-muted">Description</h2>
            <p className="whitespace-pre-wrap rounded-lg border border-border bg-surface-canvas p-4 text-sm leading-relaxed text-on-surface">
              {c.description}
            </p>
          </div>
        </div>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-6">
          {!isStudent && (
            <section className="overflow-hidden rounded-xl border border-border bg-surface shadow-card">
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-gradient-to-r from-primary-tint to-surface px-6 py-3">
                <div className="flex items-center gap-1.5 text-on-primary-tint">
                  <Icon name="auto_awesome" />
                  <h2 className="font-headline text-[15px] font-semibold">AI suggestion</h2>
                </div>
                <span className="inline-flex items-center rounded-full border border-status-in-review-border bg-surface px-2.5 py-0.5 text-xs font-medium text-on-primary-tint">
                  Advice only. A person decides.
                </span>
              </header>
              <div className="flex flex-col gap-4 p-6">
                {c.ai_suggestion ? (
                  <>
                    <div className="flex flex-col gap-1">
                      <span className="text-xs font-medium text-on-surface-muted">Summary</span>
                      <p className="text-sm leading-relaxed text-on-surface">{c.ai_suggestion.summary}</p>
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="text-xs font-medium text-on-surface-muted">Next step</span>
                      <p className="text-sm leading-relaxed text-on-surface">{c.ai_suggestion.next_step}</p>
                    </div>
                    {c.ai_suggestion.mismatch && (
                      <div role="note" className="flex items-start gap-2 rounded-lg border border-status-needs-info-border bg-status-needs-info-bg p-3 text-sm text-status-needs-info-text">
                        <Icon name="warning" className="text-[18px] mt-0.5" />
                        <p><strong className="font-semibold">Check the form:</strong> {c.ai_suggestion.mismatch}</p>
                      </div>
                    )}
                    <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-medium text-on-surface-muted">Policies:</span>
                        {c.ai_suggestion.policy_ids.length ? (
                          c.ai_suggestion.policy_ids.map((pid) => (
                            <span key={pid} className="inline-flex items-center rounded-md border border-border bg-surface-subtle px-2 py-0.5 font-mono text-xs tabular-nums text-on-surface">
                              {pid}
                            </span>
                          ))
                        ) : (
                          <span className="text-xs text-on-surface-muted">none cited</span>
                        )}
                      </div>
                      <div className="flex items-center gap-2.5 sm:w-52">
                        <span className="text-xs font-medium text-on-surface-muted">Confidence</span>
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-subtle" role="img" aria-label={`Confidence ${conf}%`}>
                          <div className="h-full rounded-full bg-gradient-to-r from-primary to-emerald-500" style={{ width: `${conf}%` }} />
                        </div>
                        <span className="font-mono text-[13px] font-semibold tabular-nums text-primary">{conf}%</span>
                      </div>
                    </div>
                  </>
                ) : (
                  <p className="text-sm text-on-surface-muted">No AI suggestion available.</p>
                )}
              </div>
            </section>
          )}

          <section className="overflow-hidden rounded-xl border border-border bg-surface shadow-card">
            <header className="border-b border-border px-6 py-4">
              <h2 className="font-headline text-lg font-semibold text-on-surface">History</h2>
            </header>
            {c.events.length === 0 ? (
              <p className="p-6 text-sm text-on-surface-muted">No history yet.</p>
            ) : (
              <ol className="flex flex-col p-6">
                {c.events.map((e, i) => (
                  <li key={e.event_id} className="relative flex gap-4 pb-6 last:pb-0">
                    {i < c.events.length - 1 && <span className="absolute left-[15px] top-8 h-[calc(100%-2rem)] w-px bg-border" aria-hidden="true" />}
                    <span className={`z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${EVENT_TONE[e.event_type] ?? 'bg-surface-subtle text-on-surface-muted'}`}>
                      <Icon name={EVENT_ICON[e.event_type] ?? 'circle'} className="text-[16px]" />
                    </span>
                    <div className="min-w-0 flex-1 pt-0.5 text-sm">
                      <p className="font-medium text-on-surface">
                        {label(e.event_type)}
                        {e.from_status && e.to_status ? <span className="font-normal text-on-surface-muted">{`: ${label(e.from_status)} → ${label(e.to_status)}`}</span>
                          : e.to_status ? <span className="font-normal text-on-surface-muted">{` (${label(e.to_status)})`}</span> : null}
                      </p>
                      {e.detail && <p className="mt-0.5 text-on-surface-muted">{e.detail}</p>}
                      <p className="mt-1 font-mono text-xs tabular-nums text-on-surface-subtle">
                        {fmt(e.ts)}{!isStudent && e.actor_id ? ` · ${e.actor_id} (${e.actor_role})` : ''}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>

        <div className="flex flex-col gap-6 lg:sticky lg:top-6">
          {actions.length > 0 && (
            <section className={`${card} flex flex-col gap-4 ring-1 ring-primary/15`}>
              <h2 className="font-headline text-lg font-semibold text-on-surface">
                {isStudent ? 'The team asked for more information' : 'Actions'}
              </h2>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="note" className="text-sm font-medium text-on-surface">
                  {isStudent ? 'Your reply' : 'Note (required to ask for info or reject)'}
                </label>
                <textarea
                  id="note"
                  rows={4}
                  className={input}
                  placeholder={isStudent ? 'Provide the requested information...' : 'Add a caseworker note, request documentation, or explain a rejection...'}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </div>
              {err && <ErrorBox message={err} />}
              <div className="flex flex-col gap-2">
                {actions.map((to) => (
                  <button key={to} disabled={busy} onClick={() => run(to)} className={`${to === 'REJECTED' ? btnDanger : btnPrimary} w-full`}>
                    {actionLabel(c.status, to, user.role)}
                  </button>
                ))}
              </div>
            </section>
          )}

          {!isStudent && (
            <section className={`${card} flex flex-col gap-4`}>
              <header className="flex items-center justify-between gap-2">
                <h2 className="font-headline text-lg font-semibold text-on-surface">Risk score</h2>
                {c.score && <Badge value={c.score.priority} />}
              </header>
              {c.score ? (
                <>
                  <div className="flex items-end gap-2">
                    <span className="font-mono text-4xl font-semibold leading-none tabular-nums text-on-surface">{c.score.risk_score.toFixed(2)}</span>
                  </div>
                  <div className="flex flex-col gap-1.5 border-t border-border pt-3">
                    <span className="text-xs font-medium text-on-surface-muted">Reasons</span>
                    <ul className="list-disc space-y-1 pl-5 text-[13px] text-on-surface">
                      {c.score.reasons.map((r) => <li key={r}>{r}</li>)}
                    </ul>
                  </div>
                </>
              ) : (
                <p className="text-sm text-on-surface-muted">Not scored yet.</p>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  )
}
