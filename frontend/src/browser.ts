import type { Incident, Monitor } from './api'
import pins from './targets.json'

export const browserEdition = import.meta.env.MODE === 'pages'
export const targets: Record<string, string> = pins
function monitor(id: string, name: string): Monitor {
  const available = ['site', 'demo'].includes(id) || Object.hasOwn(targets, id)
  return {
    id,
    name,
    available,
    enabled: available,
    interval: 30,
    deadline: 6,
    failures: 3,
    successes: 2,
    active: null,
    state: available ? 'ready' : 'unconfigured',
    checks: [],
    summary: { total: 0, passed: 0, rate: null, p95: null, start: null, end: null },
  }
}
const site = monitor('site', 'PulseOps')
const demo = monitor('demo', 'Outage drill')
const rows = [site, demo, monitor('visionflow', 'VisionFlow'), monitor('resolveai', 'ResolveAI')]
let incidents: Incident[] = []
let sequence = 0
const next = new Map<string, number>()
const running = new Set<string>()
const notify = () => window.dispatchEvent(new Event('pulse-change'))
export function waiting(id: string) {
  return running.has(id) || (next.get(id) ?? 0) > Date.now()
}
export function record(m: Monitor, code: number | null, outcome: string, ms: number) {
  const at = new Date().toISOString()
  const ok = outcome === 'ok'
  const active = incidents.find((i) => i.id === m.active)
  let state = ok ? 'healthy' : 'failing'
  if (active) {
    state = ok ? 'recovering' : 'down'
    if (ok && m.state === 'recovering') {
      active.resolved = at
      active.events?.push({ at, kind: 'resolved' })
      m.active = null
      state = 'healthy'
    } else if (ok) {
      active.first_signal ??= at
      active.events?.push({ at, kind: 'recovery_signal' })
    } else if (m.state === 'recovering') active.events?.push({ at, kind: 'failed_again' })
  } else if (!ok && m.checks.length >= 2 && m.checks.slice(0, 2).every((c) => c.outcome !== 'ok')) {
    const first = m.checks[1].at
    m.active = ++sequence
    incidents.unshift({
      id: m.active,
      monitor: m.id,
      first_failure: first,
      detected: at,
      first_signal: null,
      resolved: null,
      reason: outcome + (code ? ' ' + code : ''),
      events: [
        { at: first, kind: 'first_failure' },
        { at, kind: 'opened' },
      ],
    })
    incidents = incidents.filter((i, n) => n < 100 || !i.resolved)
    state = 'down'
  }
  m.state = state
  m.checks.unshift({ id: ++sequence, at, ms, code, outcome, state })
  const checks = (m.checks = m.checks.slice(0, 60))
  const total = checks.length,
    passed = checks.filter((c) => c.outcome === 'ok').length
  const times = checks
    .filter((c) => c.outcome !== 'timeout')
    .map((c) => c.ms)
    .sort((a, b) => a - b)
  m.summary = {
    total,
    passed,
    rate: passed / total,
    p95: times[Math.ceil(times.length * 0.95) - 1] ?? null,
    start: checks[total - 1].at,
    end: at,
  }
  notify()
}

export async function measure(id: string) {
  const m = rows.find((t) => t.id === id)
  if (!m?.available || m === demo || waiting(id) || running.size >= 2) return
  running.add(id)
  next.set(id, Date.now() + (m === site ? 3000 : 30000))
  notify()
  const start = performance.now()
  const signal = AbortSignal.timeout(m.deadline * 1000)
  let code = null,
    outcome = 'http_error'
  try {
    const res = await fetch(m === site ? './health.json' : targets[id], {
      redirect: 'error',
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal,
    })
    if (!['basic', 'cors'].includes(res.type)) throw Error('Unreadable response')
    code = res.status
    if (code === 200) {
      outcome = 'invalid_payload'
      if (m === site && res.headers.get('content-type')?.includes('application/json')) {
        const body = await res.json()
        if (
          body?.service === 'pulseops' &&
          typeof body.revision === 'string' &&
          body.revision === import.meta.env.VITE_REVISION
        )
          outcome = 'ok'
      } else if (
        m !== site &&
        res.headers.get('content-type')?.includes('text/html') &&
        (await res.text()).trim()
      )
        outcome = 'ok'
    }
  } catch {
    if (m !== site) {
      // A browser policy or network error cannot establish the website's HTTP status.
      m.state = 'unreadable'
      return
    }
    outcome = signal.aborted ? 'timeout' : code === 200 ? 'invalid_payload' : 'connection_error'
  } finally {
    running.delete(id)
    notify()
  }
  record(m, code, outcome, performance.now() - start)
}

const stages = [
  'Ready',
  'Healthy · Baseline',
  'Failing · 1 of 3',
  'Failing · 2 of 3',
  'Down · Incident opened',
  'Down · Same incident',
  'Recovering · 1 of 2',
  'Healthy · Resolved',
]
export let stage = 0
export const progress = () => stages[stage]
export async function simulate() {
  if (running.has('demo')) return
  running.add('demo')
  for (const [i, code] of [200, 503, 503, 503, 503, 200, 200].entries()) {
    stage = i + 1
    record(demo, code, code === 200 ? 'ok' : 'http_error', [34, 125, 154, 169, 183, 97, 41][i])
    if (i < 6) await new Promise((resolve) => setTimeout(resolve, 1050))
  }
  running.delete('demo')
  notify()
}

export function snapshot(path: string) {
  const [route, query] = path.split('?')
  const params = new URLSearchParams(query)
  const offset = Number(params.get('offset') ?? 0)
  const key = params.get('monitor')
  if (route === 'monitors') return structuredClone(rows)
  if (route === 'status')
    return rows.map(({ id, name, state }) => ({ name, state, simulated: id === 'demo' }))
  if (route === 'incidents')
    return structuredClone(
      incidents.filter((i) => !key || i.monitor === key).slice(offset, offset + 11),
    )
  if (route.startsWith('incidents/'))
    return structuredClone(incidents.find((i) => i.id === Number(route.split('/')[1])))
  return rows.find((t) => t.id === route.split('/')[1])?.checks.slice(offset, offset + 11)
}

export const secondsLeft = (id: string) =>
  Math.max(0, Math.ceil(((next.get(id) ?? 0) - Date.now()) / 1000))
export const inProgress = (id: string) => running.has(id)
