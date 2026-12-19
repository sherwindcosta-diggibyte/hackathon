import { useState } from 'react'
import type { Metrics } from './lib/types'
import { card, Empty, Fetched, Icon, label, PageHeader, useFetch } from './ui'

function WeeklyColumns({ title, rows }: { title: string; rows: { name: string; value: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value))
  return (
    <article className={`${card} flex h-full flex-col gap-4`}>
      <header>
        <h2 className="font-headline text-lg font-semibold text-on-surface">{title}</h2>
      </header>
      {rows.length === 0 ? (
        <p className="text-sm text-on-surface-muted">No data.</p>
      ) : (
        <div className="flex flex-1 items-end justify-between gap-2 pt-4 min-h-[180px]">
          {rows.map((r, i) => {
            const isLatest = i === rows.length - 1
            const heightPx = Math.max(16, Math.round((r.value / max) * 128))
            return (
              <div key={r.name} className="flex flex-1 flex-col items-center gap-2">
                <span className="font-mono text-xs tabular-nums text-on-surface-muted">{r.value}</span>
                <div
                  role="img"
                  aria-label={`${r.name}: ${r.value}`}
                  style={{ height: `${heightPx}px` }}
                  className={`w-full max-w-[36px] rounded-t-md ${
                    isLatest
                      ? 'bg-primary'
                      : 'border border-status-in-review-border bg-primary-tint'
                  }`}
                />
                <span className={`font-mono text-xs tabular-nums ${isLatest ? 'text-on-surface' : 'text-on-surface-subtle'}`}>
                  {r.name}
                </span>
              </div>
            )
          })}
        </div>
      )}
    </article>
  )
}

function Bars({ title, rows, unit = '', highlight }: { title: string; rows: { name: string; value: number }[]; unit?: string; highlight?: string | null }) {
  const max = Math.max(1, ...rows.map((r) => r.value))
  return (
    <article className={`${card} flex h-full flex-col gap-4`}>
      <header>
        <h2 className="font-headline text-lg font-semibold text-on-surface">{title}</h2>
      </header>
      {rows.length === 0 ? (
        <p className="text-sm text-on-surface-muted">No data.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map((r) => {
            const isHighlight = r.name === highlight
            const pct = Math.max(4, Math.round((r.value / max) * 100))
            return (
              <li
                key={r.name}
                className={
                  isHighlight
                    ? 'flex flex-col gap-1 -mx-2 rounded-lg border border-status-needs-info-border bg-status-needs-info-bg/50 p-2'
                    : 'flex flex-col gap-1'
                }
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className={`font-mono text-xs ${isHighlight ? 'text-status-needs-info-text' : 'text-on-surface'}`}>
                      {r.name}
                    </span>
                    {isHighlight && (
                      <span className="inline-flex items-center rounded-full border border-status-needs-info-border bg-status-needs-info-bg px-2 py-0.5 text-[11px] font-medium text-status-needs-info-text">
                        Bottleneck
                      </span>
                    )}
                  </div>
                  <span className={`font-mono text-xs tabular-nums ${isHighlight ? 'text-status-needs-info-text' : 'text-on-surface-muted'}`}>
                    {r.value}{unit}
                  </span>
                </div>
                <div
                  className={`h-2 w-full overflow-hidden rounded-full ${isHighlight ? 'bg-surface' : 'bg-surface-subtle'}`}
                  role="img"
                  aria-label={`${r.name}: ${r.value}${unit}`}
                >
                  <div
                    className={`h-full rounded-full ${isHighlight ? 'bg-status-needs-info-text' : 'bg-primary'}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </article>
  )
}

const RANGES = [{ v: 30, t: '30 days' }, { v: 60, t: '60 days' }, { v: 90, t: '90 days' }, { v: 0, t: 'All' }]
const pct = (v: number | null | undefined) => (v == null ? 'n/a' : `${Number(v).toFixed(1)}%`)
const hrs = (v: number | null | undefined) => (v == null ? 'n/a' : `${Number(v).toFixed(1)}h`)

function Trend({ value, goodWhenDown }: { value: number | null; goodWhenDown?: boolean }) {
  if (value == null) return null
  const good = goodWhenDown ? value <= 0 : value >= 0
  return (
    <span
      className={`inline-flex items-center text-xs font-medium ${good ? 'text-status-approved-text' : 'text-danger'}`}
      aria-label={`${value >= 0 ? 'Up' : 'Down'} ${Math.abs(value).toFixed(1)} percent versus previous 28 days`}
    >
      <Icon name={value >= 0 ? 'arrow_upward' : 'arrow_downward'} className="text-[14px]" />
      {Math.abs(value).toFixed(1)}%
    </span>
  )
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <article className={`${card} flex h-full flex-col gap-4`}>
      <h2 className="font-headline text-lg font-semibold text-on-surface">{title}</h2>
      {children}
    </article>
  )
}

function Stat({ name, value }: { name: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-border pb-2 last:border-0 last:pb-0">
      <dt className="text-sm text-on-surface-muted">{name}</dt>
      <dd className="font-mono text-lg font-semibold tabular-nums text-on-surface">{value}</dd>
    </div>
  )
}

function Heatmap({ rows }: { rows: Metrics['type_status_heatmap'] }) {
  const types = [...new Set(rows.map((r) => r.case_type))]
  const statuses = [...new Set(rows.map((r) => r.status))]
  const get = (t: string, s: string) => rows.find((r) => r.case_type === t && r.status === s)?.cases ?? 0
  const max = Math.max(1, ...rows.map((r) => r.cases))
  return (
    <Panel title="Case type by status">
      {rows.length === 0 ? (
        <p className="text-sm text-on-surface-muted">No data.</p>
      ) : (
        <div className="overflow-x-auto" role="table" aria-label="Case counts by case type and status">
          <div role="row" className="grid gap-1 text-xs text-on-surface-muted" style={{ gridTemplateColumns: `minmax(96px,auto) repeat(${statuses.length}, minmax(72px,1fr))` }}>
            <span role="columnheader" className="sticky left-0 bg-surface" />
            {statuses.map((s) => <span role="columnheader" key={s} className="px-1 pb-1 text-center">{label(s)}</span>)}
            {types.map((t) => (
              <div key={t} role="row" className="contents">
                <span role="rowheader" className="sticky left-0 z-10 flex items-center bg-surface pr-2 text-sm font-medium text-on-surface">{label(t)}</span>
                {statuses.map((s) => {
                  const n = get(t, s)
                  return (
                    <span
                      role="cell"
                      key={s}
                      aria-label={`${label(t)}, ${label(s)}: ${n}`}
                      className="flex h-10 items-center justify-center rounded-md font-mono text-sm tabular-nums text-on-surface"
                      style={{ background: `color-mix(in srgb, var(--color-primary, #1d4ed8) ${Math.round((n / max) * 80)}%, transparent)` }}
                    >
                      {n}
                    </span>
                  )
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </Panel>
  )
}

export function Dashboard({ userKey }: { userKey: string }) {
  const [days, setDays] = useState(0)
  const [state, reload] = useFetch<Metrics>(days ? `/metrics?days=${days}` : '/metrics', userKey)
  const filter = (
    <div role="group" aria-label="Time range" className="inline-flex rounded-lg border border-border-strong bg-surface p-0.5">
      {RANGES.map((r) => (
        <button
          key={r.v}
          type="button"
          aria-pressed={days === r.v}
          onClick={() => setDays(r.v)}
          className={`min-h-9 rounded-md px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${days === r.v ? 'bg-primary text-on-primary' : 'text-on-surface-muted hover:bg-surface-subtle'}`}
        >
          {r.t}
        </button>
      ))}
    </div>
  )
  return (
    <section aria-labelledby="h" className="flex flex-col gap-6">
      <PageHeader title="Dashboard" subtitle="Operational KPIs and workflow bottleneck telemetry across student extension cases." actions={filter} />
      <Fetched state={state} reload={reload}>
        {(m) => {
          if (m.total_cases === 0) return <Empty>No cases in this period, so there is nothing to show.</Empty>
          const dwell = m.avg_hours_per_status.filter((r) => Number(r.avg_hours) > 0)
          const slowest = m.bottleneck?.status ?? null
          const cards: { label: string; value: string; icon: string; danger?: boolean; trend?: number | null; goodDown?: boolean; sub?: string }[] = [
            { label: 'Cases', icon: 'folder_copy', value: String(m.total_cases), trend: m.trends?.cases },
            { label: 'Open', icon: 'pending_actions', value: String(m.open_cases) },
            { label: 'Overdue now', icon: 'alarm', value: String(m.overdue_now ?? 0), danger: (m.overdue_now ?? 0) > 0 },
            { label: 'Breach rate', icon: 'warning', value: pct(m.breach_rate_pct), trend: m.trends?.breach_rate_pct, goodDown: true },
            { label: 'Avg hours to close', icon: 'timer', value: hrs(m.avg_hours_to_close), trend: m.trends?.avg_hours_to_close, goodDown: true, sub: `Median ${hrs(m.median_hours_to_close)}` },
            { label: 'Approval rate', icon: 'task_alt', value: pct(m.approval_rate_pct), trend: m.trends?.approval_rate_pct },
            { label: 'First response', icon: 'reply', value: hrs(m.first_response_hours) },
            { label: 'Awaiting student', icon: 'hourglass_top', value: String(m.awaiting_student ?? 0) },
          ]
          const ai = m.ai_agreement
          const ev = m.evidence_gap
          return (
            <div className="flex flex-col gap-6">
              <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4 items-stretch">
                {cards.map((k) => (
                  <div
                    key={k.label}
                    className={`flex h-full items-center gap-3 rounded-xl border p-4 shadow-card sm:gap-4 sm:p-5 ${
                      k.danger ? 'border-danger-border bg-danger-tint' : 'border-border bg-surface'
                    }`}
                  >
                    <span className={`hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl sm:flex ${k.danger ? 'bg-surface text-danger' : 'bg-primary-tint text-primary'}`}>
                      <Icon name={k.icon} className="text-[22px]" />
                    </span>
                    <div className="min-w-0">
                      <dt className={`text-xs font-medium ${k.danger ? 'text-on-danger-tint' : 'text-on-surface-muted'}`}>{k.label}</dt>
                      <dd className={`flex flex-wrap items-baseline gap-x-2 font-mono text-2xl xl:text-[28px] font-semibold leading-tight tabular-nums ${k.danger ? 'text-on-danger-tint' : 'text-on-surface'}`}>
                        {k.value}
                        <Trend value={k.trend ?? null} goodWhenDown={k.goodDown} />
                      </dd>
                      {k.sub && <p className="text-xs text-on-surface-muted">{k.sub}</p>}
                    </div>
                  </div>
                ))}
              </dl>

              <Panel title="Needs attention now">
                {(m.attention ?? []).length === 0 ? (
                  <p className="text-sm text-on-surface-muted">Nothing needs attention right now.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[640px] text-left text-sm">
                      <thead>
                        <tr className="border-b border-border text-xs text-on-surface-muted">
                          {['Case', 'Student', 'Type', 'Status', 'Hours open', 'Risk', 'Assignee'].map((h) => <th key={h} scope="col" className="px-2 py-2 font-medium">{h}</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {m.attention.map((a) => (
                          <tr key={a.case_id} className={`border-b border-border last:border-0 ${a.hours_open > 72 ? 'bg-danger-tint text-on-danger-tint' : ''}`}>
                            <td className="px-2 py-2 font-mono text-[13px]">{a.case_id}</td>
                            <td className="px-2 py-2">{a.student_name}</td>
                            <td className="px-2 py-2">{label(a.case_type)}</td>
                            <td className="px-2 py-2">{label(a.status)}</td>
                            <td className="px-2 py-2 font-mono tabular-nums">{a.hours_open.toFixed(1)}</td>
                            <td className="px-2 py-2 font-mono tabular-nums">{a.risk_score == null ? 'n/a' : a.risk_score.toFixed(2)}</td>
                            <td className="px-2 py-2">{a.assigned_to ?? 'Unassigned'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Panel>

              <div className="grid gap-6 lg:grid-cols-3 items-stretch">
                <WeeklyColumns
                  title="Cases per week"
                  rows={m.volume_per_week.map((r) => ({ name: r.week.slice(5, 10), value: Number(r.cases) }))}
                />
                <Bars
                  title="Status mix"
                  rows={m.status_mix.map((r) => ({ name: label(r.status), value: Number(r.cases) }))}
                />
                <Bars
                  title="Average hours per status"
                  unit=" h"
                  highlight={slowest ? label(slowest) : null}
                  rows={dwell.map((r) => ({ name: label(r.status), value: Math.round(Number(r.avg_hours) * 10) / 10 }))}
                />
              </div>

              <div className="grid gap-6 lg:grid-cols-3 items-stretch">
                <Panel title="AI vs human agreement">
                  {!ai || ai.compared === 0 ? (
                    <p className="text-sm text-on-surface-muted">No decisions to compare yet.</p>
                  ) : (
                    <div role="img" aria-label={`AI agreed with the human decision in ${ai.agreed} of ${ai.compared} cases`}>
                      <p className="font-mono text-4xl font-semibold tabular-nums text-on-surface">{pct(ai.pct)}</p>
                      <p className="text-sm text-on-surface-muted">{ai.agreed} agreed of {ai.compared} compared</p>
                    </div>
                  )}
                </Panel>
                <WeeklyColumns title="Risk score distribution" rows={(m.risk_histogram ?? []).map((r) => ({ name: r.bucket, value: Number(r.cases) }))} />
                <Panel title="Evidence gap">
                  <dl className="flex flex-col gap-2">
                    <Stat name="Cases without evidence" value={pct(ev?.without_evidence_pct)} />
                    <Stat name="Approval rate with evidence" value={pct(ev?.approval_rate_with)} />
                    <Stat name="Approval rate without" value={pct(ev?.approval_rate_without)} />
                  </dl>
                </Panel>
              </div>

              <div className="grid gap-6 lg:grid-cols-3 items-stretch">
                <Bars title="Caseworker workload (open cases)" rows={(m.workload ?? []).map((w) => ({ name: w.assignee, value: w.open_cases }))} />
                <Bars title="Breach rate by case type" unit="%" rows={(m.type_breach ?? []).map((t) => ({ name: label(t.case_type), value: Number(t.breach_rate_pct) }))} />
                <Panel title="Repeat extension students">
                  {(m.repeat_students ?? []).length === 0 ? (
                    <p className="text-sm text-on-surface-muted">No data.</p>
                  ) : (
                    <ul className="flex flex-col gap-2">
                      {m.repeat_students.map((s) => (
                        <li key={s.student_id} className="flex items-center justify-between gap-3 text-sm">
                          <span className="min-w-0 truncate text-on-surface">{s.name}</span>
                          <span className="shrink-0 font-mono text-xs tabular-nums text-on-surface-muted">{s.prior_extensions} prior, {s.open_cases} open</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Panel>
              </div>

              <Heatmap rows={m.type_status_heatmap ?? []} />
            </div>
          )
        }}
      </Fetched>
    </section>
  )
}
