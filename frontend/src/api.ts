import { browserEdition, snapshot } from './browser'
export type Sample = {
  id: number
  at: string
  ms: number
  code: number | null
  outcome: string
  state: string
}
export type Config = {
  enabled: boolean
  interval: number
  deadline: number
  failures: number
  successes: number
}
export type Status = {
  name: string
  state: string
  simulated: boolean
  last?: string
  interval?: number
}
export type Monitor = Config & {
  id: string
  name: string
  state: string
  manual?: boolean
  cooldown?: number
  available: boolean
  active: number | null
  checks: Sample[]
  summary: {
    passed: number
    total: number
    rate: number | null
    p95: number | null
    start: string | null
    end: string | null
  }
}
export type Incident = {
  id: number
  monitor: string
  first_failure: string
  detected: string
  first_signal: string | null
  resolved: string | null
  reason: string
  events?: { at: string; kind: string }[]
}

export const format = (s: string) => new Date(s).toLocaleTimeString('en-GB')
export const stamp = (s: string) =>
  new Date(s).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
export const duration = (start: string, end: string | null) => {
  const secs = Math.max(
    0,
    Math.round(((end ? Date.parse(end) : Date.now()) - Date.parse(start)) / 1000),
  )
  return (
    (secs >= 3600 ? Math.floor(secs / 3600) + 'h ' : '') +
    (secs >= 60 ? Math.floor((secs % 3600) / 60) + 'm ' : '') +
    (secs % 60) +
    's'
  )
}
export const label = (s: string) => s.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase())
export const ms = (n: number | null) => (n == null ? '—' : n.toFixed(1) + ' ms')
export async function request<T>(path: string, options?: RequestInit): Promise<T> {
  if (browserEdition) return snapshot(path) as T
  const res = await fetch('/api/' + path, {
    cache: 'no-store',
    signal: AbortSignal.timeout(5000),
    ...options,
  })
  if (!res.ok) {
    const error = await res.json().catch(() => ({}))
    throw Error(
      typeof error.detail === 'string' ? error.detail : 'Request failed (' + res.status + ')',
    )
  }
  return res.json()
}
export async function save(
  id: string,
  { enabled, interval, deadline, failures, successes }: Config,
) {
  const headers = { 'X-PulseOps': 'local', 'Content-Type': 'application/json' }
  await request('session', { method: 'POST', headers })
  await request('monitors/' + id, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ enabled, interval, deadline, failures, successes }),
  })
}
