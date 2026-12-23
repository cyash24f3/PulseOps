import { Action, Badge, Mark, type Controls } from './Console'
import {
  cloud,
  manual,
  description,
  elapsed,
  metric,
  response,
  signal,
  state,
  source,
} from './monitor'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CheckCircle2, CircleAlert, X, ChevronRight, History } from 'lucide-react'
import {
  duration,
  label,
  stamp,
  request,
  save,
  type Monitor,
  type Incident,
  type Sample,
} from './api'

export function Drawer({
  children,
  close,
  title,
}: {
  children: ReactNode
  close: () => void
  title: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={close}
      aria-label={title}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="inside">
        <div className="panelHead">
          <h2>{title}</h2>
          <button className="icon" aria-label="Close" onClick={close}>
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

export function Settings({ monitor: m, done }: { monitor: Monitor; done: () => void }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        const values = new FormData(e.currentTarget)
        setBusy(true)
        try {
          await save(m.id, {
            enabled: values.has('enabled'),
            interval: Number(values.get('interval')),
            deadline: Number(values.get('deadline')),
            failures: Number(values.get('failures')),
            successes: Number(values.get('successes')),
          })
          done()
        } catch (err) {
          setError(String(err))
          setBusy(false)
        }
      }}
    >
      <h3>{m.name}</h3>
      <p>
        {m.id === 'demo'
          ? 'Simulated dependency. Use make fail, make slow or make healthy in the project terminal.'
          : 'Start this local app and check its health before enabling monitoring.'}
      </p>
      <fieldset disabled={!m.available || busy}>
        <label className="enabled">
          <input type="checkbox" name="enabled" defaultChecked={m.enabled} /> Monitoring enabled
        </label>
        {(
          [
            ['interval', 'Check interval (seconds)', 1, 3600],
            ['deadline', 'Request deadline (seconds)', 0.1, 10],
            ['failures', 'Failures to open', 1, 20],
            ['successes', 'Successes to resolve', 1, 20],
          ] as const
        ).map(([key, title, min, max]) => (
          <label key={key}>
            {title}
            <input
              type="number"
              name={key}
              required
              min={min}
              max={max}
              step={min}
              defaultValue={m[key]}
            />
          </label>
        ))}
        <p>
          Checks run once per interval. Pausing resets confirmation counts and keeps open incidents
          in history.
        </p>
        {error && <p role="alert">{error}</p>}
        <button className="primary" type="submit">
          Save changes
        </button>
      </fieldset>
      {!m.available && <p>Start PulseOps in native mode to use this preset.</p>}
    </form>
  )
}

export function IncidentList({
  items,
  monitors,
  open,
}: {
  items: Incident[]
  monitors: Monitor[]
  open: (i: number) => void
}) {
  return items.length ? (
    <div>
      {items.map((i) => (
        <button key={i.id} className="incident" onClick={() => open(i.id)}>
          <span className={'disk ' + (i.resolved ? 'resolved' : 'down')}>
            {i.resolved ? <CheckCircle2 size={19} /> : <CircleAlert size={19} />}
          </span>
          <span className="issue">
            <strong>
              {monitors.find((m) => m.id === i.monitor)?.name} <em>#{i.id}</em>
            </strong>
            <small>
              {i.reason.startsWith('http_error')
                ? 'HTTP ' + i.reason.split(' ')[1]
                : label(i.reason)}{' '}
              · {stamp(i.detected)}
            </small>
          </span>
          <span className={'result ' + (i.resolved ? 'good' : 'red')}>
            {i.resolved ? 'Resolved' : 'Open'}
            <small>{duration(i.detected, i.resolved)}</small>
          </span>
          <ChevronRight size={16} />
        </button>
      ))}
    </div>
  ) : (
    <div className="empty">
      <History />
      No incidents recorded
    </div>
  )
}

export function Detail({
  id,
  updated,
  monitors,
  sync,
}: {
  sync: () => void
  id: number
  updated: number
  monitors: Monitor[]
}) {
  const [incident, set] = useState<Incident>()
  const reconciled = useRef(false)
  const [error, fail] = useState('')
  useEffect(() => {
    let live = true
    request<Incident>('incidents/' + id)
      .then((r) => {
        if (live) {
          set(r)
          // A recovery can land between the overview read and this detail read.
          if (r.resolved && !reconciled.current && monitors.some((m) => m.active === id)) {
            reconciled.current = true
            sync()
          }
          fail('')
        }
      })
      .catch((e) => fail(e.message))
    return () => {
      live = false
    }
  }, [id, updated])
  return (
    <>
      {error && <p role="alert">{error}</p>}
      {incident && (
        <>
          <div className="detail">
            <div className="itemTitle">
              <h3>{monitors.find((m) => m.id === incident.monitor)?.name}</h3>
              <span className={'result ' + (incident.resolved ? 'good' : 'red')}>
                {incident.resolved ? 'Resolved' : 'Open'}
              </span>
            </div>
            <p>
              {incident.monitor === 'demo' ? 'Simulated · ' : ''}
              {incident.reason.startsWith('http_error ')
                ? 'HTTP ' + incident.reason.split(' ')[1]
                : label(incident.reason)}
            </p>
            <div className="facts">
              <span>
                Observed duration<b>{duration(incident.first_failure, incident.resolved)}</b>
              </span>
              <span>
                Time open<b>{duration(incident.detected, incident.resolved)}</b>
              </span>
            </div>
            <h4>Event timeline</h4>
            <ol>
              {incident.events?.map((event, i) => {
                const messages: Record<string, string> = {
                  first_failure: 'First unsuccessful check',
                  opened: 'Failure threshold reached',
                  recovery_signal: 'First passing check after failure',
                  failed_again: 'Recovery interrupted',
                  resolved: 'Recovery threshold reached',
                  paused: 'Monitoring paused',
                  resumed: 'Monitoring resumed',
                }
                return (
                  <li key={i} className={event.kind}>
                    <b>{label(event.kind)}</b>
                    <time>{stamp(event.at)}</time>
                    <small>{messages[event.kind]}</small>
                  </li>
                )
              })}
            </ol>
            <p>
              Local time. Observed duration starts with the first failed check and includes any
              pauses.
            </p>
          </div>
        </>
      )}
    </>
  )
}

export function Checks({
  m,
  updated,
  c,
  message,
}: {
  m: Monitor
  updated: number
  c: Controls
  message?: string
}) {
  const [offset, page] = useState(0)
  const [rows, set] = useState<Sample[]>([])
  const [error, fail] = useState('')
  useEffect(() => {
    let live = true
    request<Sample[]>('monitors/' + m.id + '/checks?limit=11&offset=' + offset)
      .then((r) => {
        if (live) {
          set(r)
          fail('')
        }
      })
      .catch((e) => fail(e.message))
    return () => {
      live = false
    }
  }, [offset, updated, m.id])
  const stats = metric(m.checks)
  return (
    <div className="detail">
      <div className="itemTitle">
        <Mark m={m} />
        <h3>{m.name}</h3>
        <Badge status={state(m, c.now)} />
      </div>
      <p>{description(m, c.now)}</p>
      <div className="detailActions">
        <span>{source(m)}</span>
        {(!cloud || manual(m)) && <Action m={m} c={c} />}
      </div>
      {message && <p role="status">{message}</p>}
      {m.active && (
        <button className="activeLink" onClick={() => c.open({ type: 'incident', id: m.active! })}>
          Open incident #{m.active} <ChevronRight size={15} />
        </button>
      )}
      <div className="facts">
        <span>
          Passed
          <b>
            {m.summary.passed} / {m.summary.total}
          </b>
        </span>
        <span>
          Median<b>{stats.median === null ? '—' : elapsed(stats.median)}</b>
        </span>
        <span>
          P95<b>{stats.p95 === null ? '—' : elapsed(stats.p95)}</b>
        </span>
      </div>
      <p>
        {m.failures} consecutive failures open an incident. {m.successes} consecutive passes resolve
        it.
      </p>
      <h4>Check history</h4>
      {error && <p role="alert">{error}</p>}
      {!rows.length && <p>No observations yet.</p>}
      {rows.slice(0, 10).map((s) => (
        <div className="sample" key={s.id}>
          <i className={'dot ' + (s.outcome === 'ok' ? 'good' : signal(s.state))} />
          <div>
            <b>
              {s.code} {label(s.outcome)}
            </b>
            <small>
              {stamp(s.at)} · {label(s.state)}
            </small>
          </div>
          <code>{response(s) ? elapsed(s.ms) : '—'}</code>
        </div>
      ))}
      <Pager offset={offset} page={page} more={rows.length > 10} />
    </div>
  )
}

export function Pager({
  offset,
  page,
  more,
}: {
  offset: number
  page: (n: number) => void
  more: boolean
}) {
  return !offset && !more ? null : (
    <div className="pager">
      <button disabled={!offset} onClick={() => page(offset - 10)}>
        Newer
      </button>
      <small>Page {1 + offset / 10}</small>
      <button disabled={!more} onClick={() => page(offset + 10)}>
        Older
      </button>
    </div>
  )
}
