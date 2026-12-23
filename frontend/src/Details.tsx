import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CheckCircle2, CircleAlert, X, ChevronRight, History } from 'lucide-react'
import {
  duration,
  label,
  stamp,
  ms,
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
      No incidents recorded<small>Confirmed outages will appear here.</small>
    </div>
  )
}

export function Detail({ id, updated }: { id: number; updated: number }) {
  const [incident, set] = useState<Incident>()
  const [error, fail] = useState('')
  useEffect(() => {
    let live = true
    request<Incident>('incidents/' + id)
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
  }, [id, updated])
  return (
    <>
      {error && <p role="alert">{error}</p>}
      {incident && (
        <>
          <h3>
            {label(incident.reason)} · {incident.resolved ? 'Resolved' : 'Open'}
          </h3>
          <p>
            Observed for <b>{duration(incident.first_failure, incident.resolved)}</b> from first
            failure. Incident open for <b>{duration(incident.detected, incident.resolved)}</b> from
            detection.
          </p>
          <ol>
            {incident.events?.map((event, i) => (
              <li key={i}>
                <b>{label(event.kind)}</b>
                <small>{stamp(event.at)}</small>
              </li>
            ))}
          </ol>
          <p>
            All times are local. The outage may have started or ended between observations.
            Durations include any pauses.
          </p>
        </>
      )}
    </>
  )
}

export function Checks({ m, updated }: { m: Monitor; updated: number }) {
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
  return (
    <>
      <h3>{m.name}</h3>
      <p>
        Observed check success rate · {m.summary.passed} of {m.summary.total} completed checks
        {m.summary.start && m.summary.end
          ? ' from ' + stamp(m.summary.start) + ' to ' + stamp(m.summary.end)
          : ''}
        . Missing checks and pauses add no samples.
      </p>
      {error && <p role="alert">{error}</p>}
      {!rows.length && <p>No observations yet.</p>}
      {rows.slice(0, 10).map((c) => (
        <div className="sample" key={c.id}>
          <div>
            <b>
              {c.code} {label(c.outcome)}
            </b>
            <small>
              {stamp(c.at)} · {label(c.state)}
            </small>
          </div>
          {ms(c.ms)}
        </div>
      ))}
      <Pager offset={offset} page={page} more={rows.length > 10} />
    </>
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
  return (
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
