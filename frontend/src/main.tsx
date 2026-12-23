import { browserEdition, measure, progress, simulate, stage, waiting } from './browser'
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Bot,
  ChevronDown,
  CircleAlert,
  FlaskConical,
  LayoutGrid,
  Pause,
  Play,
  RefreshCw,
  ScanLine,
  Settings2,
} from 'lucide-react'
import '@fontsource-variable/inter'
import './style.css'
import { Chart } from './Chart'
import { Checks, Detail, Drawer, IncidentList, Pager, Settings } from './Details'
import {
  format,
  stamp,
  label,
  ms,
  request,
  save,
  type Monitor,
  type Incident,
  type Status,
} from './api'

const cloud = import.meta.env.MODE === 'cloud'
function age(at?: string) {
  if (!at) return 'No samples'
  const seconds = Math.max(0, Math.floor((Date.now() - Date.parse(at)) / 1000))
  return (seconds > 90 ? Math.floor(seconds / 60) + ' min' : seconds + 's') + ' ago'
}

type Panel = { type: 'settings' | 'checks'; id: string } | { type: 'incident'; id: number }

const symbols: Record<string, typeof Activity> = {
  demo: FlaskConical,
  visionflow: ScanLine,
  resolveai: Bot,
}

function Badge({ state }: { state: string }) {
  return (
    <span className={'badge ' + state}>
      {state === 'paused' ? <Pause size={12} fill="currentColor" /> : <i />}
      {state === 'pending' ? 'Pending · unknown' : label(state)}
    </span>
  )
}

function MonitorRow({
  m,
  open,
  toggle,
  busy,
}: {
  m: Monitor
  open: (p: Panel) => void
  toggle: () => void
  busy: boolean
}) {
  const [checking, check] = useState(false)
  const [notice, feedback] = useState('')
  async function observe() {
    check(true)
    feedback('')
    try {
      await request('observe/' + m.id, { headers: { 'X-PulseOps': 'observe' } })
      window.dispatchEvent(new Event('pulse-observed'))
    } catch (e) {
      feedback(String(e))
    } finally {
      check(false)
    }
  }
  const Icon = symbols[m.id] || Activity
  const last = m.checks[0],
    s = m.summary
  const history = () => open({ type: 'checks', id: m.id })
  const range = s.start && s.end ? stamp(s.start) + ' – ' + stamp(s.end) : 'No observations'
  return (
    <div className="row">
      <button className="name" onClick={history}>
        <span className={'symbol ' + m.id}>
          <Icon size={21} />
        </span>
        <span>
          <strong>{m.name}</strong>
          <small>
            {cloud
              ? m.id === 'demo'
                ? 'Internal fixture'
                : m.manual
                  ? 'API · Manual'
                  : m.available
                    ? 'Backend health'
                    : 'No target'
              : browserEdition
                ? m.id === 'site'
                  ? 'Website · 30s'
                  : m.id === 'demo'
                    ? 'Simulated'
                    : 'Website · Manual'
                : (m.id === 'demo' ? 'Simulated' : 'Local service') + ' · ' + m.interval + 's'}
          </small>
        </span>
      </button>
      <div>
        <Badge
          state={
            cloud && last && m.enabled && Date.now() - Date.parse(last.at) > m.interval * 3000
              ? 'stale'
              : m.state
          }
        />
      </div>
      <div className="last" data-label="Last check">
        {last ? <time title={stamp(last.at)}>{format(last.at)}</time> : '—'}
        {cloud && <small>{age(last?.at)}</small>}
      </div>
      <div className="latency" data-label="Latency">
        {last ? ms(last.ms) : '—'}
      </div>
      <button className="ratio" title={range} onClick={history} data-label="Success rate">
        {s.rate === null ? (
          'No data'
        ) : (
          <span>
            <b>{(s.rate * 100).toFixed(1)}%</b>
            <small>
              {s.passed} / {s.total} checks
            </small>
          </span>
        )}
      </button>
      <button
        className="history"
        aria-label={'Check history for ' + m.name}
        title={range}
        onClick={history}
      >
        <span className="bars">
          {Array.from({ length: 40 }, (_, i) => {
            const c = m.checks[39 - i]
            return (
              <span
                key={i}
                className={!c ? '' : c.outcome === 'ok' ? 'pass' : 'miss'}
                title={
                  c
                    ? stamp(c.at) +
                      ' · ' +
                      (c.code || '') +
                      ' ' +
                      label(c.outcome) +
                      ' · ' +
                      ms(c.ms)
                    : 'No data'
                }
              />
            )
          })}
        </span>
      </button>
      {cloud ? (
        <div className="controls">
          {m.manual ? (
            <div>
              <button className="action" disabled={checking || !!m.cooldown} onClick={observe}>
                {checking ? '…' : m.cooldown ? Math.ceil(m.cooldown) + 's' : 'Check'}
              </button>
              {notice && <small role="alert">{notice}</small>}
            </div>
          ) : (
            <button className="action" onClick={history}>
              History
            </button>
          )}
        </div>
      ) : browserEdition ? (
        <div className="controls">
          {m.id === 'demo' ? (
            <button className="action" onClick={simulate} disabled={waiting('demo')}>
              Run
            </button>
          ) : m.available ? (
            <button className="action" onClick={() => measure(m.id)} disabled={waiting(m.id)}>
              Check
            </button>
          ) : (
            <span>—</span>
          )}
        </div>
      ) : (
        <div className="controls">
          <button
            className="icon"
            aria-label={(m.enabled ? 'Pause ' : 'Resume ') + m.name}
            title={m.enabled ? 'Pause' : 'Resume'}
            disabled={busy || !m.available}
            onClick={toggle}
          >
            {m.enabled ? <Pause size={16} /> : <Play size={16} />}
          </button>
          <button
            className="icon"
            aria-label={'Settings for ' + m.name}
            title="Monitor settings"
            onClick={() => open({ type: 'settings', id: m.id })}
          >
            <Settings2 size={17} />
          </button>
        </div>
      )}
    </div>
  )
}

function App() {
  const [readonly, setReadonly] = useState(
    browserEdition ? location.hash === '#status' : location.pathname === '/status',
  )
  const [history, show] = useState(location.hash === '#incidents')
  const [monitors, set] = useState<Monitor[]>([])
  const [statuses, status] = useState<Status[]>([])
  const [incidents, list] = useState<Incident[]>([])
  const [updated, tick] = useState(0)
  const [selected, select] = useState(browserEdition ? 'site' : 'demo')
  const [panel, open] = useState<Panel | null>(null)
  const [offset, page] = useState(0)
  const [filter, filterBy] = useState('')
  const [error, fail] = useState('')
  const [actionError, warn] = useState('')
  const [busy, pending] = useState(false)
  const [, clock] = useState(0)
  useEffect(() => {
    if (cloud) {
      const timer = setInterval(() => clock(Date.now()), 1000)
      return () => clearInterval(timer)
    }
  }, [])
  const [nonce, reload] = useState(0)
  const refresh = () => reload((n) => n + 1)
  useEffect(() => {
    function route() {
      if (browserEdition) setReadonly(location.hash === '#status')
      show(location.hash === '#incidents')
      page(0)
      filterBy('')
      open(null)
    }
    window.addEventListener('hashchange', route)
    return () => window.removeEventListener('hashchange', route)
  }, [])
  useEffect(() => {
    if (cloud) {
      window.addEventListener('pulse-observed', refresh)
      return () => window.removeEventListener('pulse-observed', refresh)
    }
    if (!browserEdition) return
    const visibleCheck = () => {
      if (!document.hidden) measure('site')
    }
    const timer = setInterval(visibleCheck, 30000)
    window.addEventListener('pulse-change', refresh)
    visibleCheck()
    return () => {
      clearInterval(timer)
      window.removeEventListener('pulse-change', refresh)
    }
  }, [])
  useEffect(() => {
    let current = true,
      running = false
    async function poll() {
      if (running) return
      running = true
      try {
        if (readonly) {
          const result = await request<Status[]>('status')
          if (current) status(result)
        } else {
          const [rows, issues] = await Promise.all([
            request<Monitor[]>('monitors'),
            request<Incident[]>(
              'incidents?limit=11&offset=' + offset + (filter ? '&monitor=' + filter : ''),
            ),
          ])
          if (current) {
            set(rows)
            list(issues)
          }
        }
        if (current) {
          tick(Date.now())
          fail('')
        }
      } catch (e) {
        if (current) fail('Refresh failed. Showing the last available observations. ' + String(e))
      } finally {
        running = false
      }
    }
    poll()
    // Stop automatic network requests after a short live view, even on sleeping hosts.
    const until = Date.now() + 70000
    const timer = setInterval(
      () => {
        if (!cloud || (!document.hidden && Date.now() < until)) poll()
      },
      browserEdition ? 1000 : cloud ? 5000 : 2500,
    )
    return () => {
      current = false
      clearInterval(timer)
    }
  }, [offset, filter, nonce, readonly])
  const toggle = async (m: Monitor) => {
    pending(true)
    warn('')
    try {
      await save(m.id, { ...m, enabled: !m.enabled })
      refresh()
    } catch (e) {
      warn(String(e))
    } finally {
      pending(false)
    }
  }
  const chart = monitors.find((m) => m.id === selected)
  const target = monitors.find((m) => m.id === panel?.id)
  const active = monitors.filter((m) => m.active).length
  const enabled = monitors.filter((m) => m.enabled).length
  const detail = (id: number) => open({ type: 'incident', id })
  return (
    <>
      <header>
        <div className="wrap">
          <a href={browserEdition ? '#overview' : '/'} className="brand">
            <span>
              <Activity size={24} strokeWidth={2.5} />
            </span>
            PulseOps
          </a>
          {!readonly && (
            <nav>
              <a className={!history ? 'current' : ''} href="#overview">
                <LayoutGrid size={16} />
                Overview
              </a>
              <a className={history ? 'current' : ''} href="#incidents">
                <CircleAlert size={17} />
                Incidents{active > 0 && <b>{active}</b>}
              </a>
            </nav>
          )}
          <a
            className="statusLink"
            href={
              browserEdition ? (readonly ? '#overview' : '#status') : readonly ? '/' : '/status'
            }
          >
            {readonly ? 'Dashboard' : 'Status page'} <ArrowUpRight size={15} />
          </a>
        </div>
      </header>
      <main className={'wrap ' + (readonly ? 'readonly' : '')}>
        <div className="title">
          <div>
            <h1>
              {readonly ? 'Service status' : history ? 'Incident history' : 'Service overview'}
            </h1>
            {!readonly && (
              <p>
                {history
                  ? 'Confirmed outages and recovery events.'
                  : enabled +
                    ' of ' +
                    monitors.length +
                    ' monitors active · ' +
                    active +
                    ' open incident' +
                    (active === 1 ? '' : 's')}
              </p>
            )}
          </div>
          <div className="updated">
            <span className={error ? 'offline' : ''}>
              <i />
              {error ? 'Offline' : updated ? (cloud ? 'Read only' : 'Live') : 'Connecting'}
            </span>
            {browserEdition
              ? 'Browser edition'
              : updated > 0 && 'Updated ' + format(new Date(updated).toISOString())}
            <button
              className="icon"
              aria-label="Refresh now"
              title="Refresh now"
              onClick={browserEdition ? () => measure('site') : refresh}
              disabled={browserEdition && waiting('site')}
            >
              <RefreshCw size={15} />
            </button>
          </div>
        </div>
        {cloud && (
          <div className="drill">
            <div>
              <strong>Server monitoring · FastAPI and SQLite</strong>
              <p>
                Python runs the checks while the server is awake. This view refreshes for one
                minute. Select refresh to resume. A sleeping or stopped host leaves gaps in the
                history.
              </p>
              <p>
                The internal fixture is simulated. Manual checks may time out while a service wakes.
                Retry after a minute. Backend checks require connected services. An ephemeral host
                loses history on sleep or restart. <a href="/assets/notices.txt">Notices</a>
              </p>
            </div>
          </div>
        )}
        {(error || actionError) && <p role="alert">{error || actionError}</p>}
        {browserEdition && !readonly && !history && (
          <section className="drill">
            <div>
              <strong>Simulate an outage</strong>
              <p>Send four simulated failures, then two successes. Only this tab is affected.</p>
            </div>
            <span role="status">{progress()}</span>
            <button
              className="action"
              disabled={waiting('demo')}
              onClick={() => {
                select('demo')
                simulate()
              }}
            >
              <Play size={15} />
              {waiting('demo') ? 'Running…' : stage ? 'Run again' : 'Run simulation'}
            </button>
          </section>
        )}
        {browserEdition && monitors.some((m) => m.state === 'unreadable') && (
          <p role="alert">
            Website response unavailable due to CORS, network error or timeout. No sample counted.
            Earlier results remain visible.
          </p>
        )}
        {readonly ? (
          <div className="panel">
            {statuses.map((t) => (
              <div className="sample" key={t.name}>
                <strong>
                  {t.name}
                  {t.simulated ? ' · Simulated' : ''}
                  {cloud && <small>{age(t.last)}</small>}
                </strong>
                <Badge
                  state={
                    cloud &&
                    t.last &&
                    t.interval &&
                    Date.now() - Date.parse(t.last) > t.interval * 3000
                      ? 'stale'
                      : t.state
                  }
                />
              </div>
            ))}
          </div>
        ) : history ? (
          <section className="panel">
            <div className="panelHead">
              <h2>Incidents</h2>
              <label className="select">
                <select
                  aria-label="Filter incidents"
                  value={filter}
                  onChange={(e) => {
                    filterBy(e.target.value)
                    page(0)
                  }}
                >
                  <option value="">All services</option>
                  {monitors.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
                <ChevronDown size={15} />
              </label>
            </div>
            <IncidentList items={incidents.slice(0, 10)} monitors={monitors} open={detail} />
            <Pager offset={offset} page={page} more={incidents.length > 10} />
          </section>
        ) : (
          <>
            <section className="panel monitors">
              <div className="panelHead">
                <h2>
                  Monitors <em>{monitors.length}</em>
                </h2>
                <div className="key">
                  <span>
                    <i className="pass" />
                    Passed
                  </span>
                  <span>
                    <i className="miss" />
                    Failed
                  </span>
                  <span>
                    <i />
                    No data
                  </span>
                </div>
              </div>
              <div className="row headings">
                <span>Service</span>
                <span>Status</span>
                <span>Last check</span>
                <span>Latency</span>
                <span>Success rate</span>
                <span>Last 40 checks</span>
                <span>Actions</span>
              </div>
              {monitors.map((m) => (
                <MonitorRow key={m.id} m={m} open={open} busy={busy} toggle={() => toggle(m)} />
              ))}
              <div className="note">
                {browserEdition && (
                  <>
                    PulseOps checks its static release every 30 seconds while visible. Other
                    websites require a manual check. Reloading clears this tab’s history. <br />
                  </>
                )}
                Observed check success rate · Up to 60 completed checks per service. Select a
                service for exact times and results.
              </div>
            </section>
            <div className="bottom">
              {chart && <Chart monitors={monitors} monitor={chart} select={select} />}
              <section className="panel recent">
                <div className="panelHead">
                  <h2>Recent incidents</h2>
                  <a href="#incidents">
                    View all <ArrowRight size={15} />
                  </a>
                </div>
                <IncidentList items={incidents.slice(0, 4)} monitors={monitors} open={detail} />
              </section>
            </div>
          </>
        )}
        {browserEdition && (
          <footer className="note">
            Browser edition · This tab only · Website availability and simulated events. Scheduled
            backend checks and persistent history require the local Python or Docker app.{' '}
            <a href="./notices.txt">Notices</a>
          </footer>
        )}
      </main>
      {panel && (
        <Drawer
          title={
            panel.type === 'incident'
              ? 'Incident #' + panel.id
              : panel.type === 'settings'
                ? 'Monitor settings'
                : 'Check history'
          }
          close={() => open(null)}
        >
          {panel.type === 'incident' ? (
            <Detail id={panel.id} updated={updated} />
          ) : (
            target &&
            (panel.type === 'settings' ? (
              <Settings
                monitor={target}
                done={() => {
                  open(null)
                  refresh()
                }}
              />
            ) : (
              <Checks m={target} updated={updated} />
            ))
          )}
        </Drawer>
      )}
    </>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
