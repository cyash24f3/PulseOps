import { useState } from 'react'
import { Activity, ChevronDown } from 'lucide-react'
import { format, label, ms, type Monitor } from './api'

export function Chart({
  monitors,
  monitor: m,
  select,
}: {
  monitors: Monitor[]
  monitor: Monitor
  select: (s: string) => void
}) {
  const data = [...m.checks].reverse()
  const [hover, setHover] = useState<number | null>(null)
  const peak = Math.max(1, ...data.map((c) => c.ms))
  const max = Math.ceil(peak / 4) * 4
  const x = (i: number) => (data.length === 1 ? 300 : (600 * i) / (data.length - 1))
  const y = (v: number) => 164 - (v / max) * 160
  const points = data.map((c, i) => [x(i), y(c.ms)].join(',')).join(' ')
  const marks = Array.from(
    new Set([0, 0.25, 0.5, 0.75, 1].map((k) => Math.round(k * (data.length - 1)))),
  )
  const point = hover === null ? null : data[hover]
  return (
    <section className="panel chart">
      <div className="panelHead">
        <h2>Response time</h2>
        <label className="select">
          <select aria-label="Chart monitor" value={m.id} onChange={(e) => select(e.target.value)}>
            {monitors.map((t) => (
              <option value={t.id} key={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <ChevronDown size={15} />
        </label>
      </div>
      {data.length ? (
        <>
          <div className="legend">
            <span>
              <i />
              Latest <b>{ms(m.checks[0].ms)}</b>
            </span>
            <span>
              P95 <b>{ms(m.summary.p95)}</b>
            </span>
          </div>
          <div className="plot">
            {[0, 1, 2, 3, 4].map((k) => (
              <div key={k} className="grid" style={{ top: y((k * max) / 4) / 1.7 + '%' }}>
                <span>{(k * max) / 4} ms</span>
              </div>
            ))}
            <svg
              viewBox="0 0 600 170"
              preserveAspectRatio="none"
              role="img"
              aria-label={
                'Durations for ' + data.length + ' completed checks in chronological order'
              }
            >
              <defs>
                <linearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
                  <stop stopColor="#4283ff" stopOpacity=".26" />
                  <stop offset="1" stopColor="#4283ff" stopOpacity=".025" />
                </linearGradient>
              </defs>
              <polygon points={'0,164 ' + points + ' 600,164'} fill="url(#fill)" />
              <polyline
                points={points}
                fill="none"
                stroke="#316af6"
                strokeWidth="2.3"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            {marks.map((i) => (
              <span className="axis" style={{ left: x(i) / 6 + '%' }} key={i}>
                {format(data[i].at)}
              </span>
            ))}
            {data.map((c, i) => (
              <button
                key={c.id}
                className={
                  'point ' +
                  (c.outcome !== 'ok' ? 'bad' : '') +
                  (i === data.length - 1 ? ' latest' : '')
                }
                aria-label={format(c.at) + ' ' + ms(c.ms) + ' ' + label(c.outcome)}
                style={{ left: x(i) / 6 + '%', top: y(c.ms) / 1.7 + '%' }}
                tabIndex={i === data.length - 1 ? 0 : -1}
                onKeyDown={(event) => {
                  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
                  event.preventDefault()
                  const index = i + (event.key === 'ArrowLeft' ? -1 : 1)
                  event.currentTarget.parentElement
                    ?.querySelectorAll<HTMLButtonElement>('.point')
                    [index]?.focus()
                }}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              />
            ))}
            {point && hover !== null && (
              <div
                className="tip"
                style={{
                  left: Math.min(82, Math.max(18, x(hover) / 6)) + '%',
                  top: y(point.ms) / 1.7 + '%',
                }}
              >
                {format(point.at)} · {ms(point.ms)}
                <br />
                {point.code} {label(point.outcome)}
              </div>
            )}
          </div>
          <small>
            Last {data.length} checks · Use ← → to inspect. Timeouts are excluded from p95.
          </small>
        </>
      ) : (
        <div className="empty">
          <Activity />
          No response times yet
          <small>
            {import.meta.env.MODE === 'cloud' && !m.available
              ? 'No backend connected.'
              : m.enabled
                ? 'Waiting for a completed check.'
                : 'Resume this monitor to collect data.'}
          </small>
        </div>
      )}
    </section>
  )
}
