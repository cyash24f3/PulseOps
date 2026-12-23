# Monitoring benchmarks

Measured on 23 December 2026 on one Apple Silicon laptop running macOS. The native PulseOps process used the default five-second interval, a two-second deadline and three failures to open, followed by two successes to resolve. All wall times below are UTC. The chart and screenshots display the laptop's local time, IST.

## Earlier local run · 120 loopback checks

The initial `make verify` read both loopback endpoints. VisionFlow returned 200 in 20.72 ms and ResolveAI returned 200 in 3.05 ms. Separate direct requests confirmed the expected lowercase service identifiers and `status=ok` before enabling either preset. These one-off requests are excluded from the table.

The table summarizes the first 60 completed scheduler requests for each real service, including all five fixture cycles. Each was a real HTTP GET with identity and payload validation. Neither application was stopped, changed or deliberately slowed.

| Real service | First to last observation | Passed | Min ms | Median ms | p95 ms | Max ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| VisionFlow | 08:46:11.210–08:51:06.352 | 60/60 | 2.45 | 4.845 | 28.64 | 244.29 |
| ResolveAI | 08:46:11.217–08:51:06.459 | 60/60 | 2.44 | 5.470 | 17.42 | 184.48 |

These are client-observed request durations including connection setup, measured with a monotonic clock. The samples include occasional longer requests. The available data cannot attribute those to a specific component. p95 is the 57th sorted duration out of 60. No real-service timeouts occurred in this sample. A five-minute window says little about long-term availability.

## Controlled failure and recovery

`make benchmark` ran five successive cycles against the **simulated Demo service only**. Three used HTTP 503. Two used a 12-second response delay. The controller waited for a fresh healthy baseline, changed the fixture mode, kept it failing for a fourth failed observation, restored health and waited for the second success. Each change was timestamped immediately after the atomic mode-file replacement. The API recorded completed observations independently.

| Cycle | Mode | Incident | Switch to detection (s) | Restore to confirmation (s) | Open to resolved (s) | Duplicates | Misses |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | HTTP 503 | 8 | 14.908 | 9.920 | 15.000 | 0 | 0 |
| 2 | HTTP 503 | 9 | 14.844 | 9.801 | 15.003 | 0 | 0 |
| 3 | HTTP 503 | 10 | 14.851 | 9.952 | 15.001 | 0 | 0 |
| 4 | Slow | 11 | 16.851 | 7.969 | 13.003 | 0 | 0 |
| 5 | Slow | 12 | 16.831 | 7.871 | 13.005 | 0 | 0 |

| Measurement | Minimum | Median | Maximum |
| --- | ---: | ---: | ---: |
| Failure switch to detection, s | 14.844 | 14.908 | 16.851 |
| First failed observation to detection, s | 10.000 | 10.001 | 10.005 |
| Restore switch to confirmed recovery, s | 7.871 | 9.801 | 9.952 |
| First good signal to confirmed recovery, s | 4.999 | 4.999 | 5.002 |
| Opening to resolution, s | 13.003 | 15.000 | 15.003 |
| Duplicate incidents per cycle | 0 | 0 | 0 |
| Missed incidents per cycle | 0 | 0 | 0 |
| Elapsed time per timeout, ms, eight checks | 2,000.960 | 2,002.025 | 2,011.450 |

The five cycles produced five distinct openings and five resolutions. The incident history was checked independently for exactly one detection within each injection-to-confirmation window. Each fourth failed check retained its existing incident. All eight slow requests ended with `timeout` and a null HTTP code. Small overruns include event loop scheduling and cancellation overhead. PulseOps returned its own healthy response during all five outages.

## Why the times differ

For interval `I` and a threshold of `F` failures, a sustained failure usually takes the wait until the next check, plus `(F − 1) × I`, plus the duration of the last request to detect. This assumes checks finish within one interval and have similar response times. A phase chosen at random can add anything from almost zero to one full interval. The benchmark injects failure immediately after a good check, which puts the first failed request near the far end of that range.

With `I = 5` and `F = 3`, a fast 503 usually takes about 10–15 seconds from an arbitrary switch, and about ten seconds from the first completed failure. The slow fixture adds a deadline of about two seconds. It does not add three deadlines to the interval schedule because the checks are spaced by their starts. If checks run longer than an interval the scheduler skips ticks.

Two recovery successes require another interval after the first good signal. The slow cycles restore roughly two seconds into an interval, leaving less time before the next check. This explains the shorter measured restoration delay. The incident's open duration also includes the deliberate fourth failure. Neither metric gives the exact duration of a real outage. The browser can lag by another 2.5-second poll.

## Repeat locally

1. Run `make setup`, then `make start`. Restore the default demo settings and leave other fixture controls idle. No sibling is needed to run the benchmark.
2. To collect real observations as well, start the owned applications yourself, run `make verify` and enable only matching services. The dashboard displays 60 completed samples after roughly five minutes. Use `GET /api/monitors/visionflow/checks?limit=60` and the corresponding ResolveAI endpoint to export the most recent samples. This table uses the first 60. Later dashboard windows naturally differ.
3. Run `make benchmark` and read `.run/benchmark.json`. A full run takes about three minutes. Check for successful exit and `complete=true`. The drill fails on a missing transition, changed active ID or unexpected incident count. Investigate incomplete runs before comparing aggregates. Use `make healthy` after a hard kill.
4. Compare `injected` to `detected` and `restored` to `resolved`. Review `GET /api/incidents?monitor=demo` and the matching detail records. For five sorted samples the median is the third. For eight sorted timeouts it is the mean of the middle two.

These are functional measurements on one machine. The scripted timing, local network and small sample size limit generalization. No load, production availability or performance at 10,000 targets was measured.
