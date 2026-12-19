import { useEffect, useState } from 'react'
import { getDemoUser, setDemoUser, USE_MOCK } from './lib/api'
import type { DemoUser, Role } from './lib/types'
import { ApproverQueue, CaseView, NewCase, StaffCases, StudentCases } from './Cases'
import { Dashboard } from './Dashboard'
import { Landing, ROLE_META } from './Landing'
import { ErrorBox, Icon, useFetch } from './ui'

const useHash = () => {
  const [h, setH] = useState(window.location.hash.slice(1) || '/')
  useEffect(() => {
    const on = () => setH(window.location.hash.slice(1) || '/')
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return h
}

const NAV: Record<Role, { href: string; text: string; icon: string; match: (r: string) => boolean }[]> = {
  student: [
    { href: '#/', text: 'My cases', icon: 'folder_open', match: (r) => r === '/' || r.startsWith('/case/') },
    { href: '#/new', text: 'New request', icon: 'add_circle', match: (r) => r === '/new' },
  ],
  caseworker: [{ href: '#/', text: 'All cases', icon: 'inbox', match: () => true }],
  approver: [{ href: '#/', text: 'Approval queue', icon: 'fact_check', match: () => true }],
  analyst: [{ href: '#/', text: 'Dashboard', icon: 'monitoring', match: () => true }],
}

function Screen({ user, route }: { user: DemoUser; route: string }) {
  const caseId = route.match(/^\/case\/(.+)$/)?.[1]
  if (user.role === 'analyst') return <Dashboard userKey={user.user_id} />
  if (caseId) return <CaseView id={decodeURIComponent(caseId)} user={user} />
  if (route === '/new' && user.role === 'student') return <NewCase />
  if (user.role === 'student') return <StudentCases user={user} />
  if (user.role === 'approver') return <ApproverQueue user={user} />
  return <StaffCases user={user} />
}

const initials = (n: string) => n.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase()

function Sidebar({ user, users, route, onPick }: { user: DemoUser; users: DemoUser[]; route: string; onPick: (id: string) => void }) {
  const m = ROLE_META[user.role]
  return (
    <aside className="flex shrink-0 flex-col bg-navy text-white lg:sticky lg:top-0 lg:h-screen lg:w-64">
      <div className="flex items-center justify-between gap-3 px-5 py-4 lg:py-6">
        <a href="#/" className="flex items-center gap-2.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-300">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary shadow-lg shadow-primary/40">
            <Icon name="school" className="text-[20px]" />
          </span>
          <span className="font-headline text-[15px] font-semibold leading-tight tracking-tight">Student case<br className="hidden lg:block" /> workspace</span>
        </a>
        <a href="#/welcome" className="rounded-lg border border-navy-line px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-navy-2 lg:hidden">Switch role</a>
      </div>

      <nav aria-label="Main" className="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-1 lg:flex-col lg:pb-0">
        <p className="hidden px-3 pb-2 pt-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-navy-text lg:block">{m.title} workspace</p>
        {NAV[user.role].map((n) => {
          const on = n.match(route)
          return (
            <a
              key={n.href}
              href={n.href}
              aria-current={on ? 'page' : undefined}
              className={`flex items-center gap-3 whitespace-nowrap rounded-lg px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-300 ${on ? 'bg-primary/20 text-white ring-1 ring-inset ring-green-400/30' : 'text-slate-300 hover:bg-navy-2 hover:text-white'}`}
            >
              <Icon name={n.icon} className="text-[20px]" />{n.text}
            </a>
          )
        })}
      </nav>

      <div className="hidden flex-col gap-3 border-t border-navy-line p-4 lg:flex">
        <div className="flex items-center gap-3">
          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br ${m.accent} text-xs font-semibold`}>
            {initials(user.name)}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{user.name}</p>
            <p className="text-xs capitalize text-navy-text">{user.role}</p>
          </div>
        </div>
        <label htmlFor="user" className="sr-only">Demo user</label>
        <select
          id="user"
          aria-label="Choose a user"
          className="min-h-9 w-full rounded-lg border border-navy-line bg-navy-2 py-1.5 pl-3 pr-8 text-sm font-medium text-slate-200 focus:border-green-400 focus:outline-none focus:ring-2 focus:ring-green-400/30"
          value={user.user_id}
          onChange={(e) => onPick(e.target.value)}
        >
          {users.map((u) => <option key={u.user_id} value={u.user_id}>{u.name} ({u.role})</option>)}
        </select>
        <a href="#/welcome" className="inline-flex items-center justify-center gap-2 rounded-lg border border-navy-line px-3 py-2 text-sm font-medium text-slate-200 hover:bg-navy-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-300">
          <Icon name="swap_horiz" className="text-[18px]" /> Switch role
        </a>
        <p className="text-center text-[11px] text-navy-text">
          Demo mode (non-SSO){USE_MOCK ? ' · Mock data' : ''}
        </p>
      </div>
    </aside>
  )
}

export default function App() {
  const [userId, setUserId] = useState(getDemoUser() ?? '')
  const route = useHash()
  const [users, reloadUsers] = useFetch<DemoUser[]>('/demo-users', '')
  const user = users.status === 'ok' ? users.data.find((u) => u.user_id === userId) : undefined

  function pick(id: string) {
    setDemoUser(id)
    setUserId(id)
    window.location.hash = '/'
  }

  if (users.status === 'error') {
    return <div className="mx-auto max-w-xl p-8"><ErrorBox message={users.message} onRetry={reloadUsers} /></div>
  }
  if (users.status === 'loading') {
    return <div className="flex min-h-screen items-center justify-center bg-navy" role="status"><span className="sr-only">Loading users...</span><span className="h-8 w-8 animate-spin rounded-full border-2 border-navy-line border-t-green-400" /></div>
  }
  if (!user || route === '/welcome') {
    return <Landing users={users.data} current={user} onPick={pick} mock={USE_MOCK} />
  }

  return (
    <div className="flex min-h-screen flex-col bg-surface-canvas font-body text-on-surface lg:flex-row">
      <Sidebar user={user} users={users.data} route={route} onPick={pick} />
      <main className="mx-auto w-full min-w-0 max-w-6xl flex-1 px-4 py-6 sm:px-8 sm:py-10">
        <Screen user={user} route={route} />
      </main>
    </div>
  )
}
