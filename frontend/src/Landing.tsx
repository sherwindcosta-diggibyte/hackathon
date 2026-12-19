import type { DemoUser, Role } from './lib/types'
import { Icon } from './ui'

export const ROLE_META: Record<Role, { title: string; icon: string; blurb: string; points: string[]; accent: string }> = {
  student: {
    title: 'Student', icon: 'school', accent: 'from-indigo-500 to-violet-500',
    blurb: 'Request an assignment extension and follow it to a decision.',
    points: ['Submit a request in minutes', 'Instant form check before sending', 'Live status and reply to staff'],
  },
  caseworker: {
    title: 'Caseworker', icon: 'support_agent', accent: 'from-sky-500 to-cyan-500',
    blurb: 'Triage incoming requests with AI-assisted summaries and risk scoring.',
    points: ['Prioritised case list', 'AI suggestion with cited policies', 'Ask for info or escalate'],
  },
  approver: {
    title: 'Approver', icon: 'verified', accent: 'from-fuchsia-500 to-purple-500',
    blurb: 'Make the final call on escalated cases, with the full context in one place.',
    points: ['Focused approval queue', 'Evidence and notes at a glance', 'Every decision audited'],
  },
  analyst: {
    title: 'Analyst', icon: 'monitoring', accent: 'from-emerald-500 to-teal-500',
    blurb: 'Watch operational KPIs and find workflow bottlenecks.',
    points: ['Volume and status mix', 'Average time in each status', 'SLA breach tracking'],
  },
}

const ORDER: Role[] = ['student', 'caseworker', 'approver', 'analyst']

export function Landing({ users, current, onPick, mock }: {
  users: DemoUser[]; current?: DemoUser; onPick: (id: string) => void; mock: boolean
}) {
  return (
    <div className="relative min-h-screen overflow-hidden bg-navy text-white">
      <div aria-hidden="true" className="pointer-events-none absolute -top-40 left-1/2 h-[520px] w-[900px] -translate-x-1/2 rounded-full bg-primary/40 blur-[140px]" />
      <div aria-hidden="true" className="pointer-events-none absolute bottom-0 right-0 h-[360px] w-[520px] rounded-full bg-emerald-500/10 blur-[120px]" />

      <div className="relative mx-auto flex max-w-6xl flex-col px-5 pb-16 pt-8 sm:px-8">
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary shadow-lg shadow-primary/40">
              <Icon name="school" className="text-[20px]" />
            </span>
            <span className="font-headline text-[15px] font-semibold tracking-tight">Student case workspace</span>
          </div>
          <div className="flex items-center gap-2 text-xs font-medium">
            <span className="rounded-full border border-navy-line bg-navy-2 px-3 py-1 text-navy-text">Demo mode (non-SSO)</span>
            {mock && <span className="rounded-full border border-sky-400/30 bg-sky-400/10 px-3 py-1 text-sky-300">Mock data</span>}
          </div>
        </header>

        <section className="animate-rise mx-auto mt-16 max-w-3xl text-center sm:mt-24">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-navy-line bg-navy-2/80 px-3 py-1 text-xs font-medium text-green-200">
            <Icon name="auto_awesome" className="text-[14px]" /> AI-assisted, human-decided
          </span>
          <h1 className="mt-6 font-headline text-4xl font-semibold leading-[1.1] tracking-tight sm:text-6xl">
            Extension requests,{' '}
            <span className="bg-gradient-to-r from-green-300 via-emerald-300 to-teal-300 bg-clip-text text-transparent">resolved faster.</span>
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-base text-navy-text sm:text-lg">
            One workspace for students, caseworkers, approvers and analysts: triage with AI, decide with confidence, audit every step.
          </p>
        </section>

        <section aria-labelledby="roles" className="mt-16">
          <h2 id="roles" className="mb-6 text-center text-xs font-semibold uppercase tracking-[0.18em] text-navy-text">
            Choose a role to explore
          </h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {ORDER.map((role, i) => {
              const m = ROLE_META[role]
              const people = users.filter((u) => u.role === role)
              const active = current?.role === role
              return (
                <li
                  key={role}
                  style={{ animationDelay: `${120 + i * 70}ms` }}
                  className={`animate-rise group flex flex-col rounded-2xl border p-5 transition-all duration-200 hover:-translate-y-1 hover:border-green-400/50 hover:bg-navy-2 ${active ? 'border-green-400/60 bg-navy-2' : 'border-navy-line bg-navy-2/60'}`}
                >
                  <span className={`flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br ${m.accent} shadow-lg`}>
                    <Icon name={m.icon} className="text-[24px]" />
                  </span>
                  <h3 className="mt-4 font-headline text-lg font-semibold">{m.title}</h3>
                  <p className="mt-1 text-sm text-navy-text">{m.blurb}</p>
                  <ul className="mt-4 flex flex-col gap-1.5 text-[13px] text-slate-300">
                    {m.points.map((p) => (
                      <li key={p} className="flex items-start gap-2">
                        <Icon name="check_circle" className="mt-0.5 text-[15px] text-green-300" />{p}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-auto flex flex-col gap-2 pt-5">
                    {people.length === 0 && <span className="text-xs text-navy-text">No demo user for this role.</span>}
                    {people.map((u, k) => (
                      <button
                        key={u.user_id}
                        onClick={() => onPick(u.user_id)}
                        className={`inline-flex min-h-10 cursor-pointer items-center justify-between gap-2 rounded-lg px-3.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-300 ${k === 0 ? 'bg-primary text-white hover:bg-green-600' : 'border border-navy-line text-slate-200 hover:bg-navy-line/60'}`}
                      >
                        <span className="truncate">{k === 0 ? `Continue as ${u.name}` : u.name}</span>
                        <Icon name="arrow_forward" className="text-[16px] transition-transform group-hover:translate-x-0.5" />
                      </button>
                    ))}
                  </div>
                </li>
              )
            })}
          </ul>
        </section>

        <footer className="mt-14 text-center text-xs text-navy-text">
          You can switch role at any time from the sidebar. AI gives advice only; a person always decides.
        </footer>
      </div>
    </div>
  )
}
