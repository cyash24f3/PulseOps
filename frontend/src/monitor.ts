import { browserEdition } from './browser'
import { label, type Monitor, type Sample } from './api'
export const cloud = import.meta.env.MODE === 'cloud'
export const drill = (m: Monitor) => browserEdition && m.id === 'demo'
export const manual = (m: Monitor) =>
  !!m.manual || (browserEdition && !['site', 'demo'].includes(m.id) && m.available)
export const freshness = (m: Monitor) => 3 * m.interval
export function state(m: Monitor, now: number) {
  if (!m.available) return 'unconfigured'
  if (!m.enabled || m.state === 'paused') return 'paused'
  if (m.state === 'unreadable') return 'unreadable'
  if (!m.checks.length) return drill(m) ? 'ready' : manual(m) ? 'unchecked' : 'pending'
  if (
    !Number.isFinite(Date.parse(m.checks[0].at)) ||
    now - Date.parse(m.checks[0].at) > freshness(m) * 1000
  )
    return 'stale'
  return m.state
}
export function source(m: Monitor) {
  if (!m.available) return 'No target'
  if (drill(m)) return 'Simulation'
  if (manual(m)) return browserEdition ? 'Manual · Website' : 'Manual · API'
  return (
    (m.id === 'demo' ? 'Simulated' : browserEdition ? 'Website' : 'Scheduled') +
    ' · ' +
    m.interval +
    's'
  )
}
export function age(at: string, now: number) {
  const s = Math.max(0, Math.floor((now - Date.parse(at)) / 1000))
  if (s < 60) return s + 's ago'
  if (s < 3600) return Math.floor(s / 60) + 'm ago'
  if (s < 86400) return Math.floor(s / 3600) + 'h ago'
  return Math.floor(s / 86400) + 'd ago'
}
export function description(m: Monitor, now: number) {
  const status = state(m, now)
  if (status === 'unconfigured') return 'No target configured for this deployment.'
  if (status === 'paused') return 'Monitoring is paused. Previous observations are retained.'
  if (drill(m)) return 'Simulated HTTP outcomes and timings in this tab. No real outage.'
  if (status === 'unreadable')
    return 'The browser could not read this site. A timeout, network issue or browser policy may be responsible. No sample was added.'
  if (manual(m))
    return (
      (browserEdition ? 'This tab checks the website' : 'PulseOps checks the API') +
      ' only on request. Results become stale after ' +
      freshness(m) +
      ' seconds.'
    )
  return (
    (m.id === 'demo' ? 'Simulated dependency' : 'Scheduled check') +
    ' every ' +
    m.interval +
    ' seconds' +
    (browserEdition ? ' while this tab is visible.' : cloud ? ' while the host is awake.' : '.')
  )
}
export const signal = (s: string) =>
  s === 'healthy'
    ? 'good'
    : s === 'down'
      ? 'bad'
      : ['stale', 'unreadable', 'failing', 'recovering'].includes(s)
        ? 'warn'
        : 'neutral'
export const elapsed = (v: number) => v.toFixed(v < 10 ? 2 : 1) + ' ms'
export const response = (s: Sample) =>
  s.code !== null && s.outcome !== 'timeout' && Number.isFinite(s.ms)
export const result = (s: Sample) =>
  s.outcome === 'ok'
    ? 'HTTP ' + s.code
    : s.outcome === 'http_error' && s.code
      ? 'HTTP ' + s.code
      : label(s.outcome)
export function metric(rows: Sample[]) {
  const a = rows
      .filter(response)
      .map((v) => v.ms)
      .sort((x, y) => x - y),
    n = a.length
  return {
    median: n >= 2 ? (a[Math.floor((n - 1) / 2)] + a[Math.floor(n / 2)]) / 2 : null,
    p95: n >= 20 ? a[Math.ceil(0.95 * n) - 1] : null,
  }
}
