import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { api } from './lib/api'

export const btn =
  'inline-flex items-center justify-center gap-2 min-h-10 rounded-lg px-4 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 transition-all duration-150 ease-out disabled:opacity-50 cursor-pointer'
export const btnPrimary = `${btn} bg-primary text-on-primary shadow-sm hover:bg-primary-hover hover:shadow-md focus-visible:ring-primary`
export const btnSecondary = `${btn} border border-border-strong bg-surface text-on-surface hover:bg-surface-canvas focus-visible:ring-primary`
export const btnDanger = `${btn} bg-danger text-on-danger shadow-sm hover:bg-danger-hover focus-visible:ring-danger`
export const input =
  'block w-full min-h-10 rounded-lg border border-border-strong bg-surface px-3 py-2 text-sm text-on-surface placeholder:text-on-surface-subtle focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20'
export const select =
  'min-h-9 rounded-lg border border-border-strong bg-surface pl-3 pr-8 py-1.5 text-sm font-medium text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20'
export const card = 'rounded-xl border border-border bg-surface p-6 shadow-card'

const BADGE: Record<string, string> = {
  NEW: 'border-status-new-border bg-status-new-bg text-status-new-text',
  TRIAGED: 'border-status-triaged-border bg-status-triaged-bg text-status-triaged-text',
  IN_REVIEW: 'border-status-in-review-border bg-status-in-review-bg text-status-in-review-text',
  NEEDS_INFO: 'border-status-needs-info-border bg-status-needs-info-bg text-status-needs-info-text',
  PENDING_APPROVAL: 'border-status-pending-border bg-status-pending-bg text-status-pending-text',
  APPROVED: 'border-status-approved-border bg-status-approved-bg text-status-approved-text',
  REJECTED: 'border-status-rejected-border bg-status-rejected-bg text-status-rejected-text',
  CLOSED: 'border-status-closed-border bg-status-closed-bg text-status-closed-text',
  low: 'border-status-approved-border bg-status-approved-bg text-status-approved-text',
  medium: 'border-status-needs-info-border bg-status-needs-info-bg text-status-needs-info-text',
  high: 'border-status-rejected-border bg-status-rejected-bg text-status-rejected-text',
}

export const label = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())
export const fmt = (iso: string) => new Date(iso).toLocaleString()

export function Icon({ name, className = 'text-[18px]' }: { name: string; className?: string }) {
  return <span className={`material-symbols-outlined shrink-0 ${className}`} aria-hidden="true">{name}</span>
}

export function Badge({ value }: { value: string | null }) {
  if (!value) return <span className="text-on-surface-subtle">-</span>
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${BADGE[value] ?? 'border-border bg-surface-subtle text-on-surface-muted'}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" aria-hidden="true" />
      {label(value)}
    </span>
  )
}

export function PageHeader({ title, subtitle, crumbs, actions, id = 'h' }: {
  title: ReactNode; subtitle?: ReactNode; crumbs?: { text: string; href?: string }[]; actions?: ReactNode; id?: string
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex flex-col gap-1.5">
        {crumbs && (
          <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-xs font-medium text-on-surface-subtle">
            {crumbs.map((c, i) => (
              <span key={c.text} className="flex items-center gap-1">
                {i > 0 && <Icon name="chevron_right" className="text-[14px]" />}
                {c.href
                  ? <a href={c.href} className="rounded-sm hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">{c.text}</a>
                  : <span className="text-on-surface-muted">{c.text}</span>}
              </span>
            ))}
          </nav>
        )}
        <h1 id={id} className="font-headline text-[26px] font-semibold leading-tight tracking-tight text-on-surface">{title}</h1>
        {subtitle && <p className="max-w-2xl text-sm text-on-surface-muted">{subtitle}</p>}
      </div>
      {actions}
    </div>
  )
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`skeleton animate-shimmer rounded-md ${className}`} aria-hidden="true" />
}

export function Loading({ text = 'Loading...' }: { text?: string }) {
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-4">
      <span className="sr-only">{text}</span>
      <div className="rounded-xl border border-border bg-surface p-5 shadow-card">
        <Skeleton className="mb-5 h-4 w-1/4" />
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="mb-3 h-9 w-full" />)}
      </div>
    </div>
  )
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-danger-border bg-danger-tint px-3.5 py-2.5 text-sm text-on-danger-tint">
      <div className="flex items-center gap-2 min-w-0">
        <Icon name="error" className="text-[16px]" />
        <span className="break-words">{message}</span>
      </div>
      {onRetry && <button onClick={onRetry} className={btnSecondary}>Retry</button>}
    </div>
  )
}

export function Empty({ children, icon = 'inbox' }: { children: ReactNode; icon?: string }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border-strong bg-surface p-12 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary-tint text-primary">
        <Icon name={icon} className="text-[24px]" />
      </span>
      <p className="max-w-sm text-sm text-on-surface-muted">{children}</p>
    </div>
  )
}

type State<T> = { status: 'loading' } | { status: 'ok'; data: T } | { status: 'error'; message: string }

// Refetches when path changes (e.g. filters) or when the user is switched (userKey).
export function useFetch<T>(path: string, userKey: string) {
  const [state, setState] = useState<State<T>>({ status: 'loading' })
  const [n, setN] = useState(0)
  const reload = useCallback(() => setN((x) => x + 1), [])
  useEffect(() => {
    let live = true
    // eslint-disable-next-line react-hooks/set-state-in-effect -- show spinner while refetching
    setState({ status: 'loading' })
    api<T>(path)
      .then((data) => live && setState({ status: 'ok', data }))
      .catch((e: Error) => live && setState({ status: 'error', message: e.message }))
    return () => { live = false }
  }, [path, userKey, n])
  return [state, reload] as const
}

export function Fetched<T>({ state, reload, children }: { state: State<T>; reload: () => void; children: (d: T) => ReactNode }) {
  if (state.status === 'loading') return <Loading />
  if (state.status === 'error') return <ErrorBox message={state.message} onRetry={reload} />
  return <>{children(state.data)}</>
}
