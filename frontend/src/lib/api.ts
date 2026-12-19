import { mockApi } from './mock'

export class ApiError extends Error {
  status: number
  field?: string
  constructor(status: number, message: string, field?: string) {
    super(message)
    this.status = status
    this.field = field
  }
}

const USER_KEY = 'demoUser'
export const getDemoUser = () => localStorage.getItem(USER_KEY)
export const setDemoUser = (id: string) => localStorage.setItem(USER_KEY, id)

export const USE_MOCK = import.meta.env.VITE_USE_MOCK === 'true'

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const user = getDemoUser()
  if (USE_MOCK) return mockApi<T>(path, init, user)
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(user ? { 'X-Demo-User': user } : {}), ...init?.headers },
  })
  if (!res.ok) {
    const text = await res.text()
    try {
      const j = JSON.parse(text) as { detail?: unknown; field?: string }
      const msg = typeof j.detail === 'string' ? j.detail : text
      throw new ApiError(res.status, msg || res.statusText, j.field)
    } catch (e) {
      if (e instanceof ApiError) throw e
      throw new ApiError(res.status, text || res.statusText)
    }
  }
  return (await res.json()) as T
}

export const post = <T>(path: string, body: unknown) =>
  api<T>(path, { method: 'POST', body: JSON.stringify(body) })
