import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bot,
  Check,
  ChevronRight,
  CircleHelp,
  Clock3,
  FlaskConical,
  Globe,
  History,
  LoaderCircle,
  Pause,
  Play,
  ScanLine,
  Settings2,
  X,
} from 'lucide-react'
import { useState } from 'react'
import { format, stamp, label, type Monitor } from './api'
import { browserEdition } from './browser'
import {
  age,
  cloud,
  description,
  drill,
  elapsed,
  manual,
  response,
  result,
  signal,
  source,
  state,
} from './monitor'
import { Spark } from './Chart'

export type Panel =
  | { type: 'checks' | 'settings'; id: string }
  | { type: 'incident'; id: number }
  | { type: 'help'; id?: never }
export type Controls = {
  now: number
  busy: boolean
  open: (p: Panel) => void
  toggle: (m: Monitor) => void
  observe: (m: Monitor) => void
  pending: (m: Monitor) => boolean
  remaining: (m: Monitor) => number
}
export function Badge({ status }: { status: string }) {
  const Icon =
    status === 'healthy'
      ? Check
      : status === 'down'
        ? X
        : status === 'paused'
          ? Pause
          : status === 'stale'
            ? Clock3
            : signal(status) === 'warn'
              ? AlertTriangle
              : null
  return (
    <span className={'badge ' + signal(status)}>
      {Icon ? <Icon size={13} strokeWidth={2.4} /> : <i />}
      {label(status)}
    </span>
  )
}
export function Mark({ m }: { m: Monitor }) {
  const Icon =
    (
      { site: Globe, demo: FlaskConical, visionflow: ScanLine, resolveai: Bot } as Record<
        string,
        typeof Activity
      >
    )[m.id] || Activity
  return (
    <span className={'symbol ' + m.id}>
      <Icon size={18} strokeWidth={1.8} />
    </span>
  )
}
export function Action({ m, c }: { m: Monitor; c: Controls }) {
  const remaining = c.remaining(m)
  const loading = c.pending(m)
  if (!cloud && !browserEdition)
    return (
      <div className="controls">
        <button
          className="icon"
          aria-label={(m.enabled ? 'Pause ' : 'Resume ') + m.name}
          title={m.enabled ? 'Pause' : 'Resume'}
          onClick={() => c.toggle(m)}
          disabled={!m.available || c.busy}
        >
          {m.enabled ? <Pause size={15} /> : <Play size={15} />}
        </button>
        <button
          className="icon"
          title="Monitor settings"
          aria-label={'Settings for ' + m.name}
          onClick={() => c.open({ type: 'settings', id: m.id })}
        >
          <Settings2 size={16} />
        </button>
      </div>
    )
  if (!m.available) return <span>—</span>
  if (cloud && !manual(m))
    return (
      <button className="action" onClick={() => c.open({ type: 'checks', id: m.id })}>
        <History size={14} />
        History
      </button>
    )
  return (
    <button
      className="action"
      aria-live="polite"
      disabled={loading || remaining > 0 || m.state === 'paused'}
      onClick={() => c.observe(m)}
      title={
        loading
          ? 'Waiting for a response'
          : remaining
            ? 'Check available in ' + remaining + ' seconds'
            : drill(m)
              ? 'Simulate an incident'
              : 'Check ' + m.name
      }
    >
      {loading ? (
        <LoaderCircle className="spin" size={14} />
      ) : remaining ? (
        <Clock3 size={14} />
      ) : (
        <Play size={12} strokeWidth={2.3} />
      )}
      {loading
        ? drill(m)
          ? 'Running'
          : 'Checking'
        : remaining
          ? remaining + 's'
          : drill(m)
            ? 'Run'
            : 'Check'}
    </button>
  )
}
function Strip({ m, open }: { m: Monitor; open: () => void }) {
  const [position, set] = useState<number | null>(null)
  const hover = position === null ? null : m.checks[position]
  return (
    <button
      className="history"
      aria-label={'Check history for ' + m.name}
      onClick={open}
      onMouseLeave={() => set(null)}
    >
      <span className="bars">
        {Array.from({ length: 32 }, (_, n) => {
          const s = m.checks[31 - n]
          return (
            <span
              key={n}
              onMouseEnter={() => set(31 - n)}
              className={
                !s ? 'blank' : s.outcome === 'ok' ? 'pass' : s.state === 'down' ? 'miss' : 'warning'
              }
            />
          )
        })}
      </span>
      {hover && (
        <span className="barhint">
          {format(hover.at)} · {result(hover)}
          {response(hover) ? ' · ' + elapsed(hover.ms) : ''}
        </span>
      )}
    </button>
  )
}
export function MonitorRow({ m, c }: { m: Monitor; c: Controls }) {
  const last = m.checks[0],
    s = m.summary,
    status = state(m, c.now)
  const history = () => c.open({ type: 'checks', id: m.id })
  return (
    <div className="row" role="row">
      <div role="cell" className="identity">
        <button className="name" onClick={history}>
          <Mark m={m} />
          <span>
            <strong>{m.name}</strong>
            <small>{source(m)}</small>
          </span>
        </button>
      </div>
      <div role="cell" className="status" title={description(m, c.now)}>
        <Badge status={status} />
      </div>
      <div role="cell" className={'latency ' + signal(status)}>
        <span>
          {last && response(last)
            ? elapsed(last.ms)
            : last?.outcome === 'timeout'
              ? 'Timeout'
              : '—'}
        </span>
        <Spark m={m} />
      </div>
      <div role="cell" className="rate">
        <button className="ratio" onClick={history} title="Passed checks in the loaded history">
          {s.rate === null ? (
            'No data'
          ) : (
            <>
              <b>{(s.rate * 100).toFixed(1)}%</b>
              <small>
                {s.passed} / {s.total} checks
              </small>
            </>
          )}
        </button>
      </div>
      <div role="cell" className="strip">
        <Strip m={m} open={history} />
      </div>
      <div role="cell" className="last">
        {last ? (
          <time title={stamp(last.at)}>{age(last.at, c.now)}</time>
        ) : manual(m) ? (
          'Not checked'
        ) : drill(m) ? (
          'Not run'
        ) : (
          '—'
        )}
      </div>
      <div role="cell" className="actions">
        <Action m={m} c={c} />
        <button className="icon more" aria-label={'Details for ' + m.name} onClick={history}>
          <ChevronRight size={16} />
        </button>
      </div>
    </div>
  )
}
export function Stream({ rows, open }: { rows: Monitor[]; open: Controls['open'] }) {
  const samples = rows
    .flatMap((m) => m.checks.slice(0, 3).map((s) => ({ m, s })))
    .sort((a, b) => Date.parse(b.s.at) - Date.parse(a.s.at))
    .slice(0, 3)
  return (
    <section className="stream">
      <div className="panelHead">
        <h2>Latest checks</h2>
      </div>
      {samples.map(({ m, s }) => (
        <button key={m.id + '-' + s.id} onClick={() => open({ type: 'checks', id: m.id })}>
          <i className={'dot ' + (s.outcome === 'ok' ? 'good' : signal(s.state))} />
          <span>{m.name}</span>
          <code>{s.code ? 'HTTP ' + s.code : label(s.outcome)}</code>
          <time>{format(s.at)}</time>
        </button>
      ))}
      {!samples.length && <p>No checks recorded</p>}
    </section>
  )
}
export function About() {
  return (
    <div className="guide">
      <h3>{browserEdition ? 'Browser edition' : cloud ? 'Server edition' : 'Local edition'}</h3>
      {browserEdition ? (
        <p>
          This tab checks the PulseOps release every 30 seconds while visible. Manual checks read
          the other websites. The outage drill uses simulated results and timings. Reloading clears
          this history.
        </p>
      ) : cloud ? (
        <p>
          FastAPI checks the simulated fixture while the server is awake. This read-only view
          refreshes for about a minute. Refresh to resume. Sleep, restarts or deployments can clear
          the SQLite history.
        </p>
      ) : (
        <p>
          The Python scheduler checks enabled services even with the dashboard closed. Pause a
          monitor or edit its thresholds using the row controls.
        </p>
      )}
      {cloud && (
        <>
          <h3>Manual API checks</h3>
          <p>
            Each check verifies service identity and health. Sleeping services can take a minute to
            wake. A four-second timeout counts as a failed check. Try again after the 60-second
            cooldown.
          </p>
        </>
      )}
      <h3>Reading the signals</h3>
      <p>
        Unchecked means no saved result. Stale means the latest check is older than three intervals.
        Manual checks use the cooldown as their interval. Open incidents remain open until recovery
        is confirmed.
      </p>
      <p>
        The strip shows up to 32 checks, oldest first. Grey slots are empty. Amber marks an initial
        failure and red a confirmed failure. Pass rates use up to 60 observations and exclude
        missing checks.
      </p>
      <h3>Response time</h3>
      <p>
        All shows the loaded checks. Median needs two timed HTTP responses and p95 needs twenty.
        Timeouts and connection errors are excluded. Point to the graph or use the left and right
        arrow keys. Times are local.
      </p>
      {(cloud || browserEdition) && (
        <a className="link" href={browserEdition ? './notices.txt' : '/assets/notices.txt'}>
          Open-source notices <ArrowRight size={14} />
        </a>
      )}
    </div>
  )
}
export function Legend() {
  return (
    <div className="key">
      <span>
        <i className="pass" />
        Passed
      </span>
      <span>
        <i className="warning" />
        Warning
      </span>
      <span>
        <i className="miss" />
        Down
      </span>
      <span>
        <i className="blank" />
        No data
      </span>
    </div>
  )
}
export function HelpButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      className="icon"
      aria-label="Monitoring guide"
      title="Monitoring guide"
      onClick={onClick}
    >
      <CircleHelp size={18} />
    </button>
  )
}
