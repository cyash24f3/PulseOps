import {
  browserEdition,
  measure,
  progress,
  simulate,
  stage,
  waiting,
  inProgress,
  secondsLeft,
} from './browser'
import { useEffect, useState, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Activity,
  CircleHelp,
  ArrowRight,
  ChevronDown,
  CircleAlert,
  Globe,
  Info,
  LayoutDashboard,
  PanelLeft,
  Play,
  RefreshCw,
  Search,
  Server,
  Terminal,
  Radio,
  X,
  Clock3,
} from 'lucide-react'
import '@fontsource-variable/inter'
import '@fontsource/ibm-plex-mono/latin-500.css'
import './style.css'
import { Chart } from './Chart'
import { Checks, Detail, Drawer, IncidentList, Pager, Settings } from './Details'
import {
  About,
  Badge,
  HelpButton,
  Legend,
  MonitorRow,
  Stream,
  type Controls,
  type Panel,
} from './Console'
import {
  format,
  label,
  request,
  save,
  type Monitor,
  type Incident,
  type Sample,
  type Status,
} from './api'
import {
  age,
  cloud,
  drill,
  manual,
  signal,
  state,
  source,
  description,
  elapsed,
  result,
  response,
} from './monitor'

const statusPath = browserEdition ? '#status' : '/status'
const edition = browserEdition ? 'Browser edition' : cloud ? 'Server edition' : 'Local edition'
const route = () =>
  location.pathname === '/status' || (browserEdition && location.hash === '#status')
    ? 'status'
    : ['#incidents', '#monitors'].includes(location.hash)
      ? location.hash.slice(1)
      : 'overview'
const nav = [
  ['overview', 'Overview', LayoutDashboard],
  ['monitors', 'Monitors', Activity],
  ['incidents', 'Incidents', CircleAlert],
  ['status', 'Status page', Radio],
] as const
const names: Record<string, string> = {
  overview: 'Service overview',
  monitors: 'Monitors',
  incidents: 'Incident history',
  status: 'Service status',
}
function App() {
  const [view, navigate] = useState(route)
  const readonly = view === 'status',
    history = view === 'incidents',
    overview = view === 'overview'
  const [rows, set] = useState<Monitor[]>([])
  const [statuses, status] = useState<Status[]>([])
  const [incidents, list] = useState<Incident[]>([])
  const [updated, tick] = useState(0)
  const [now, clock] = useState(Date.now)
  const [selected, select] = useState(browserEdition ? 'site' : 'demo')
  const [panel, open] = useState<Panel | null>(null)
  const [offset, page] = useState(0)
  const [filter, filterBy] = useState('')
  const [query, search] = useState('')
  const [error, fail] = useState('')
  const [notice, warn] = useState<Record<string, string>>({})
  const [running, run] = useState<string[]>([])
  const [busy, pending] = useState(false)
  const [nonce, reload] = useState(0)
  const [compact, collapse] = useState(false)
  const [info, explain] = useState(false)
  const [refreshing, working] = useState(false)
  const [until, limit] = useState(0)
  const refresh = () => reload((n) => n + 1)
  const refreshingRef = useRef(false)
  useEffect(() => {
    const timer = setInterval(() => clock(Date.now()), 1000)
    function change() {
      navigate(route())
      page(0)
      filterBy('')
      search('')
      open(null)
      explain(false)
    }
    window.addEventListener('hashchange', change)
    return () => {
      clearInterval(timer)
      window.removeEventListener('hashchange', change)
    }
  }, [])
  useEffect(() => {
    if (!browserEdition) return
    function check() {
      if (!document.hidden) measure('site')
    }
    const timer = setInterval(check, 30000)
    window.addEventListener('pulse-change', refresh)
    check()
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
          const [result, meta] = await Promise.all([
            request<Status[]>('status'),
            cloud ? Promise.resolve([]) : request<Monitor[]>('monitors'),
          ])
          if (current) {
            status(result)
            if (!cloud) set(meta)
          }
        } else {
          const [result, issues] = await Promise.all([
            request<Monitor[]>('monitors'),
            request<Incident[]>(
              'incidents?limit=11&offset=' +
                offset +
                (history && filter ? '&monitor=' + filter : ''),
            ),
          ])
          if (current) {
            set(result)
            list(issues)
          }
        }
        if (current) {
          tick(Date.now())
          clock(Date.now())
          fail('')
        }
      } catch {
        if (current) fail('Unable to refresh. The host may be waking up. Retry in a minute.')
      } finally {
        running = false
        if (current) {
          working(false)
          refreshingRef.current = false
        }
      }
    }
    poll()
    const end = Date.now() + 70000
    limit(end)
    const timer = setInterval(
      () => {
        if (!cloud || (!document.hidden && Date.now() < end)) poll()
      },
      browserEdition ? 1000 : cloud ? 5000 : 2500,
    )
    return () => {
      current = false
      clearInterval(timer)
    }
  }, [offset, history ? filter : '', nonce, readonly])
  const notices = useRef<Record<string, number>>({})
  useEffect(() => () => Object.values(notices.current).forEach(clearTimeout), [])
  function feedback(key: string, value: string) {
    clearTimeout(notices.current[key])
    warn((prev) => ({ ...prev, [key]: value }))
    if (value)
      notices.current[key] = window.setTimeout(
        () => warn((prev) => ({ ...prev, [key]: '' })),
        15000,
      )
  }
  async function toggle(m: Monitor) {
    pending(true)
    try {
      await save(m.id, { ...m, enabled: !m.enabled })
      refresh()
      feedback(m.id, '')
    } catch (e) {
      feedback(m.id, String(e))
    } finally {
      pending(false)
    }
  }
  const remaining = (m: Monitor) =>
    browserEdition
      ? secondsLeft(m.id)
      : Math.max(0, Math.ceil((m.cooldown || 0) - Math.max(0, now - updated) / 1000))
  const checking = (m: Monitor) => (browserEdition ? inProgress(m.id) : running.includes(m.id))
  async function observe(m: Monitor) {
    if (checking(m) || remaining(m) || m.state === 'paused') return
    feedback(m.id, '')
    if (browserEdition) {
      if (!drill(m) && rows.filter(checking).length >= 2) {
        feedback(m.id, 'Two checks are in progress. Retry when one finishes.')
        return
      }
      if (drill(m)) {
        select(m.id)
        await simulate()
      } else await measure(m.id)
      return
    }
    run((r) => [...r, m.id])
    try {
      const s = await request<Sample>('observe/' + m.id, { headers: { 'X-PulseOps': 'observe' } })
      const cold =
        ['timeout', 'connection_error'].includes(s.outcome) || [502, 503, 504].includes(s.code || 0)
      if (s.outcome !== 'ok')
        feedback(
          m.id,
          result(s) +
            (response(s) ? ' · ' + elapsed(s.ms) : '') +
            (cold ? ' — The host may be waking up. Retry after the cooldown.' : ''),
        )
    } catch (e) {
      feedback(
        m.id,
        String(e).includes('once per minute')
          ? 'Recently checked. Wait for the cooldown.'
          : 'Check interrupted. The host may be waking up. Retry in a minute.',
      )
    } finally {
      refresh()
      run((r) => r.filter((k) => k !== m.id))
    }
  }
  const c: Controls = { now, busy, open, toggle, observe, pending: checking, remaining }
  const manualRows = rows.filter(manual)
  const ready = manualRows.filter((m) => !remaining(m) && !checking(m) && m.state !== 'paused')
  const summary = rows.reduce<Record<string, number>>((acc, m) => {
    const s = state(m, now)
    acc[s] = (acc[s] || 0) + 1
    return acc
  }, {})
  const active = rows.filter((m) => m.active).length
  const detail = (id: number) => open({ type: 'incident', id })
  const target = rows.find((m) => m.id === panel?.id)
  const chart = rows.find((m) => m.id === selected) ?? rows[0]
  const visible = rows.filter(
    (m) =>
      (!filter || filter === state(m, now)) &&
      m.name.toLowerCase().includes(query.toLowerCase().trim()),
  )
  const guide = () => {
    open({ type: 'help' })
  }
  const link = (key: string) =>
    key === 'status' ? statusPath : (readonly && !browserEdition ? '/' : '') + '#' + key
  const EditionIcon = browserEdition ? Globe : cloud ? Server : Terminal
  const idle = cloud && updated > 0 && now >= until
  const messages = rows.flatMap((m) => {
    const message = m.state === 'unreadable' ? description(m, now) : notice[m.id]
    return message ? [{ m, message }] : []
  })
  return (
    <div className={'shell ' + (compact ? 'compact ' : '')}>
      <aside>
        <a className="brand" href={link('overview')} aria-label="PulseOps">
          <svg viewBox="0 0 32 32" width="32" height="32" fill="none" aria-hidden="true">
            <path
              d="M3 14v5m6-10v15m7-21v26m7-21v14m6-9v5"
              stroke="currentColor"
              strokeWidth="3.6"
              strokeLinecap="round"
            />
          </svg>
          <strong>PulseOps</strong>
        </a>
        <nav aria-label="Workspace">
          <h4>Workspace</h4>
          {nav.map(([key, title, Icon]) => (
            <a
              key={key}
              href={link(key)}
              title={title}
              aria-label={readonly && key === 'overview' ? 'Dashboard' : title}
              aria-current={key === view ? 'page' : undefined}
            >
              <Icon size={17} />
              <span>{readonly && key === 'overview' ? 'Dashboard' : title}</span>
              {key === 'incidents' && !!active && !readonly && <b>{active}</b>}
            </a>
          ))}
        </nav>
        {!readonly && !!rows.length && (
          <div className="quick">
            <h4>Services</h4>
            {rows.map((m) => (
              <button
                key={m.id}
                onClick={() => {
                  open({ type: 'checks', id: m.id })
                }}
              >
                <i className={'dot ' + signal(state(m, now))} />
                {m.name}
              </button>
            ))}
          </div>
        )}
        <div className={cloud ? 'bottomnav server' : 'bottomnav'}>
          <button onClick={guide} title="Monitoring guide">
            <CircleHelp size={17} />
            <span>Monitoring guide</span>
          </button>
          <div className="edition" title={edition}>
            <EditionIcon size={18} />
            <div>
              <span>{edition}</span>
              <small>
                {cloud ? 'Read only' : browserEdition ? 'This tab only' : 'Local controls'}
              </small>
            </div>
          </div>
        </div>
      </aside>
      <div className="workspace">
        <header>
          <button
            className="icon desktop"
            aria-label="Toggle sidebar"
            onClick={() => collapse(!compact)}
          >
            <PanelLeft size={17} />
          </button>

          <span className="crumb">
            <span>PulseOps</span>
            <span>/</span>
            {nav.find((n) => n[0] === view)?.[1]}
          </span>
          <div className="updated">
            <span>
              <span className="updateLabel">
                {error
                  ? 'Offline'
                  : idle
                    ? 'Refresh paused'
                    : !updated
                      ? 'Connecting'
                      : browserEdition
                        ? 'Browser edition'
                        : 'Updated'}
              </span>{' '}
              {!browserEdition && !idle && !!updated && !error && (
                <time>{format(new Date(updated).toISOString())}</time>
              )}
            </span>
            <button
              className="icon"
              title={idle ? 'Resume live updates' : 'Refresh now'}
              aria-label="Refresh now"
              disabled={refreshing || (browserEdition && waiting('site'))}
              onClick={() => {
                if (refreshingRef.current) return
                refreshingRef.current = true
                working(true)
                if (browserEdition) measure('site')
                refresh()
              }}
            >
              <RefreshCw size={15} className={refreshing ? 'spin' : ''} />
            </button>
            <HelpButton onClick={guide} />
          </div>
        </header>
        <main>
          <div className="title">
            <div>
              <div className="headline">
                <h1>{names[view]}</h1>
                <button
                  className="icon"
                  aria-label="About monitoring"
                  title="About monitoring"
                  aria-expanded={info}
                  onClick={() => explain(!info)}
                >
                  <Info size={16} />
                </button>
              </div>
              {!readonly && !history && !!updated && (
                <div className="summary">
                  {Object.entries(summary).map(([s, n]) => (
                    <span key={s}>
                      <i className={'dot ' + signal(s)} />
                      {n} {label(s).toLowerCase()}
                    </span>
                  ))}
                  <a href={link('incidents')}>
                    <CircleAlert size={14} />
                    {active} open incident{active === 1 ? '' : 's'}
                  </a>
                </div>
              )}
            </div>
            {!readonly &&
              !history &&
              (browserEdition ? (
                <button
                  className="primary"
                  disabled={waiting('demo')}
                  onClick={() => {
                    select('demo')
                    simulate()
                  }}
                >
                  <Play size={14} />
                  {waiting('demo') ? 'Running…' : 'Run simulation'}
                </button>
              ) : cloud && manualRows.length > 0 ? (
                <button
                  className="primary"
                  disabled={!ready.length || !!running.length}
                  title={
                    ready.length
                      ? 'Check ' + ready.map((m) => m.name).join(' and ')
                      : 'Wait until a manual check becomes available'
                  }
                  onClick={() => ready.forEach(observe)}
                >
                  <Play size={14} />
                  {running.length
                    ? 'Checking…'
                    : ready.length
                      ? 'Check APIs'
                      : manualRows.every((m) => m.state === 'paused')
                        ? 'Paused'
                        : 'On cooldown'}
                </button>
              ) : null)}
          </div>
          {info && (
            <section className="panel info">
              <About />
            </section>
          )}
          {error && (
            <div className="notice" role="alert">
              {error}
            </div>
          )}
          {idle && (
            <div className="notice">
              <Clock3 size={15} />
              Automatic refresh paused. <button onClick={refresh}>Resume updates</button>
            </div>
          )}
          {!readonly && !history && (
            <div aria-live="polite">
              {browserEdition && !!stage && (
                <div className="notice">
                  Simulation · {inProgress('demo') ? progress() : 'Incident resolved'}
                  <button onClick={() => open({ type: 'checks', id: 'demo' })}>View checks</button>
                </div>
              )}
              {messages.map(({ m, message }) => (
                <div className="notice" key={m.id}>
                  <strong>{m.name}</strong> {message}
                  {!checking(m) && m.state !== 'unreadable' && (
                    <button
                      className="icon"
                      aria-label={'Dismiss ' + m.name}
                      onClick={() => feedback(m.id, '')}
                    >
                      <X size={15} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
          {!updated && !error ? (
            <div className="empty">Loading observations…</div>
          ) : readonly ? (
            <section className="panel statuspage">
              {statuses.map((s) => {
                const m = rows.find((t) => t.name === s.name)
                const when = cloud ? s.last : m?.checks[0]?.at
                const stale =
                  when &&
                  s.interval &&
                  (!Number.isFinite(Date.parse(when)) || now - Date.parse(when) > s.interval * 3000)
                const status =
                  !cloud && m
                    ? state(m, now)
                    : s.state === 'ready'
                      ? 'unchecked'
                      : s.state === 'paused'
                        ? 'paused'
                        : stale
                          ? 'stale'
                          : s.state
                return (
                  <div key={s.name} className="sample">
                    <span>
                      <strong>{s.name}</strong>
                      <small>
                        {s.simulated
                          ? 'Simulated'
                          : m && !cloud
                            ? source(m)
                            : s.interval === 60
                              ? 'Manual API'
                              : 'Scheduled'}{' '}
                        · {when ? age(when, now) : 'No checks yet'}
                      </small>
                    </span>
                    <Badge status={status} />
                  </div>
                )
              })}
            </section>
          ) : history ? (
            <section className="panel incidents">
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
                    {rows.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={14} />
                </label>
              </div>
              <IncidentList items={incidents.slice(0, 10)} monitors={rows} open={detail} />
              <Pager offset={offset} page={page} more={incidents.length > 10} />
            </section>
          ) : (
            <>
              <section className="panel monitors">
                <div className="panelHead">
                  <h2>
                    Monitors <em>{visible.length}</em>
                  </h2>
                  {overview ? (
                    <Legend />
                  ) : (
                    <div className="filter">
                      <label>
                        <Search size={14} />
                        <input
                          type="search"
                          placeholder="Find monitor"
                          aria-label="Find monitor"
                          value={query}
                          onChange={(e) => search(e.target.value)}
                        />
                      </label>
                      <label className="select">
                        <select
                          aria-label="Filter by status"
                          value={filter}
                          onChange={(e) => filterBy(e.target.value)}
                        >
                          <option value="">All states</option>
                          {Array.from(new Set([...Object.keys(summary), filter]))
                            .filter(Boolean)
                            .map((s) => (
                              <option key={s} value={s}>
                                {label(s)}
                              </option>
                            ))}
                        </select>
                        <ChevronDown size={14} />
                      </label>
                    </div>
                  )}
                </div>
                <div role="table" aria-label="Service monitors">
                  <div className="headings" role="row">
                    {[
                      'Service',
                      'Status',
                      'Latency',
                      'Pass rate',
                      'Last 32 checks',
                      'Last check',
                      'Actions',
                    ].map((t) => (
                      <span role="columnheader" key={t}>
                        {t}
                      </span>
                    ))}
                  </div>
                  {visible.map((m) => (
                    <MonitorRow key={m.id} m={m} c={c} />
                  ))}
                </div>
                {!visible.length && !!updated && <p className="empty">No matching monitors</p>}
                {!!manualRows.length && (
                  <div className="note" role="status">
                    <Info size={14} />
                    <span>
                      {running.length
                        ? 'Checking ' +
                          rows
                            .filter(checking)
                            .map((m) => m.name)
                            .join(' and ') +
                          '… A sleeping host may exceed the 4s deadline.'
                        : cloud
                          ? 'API checks run on demand. If a service is waking up, retry after 60s.'
                          : 'Check other websites on demand. Reloading clears this tab’s history.'}
                    </span>
                  </div>
                )}
              </section>
              {overview && (
                <div className="lower">
                  {chart && <Chart monitors={rows} monitor={chart} select={select} now={now} />}
                  <div className="panel activity">
                    <section className="recent">
                      <div className="panelHead">
                        <h2>Recent incidents</h2>
                        <a href="#incidents">
                          View all <ArrowRight size={14} />
                        </a>
                      </div>
                      <IncidentList items={incidents.slice(0, 3)} monitors={rows} open={detail} />
                    </section>
                    {incidents.length < 2 && <Stream rows={rows} open={open} />}
                  </div>
                </div>
              )}
            </>
          )}
        </main>
      </div>
      {panel && (
        <Drawer
          title={
            panel.type === 'incident'
              ? 'Incident #' + panel.id
              : panel.type === 'help'
                ? 'Monitoring guide'
                : panel.type === 'settings'
                  ? 'Monitor settings'
                  : 'Service details'
          }
          close={() => open(null)}
        >
          {panel.type === 'incident' ? (
            <Detail id={panel.id} updated={updated} monitors={rows} sync={refresh} />
          ) : panel.type === 'help' ? (
            <About />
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
              <Checks
                m={target}
                updated={updated}
                c={c}
                message={messages.find((v) => v.m.id === target.id)?.message}
              />
            ))
          )}
        </Drawer>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
