from pulseops.benchmark import metrics, summarize


def sample():
    return {
        "injected": "2026-12-23T01:00:00+00:00",
        "restored": "2026-12-23T01:00:21+00:00",
        "incident": {
            "first_failure": "2026-12-23T01:00:06+00:00",
            "detected": "2026-12-23T01:00:16+00:00",
            "first_signal": "2026-12-23T01:00:24+00:00",
            "resolved": "2026-12-23T01:00:29+00:00",
        },
        "new_incidents": 1,
        "checks": [{"ms": 2001.2, "outcome": "timeout"}, {"ms": 5, "outcome": "ok"}],
    }


def test_lifecycle_uses_switch_times_and_observation_times_separately():
    row = metrics(sample())
    assert row["switch_to_detection_s"] == 16
    assert row["first_failure_to_detection_s"] == 10
    assert row["restore_to_confirmation_s"] == 8
    assert row["signal_to_confirmation_s"] == 5
    assert row["open_to_resolution_s"] == 13


def test_summary_uses_only_timeouts_and_counts_anomalies():
    cycles = [sample() for _ in range(3)]
    cycles[0]["checks"][0]["ms"] = 1999
    cycles[1]["checks"][0]["ms"] = 2003
    cycles[2]["new_incidents"] = 2
    row = summarize(cycles)
    assert row["timeout_ms"] == {"min": 1999, "median": 2001.2, "max": 2003}
    assert row["timeouts"] == 3
    assert row["duplicate_incidents"]["max"] == 1
    assert row["missed_incidents"]["max"] == 0


def test_no_timeouts_is_an_empty_sample():
    cycle = sample()
    cycle["checks"] = cycle["checks"][1:]
    summary = summarize([cycle])
    assert summary["timeouts"] == 0 and summary["timeout_ms"] is None


def test_aborted_benchmark_does_not_reuse_previous_success(tmp_path, monkeypatch):
    import json

    import pytest

    from pulseops import benchmark

    monkeypatch.chdir(tmp_path)
    out = tmp_path / ".run" / "benchmark.json"
    out.parent.mkdir()
    out.write_text('{"complete":true}')

    def abort(*args, **kwargs):
        raise RuntimeError("Timed out waiting for observation")

    monkeypatch.setattr(benchmark, "run", abort)
    with pytest.raises(RuntimeError, match="Timed out"):
        benchmark.benchmark(None)
    assert json.loads(out.read_text()) == {"complete": False, "cycles": []}
