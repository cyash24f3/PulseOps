import { useId, useState, useRef } from 'react'
import { ChevronDown, Timer } from 'lucide-react'
import { format, stamp, type Monitor, type Sample } from './api'
import { drill, elapsed, metric, response, result, signal, state } from './monitor'

function segments(data: Sample[], gap: number) {
  const lines: Sample[][] = []
  let prev: Sample | undefined
  for (const s of data) {
    if (!response(s)) {
      prev = undefined
      continue
    }
    if (!prev || Date.parse(s.at) - Date.parse(prev.at) > gap) lines.push([])
    lines.at(-1)!.push(s)
    prev = s
  }
  return lines
}
function cadence(m: Monitor) {
  return (drill(m) ? 3 : m.interval * (m.manual ? 3 : 1.6)) * 1000
}
export function Spark({ m }: { m: Monitor }) {
  const data = m.checks.slice(0, 32).reverse(),
    values = data.filter(response).map((s) => s.ms)
  if (values.length < 3) return null
  const lo = Math.min(...values),
    range = Math.max(...values) - lo
  const x = (s: Sample) => 2 + (data.indexOf(s) * 76) / (data.length - 1)
  const y = (s: Sample) => (range ? 23 - ((s.ms - lo) * 20) / range : 13)
  return (
    <svg className="spark" viewBox="0 0 80 26" aria-hidden="true">
      {segments(data, cadence(m)).map((line) =>
        line.length === 1 ? (
          <circle key={line[0].id} cx={x(line[0])} cy={y(line[0])} r="1.8" />
        ) : (
          <polyline key={line[0].id} points={line.map((s) => x(s) + ',' + y(s)).join(' ')} />
        ),
      )}
    </svg>
  )
}
export function Chart({
  monitors,
  monitor: m,
  select,
  now,
}: {
  monitors: Monitor[]
  monitor: Monitor
  select: (s: string) => void
  now: number
}) {
  // After a long monitoring gap, open on recent samples without joining the gap.
  const [range, setRange] = useState(() =>
    m.id === 'demo' &&
    !drill(m) &&
    m.checks.length &&
    now - Date.parse(m.checks[m.checks.length - 1].at) > 360000 &&
    now - Date.parse(m.checks[0].at) < 300000
      ? 5
      : 0,
  )
  const [hover, setHover] = useState<number | null>(null)
  const [focus, setFocus] = useState<number | null>(null)
  const id = useId(),
    area = useRef<HTMLDivElement>(null)
  const rows = m.checks.filter((s) => !range || now - Date.parse(s.at) <= range * 60000).reverse()
  const data = rows.filter(response),
    stats = metric(data)
  const last = rows.at(-1)
  const firstTime = rows.length ? Date.parse(rows[0].at) : now
  const end = range ? now : last ? Date.parse(last.at) : now
  const start = range ? now - range * 60000 : firstTime
  const x = (s: Sample) => (end === start ? 50 : ((Date.parse(s.at) - start) * 100) / (end - start))
  const peak = Math.max(0.01, ...data.map((s) => s.ms))
  const scale = 10 ** Math.floor(Math.log10(peak / 4))
  const step = Math.ceil(peak / 4 / scale) * scale
  const y = (s: Sample) => 100 - (s.ms * 25) / step
  const lines = segments(rows, cadence(m))
  const status = state(m, now)
  const active = data.find((s) => s.id === (hover ?? focus))
  const time = (t: number) =>
    end - start >= 86400000
      ? stamp(new Date(t).toISOString()).slice(0, -3)
      : format(new Date(t).toISOString())
  const marks =
    end === start
      ? [50]
      : end - start < 4000 || end - start >= 86400000
        ? [0, 100]
        : [0, 25, 50, 75, 100]
  const metricText = (v: number | null) => (v === null ? '—' : elapsed(v))
  function pointAt(e: React.PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    const loc = ((e.clientX - box.left) * 100) / box.width
    const closest = data.reduce((a, b) => (Math.abs(x(a) - loc) < Math.abs(x(b) - loc) ? a : b))
    setHover(closest.id)
  }
  return (
    <section className="panel chart">
      <div className="panelHead">
        <h2>Response time</h2>
        <div className="chartActions">
          <label className="select">
            <select
              aria-label="Chart monitor"
              value={m.id}
              onChange={(e) => {
                select(e.target.value)
                setHover(null)
                setFocus(null)
              }}
            >
              {monitors.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <ChevronDown size={14} />
          </label>
          <div className="segments" role="group" aria-label="Response time range">
            {[1, 5, 0].map((r) => (
              <button
                key={r}
                aria-pressed={range === r}
                title={
                  r
                    ? 'Last ' + r + (r === 1 ? ' minute' : ' minutes')
                    : 'All loaded checks (up to 60)'
                }
                onClick={() => {
                  setRange(r)
                  setHover(null)
                  setFocus(null)
                }}
              >
                {r ? r + 'm' : 'All'}
              </button>
            ))}
          </div>
        </div>
      </div>
      {drill(m) && <div className="simlabel">Simulated timings</div>}
      {data.length ? (
        <>
          <div className="metrics">
            <span className={signal(status)}>
              {status === 'stale' ? 'Stale' : range ? 'Last in range' : 'Latest'}{' '}
              <b>{last && response(last) ? elapsed(last.ms) : '—'}</b>
            </span>
            <span title="At least two timed responses">
              Median <b>{metricText(stats.median)}</b>
            </span>
            <span title="At least twenty timed responses">
              P95 <b>{metricText(stats.p95)}</b>
            </span>
          </div>
          <div
            className={'plot ' + signal(status)}
            ref={area}
            onPointerLeave={(e) => {
              if (e.pointerType === 'mouse') setHover(null)
            }}
            onPointerDown={pointAt}
            onPointerMove={pointAt}
          >
            {[0, 1, 2, 3, 4].map((k) => (
              <div key={k} className="grid" style={{ top: 100 - 25 * k + '%' }}>
                <span>{+(k * step).toFixed(3)}</span>
              </div>
            ))}
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <defs>
                <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
                  <stop stopColor="currentColor" stopOpacity=".16" />
                  <stop offset="1" stopColor="currentColor" stopOpacity=".015" />
                </linearGradient>
              </defs>
              {lines.map((line) => {
                const d = line.map((s, i) => (i ? 'L' : 'M') + x(s) + ' ' + y(s)).join(' ')
                return (
                  <g key={line[0].id}>
                    <path d={d + ' V100 H' + x(line[0]) + ' Z'} fill={'url(#' + id + ')'} />
                    <path
                      d={d}
                      vectorEffect="non-scaling-stroke"
                      fill="none"
                      stroke="currentColor"
                      strokeLinejoin="round"
                      strokeWidth="2"
                    />
                  </g>
                )
              })}
            </svg>
            {marks.map((k) => (
              <time key={k} style={{ left: k + '%' }} className={'tick t' + k}>
                {time(start + ((end - start) * k) / 100)}
              </time>
            ))}
            {data.map((s, i) => (
              <button
                key={s.id}
                type="button"
                className={[
                  'point',
                  i === data.length - 1 ? 'latest' : '',
                  s.outcome !== 'ok' ? signal(s.state) : '',
                  lines.some((l) => l.length === 1 && l[0] === s) ? 'solo' : '',
                ].join(' ')}
                style={{ left: x(s) + '%', top: y(s) + '%' }}
                aria-label={stamp(s.at) + ' ' + result(s) + ' ' + elapsed(s.ms)}
                tabIndex={i === data.length - 1 ? 0 : -1}
                onFocus={() => {
                  setHover(null)
                  setFocus(s.id)
                }}
                onBlur={() => setFocus(null)}
                onClick={() => setFocus(s.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setFocus(null)
                    setHover(null)
                    e.currentTarget.blur()
                  }
                  if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
                    e.preventDefault()
                    const j =
                      e.key === 'Home'
                        ? 0
                        : e.key === 'End'
                          ? data.length - 1
                          : i + (e.key === 'ArrowLeft' ? -1 : 1)
                    area.current?.querySelectorAll<HTMLButtonElement>('.point')[j]?.focus()
                  }
                }}
              />
            ))}
            {active && (
              <div className="crosshair" style={{ left: x(active) + '%' }}>
                <i
                  className={active.outcome === 'ok' ? 'good' : signal(active.state)}
                  style={{ top: y(active) + '%' }}
                />
                <div className={'tooltip ' + (x(active) > 50 ? 'flip' : '')} role="tooltip">
                  <time>{stamp(active.at)}</time>
                  <strong>{elapsed(active.ms)}</strong>
                  <span>{result(active)}</span>
                </div>
              </div>
            )}
          </div>
          <div className={'chartfoot ' + signal(status)}>
            <span>
              <i />
              {drill(m) ? 'Simulation' : m.id === 'demo' ? 'Simulated fixture' : m.name}
            </span>
            <span>
              {data.length} timed {data.length === 1 ? 'response' : 'responses'} · ms
            </span>
          </div>
        </>
      ) : (
        <div className="empty">
          <Timer size={22} />
          <strong>No response times yet</strong>
          <small>
            {range
              ? 'Try a wider range.'
              : rows.length
                ? 'No timed HTTP responses.'
                : 'Waiting for a completed check.'}
          </small>
        </div>
      )}
    </section>
  )
}
