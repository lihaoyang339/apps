"""Daily summaries and sleep.

Sleep comes from the ring's own per-minute sleep codes (0x11) when they were synced; for older
nights without them it falls back to a heuristic estimate from heart rate + per-minute steps.
"""
import bisect
import datetime as dt
import statistics

from ring import SLEEP_DEEP
from store import Store

MEASURE_GAP_S = 60  # HR samples closer than this belong to one measurement (2-4 min, every 10s)
WORN_NEAR_S = 40 * 60  # a minute counts as "worn" if an HR measurement is this close
STILL_WINDOW_MIN = 5
STILL_MAX_STEPS = 5
MERGE_GAP_MIN = 15
MIN_SLEEP_MIN = 180
RING_MERGE_GAP_MIN = 60  # missing minutes inside a night count as awake
RING_MIN_SLEEP_MIN = 30


def day_bounds(date: str) -> tuple[int, int]:
    d = dt.date.fromisoformat(date)
    start = dt.datetime.combine(d, dt.time()).astimezone()
    return int(start.timestamp()), int((start + dt.timedelta(days=1)).timestamp())


def measurements(rows: list[tuple[int, int]]) -> list[dict]:
    out, cur = [], []
    for t, bpm in rows:
        if cur and t - cur[-1][0] > MEASURE_GAP_S:
            out.append(cur)
            cur = []
        cur.append((t, bpm))
    if cur:
        out.append(cur)
    return [
        {"t": m[0][0], "end": m[-1][0], "avg": round(statistics.fmean(v for _, v in m), 1),
         "min": min(v for _, v in m), "max": max(v for _, v in m)}
        for m in out
    ]


def day_summary(store: Store, date: str) -> dict:
    t0, t1 = day_bounds(date)
    meas = measurements(store.hr(t0, t1))
    steps = store.steps(t0, t1)
    hourly = [0] * 24
    for t, n in steps:
        hourly[min(23, (t - t0) // 3600)] += n
    means = sorted(m["avg"] for m in meas)
    hr = None
    if means:
        hr = {
            "min": min(m["min"] for m in meas),
            "max": max(m["max"] for m in meas),
            "avg": round(statistics.fmean(means), 1),
            "resting": round(statistics.fmean(means[: max(1, len(means) // 10)]), 1),
            "count": len(meas),
        }
    return {
        "date": date,
        "hr": hr,
        "measurements": meas,
        "steps_total": sum(hourly),
        "steps_hourly": hourly,
        "spo2": spo2_summary(store.vitals(t0, t1)),
        "temp": temp_summary(store.temp(t0, t1)),
    }


def spo2_summary(rows: list[dict]) -> dict | None:
    if not rows:
        return None
    vals = [r["spo2"] for r in rows]
    return {"latest": rows[-1], "avg": round(statistics.fmean(vals), 1), "min": min(vals), "max": max(vals), "count": len(vals)}


def temp_summary(rows: list[tuple[int, int, int]]) -> dict | None:
    """Ring temperature records (0.01 C) -> degrees. "body" is the ring's estimate, "skin" the raw reading."""
    if not rows:
        return None
    body = [b / 100 for _, _, b in rows]
    return {
        "points": [{"t": t, "body": b / 100, "skin": s / 100} for t, s, b in rows],
        "latest": {"t": rows[-1][0], "body": body[-1], "skin": rows[-1][1] / 100},
        "avg": round(statistics.fmean(body), 2), "min": min(body), "max": max(body), "count": len(rows),
    }


def sleep_for(store: Store, date: str) -> dict | None:
    sleep = ring_sleep(store, date)
    if sleep is None:
        sleep = estimate_sleep(store, date)
        if sleep:
            sleep["source"] = "estimate"
    if sleep:
        spo2 = [v["spo2"] for v in store.vitals(sleep["start"], sleep["end"])]
        sleep["spo2_avg"] = round(statistics.fmean(spo2), 1) if spo2 else None
        sleep["spo2_min"] = min(spo2) if spo2 else None
        lows = [m["min"] for m in measurements(store.hr(sleep["start"], sleep["end"]))]
        sleep["hr_min"] = min(lows) if lows else None
    return sleep


def ring_sleep(store: Store, date: str) -> dict | None:
    """Main sleep of the night ending on `date`, staged the way the official app does it."""
    day_start, _ = day_bounds(date)
    rows = store.sleep(day_start - 6 * 3600, day_start + 14 * 3600)
    if not rows:
        return None
    blocks, cur = [], [rows[0]]
    for row in rows[1:]:
        if row[0] - cur[-1][0] > RING_MERGE_GAP_MIN * 60:
            blocks.append(cur)
            cur = []
        cur.append(row)
    blocks.append(cur)
    block = max(blocks, key=lambda b: b[-1][0] - b[0][0])
    s0, s1 = block[0][0], block[-1][0] + 60
    if (s1 - s0) // 60 < RING_MIN_SLEEP_MIN:
        return None

    segments = []
    prev_t = None
    for t, q in block:
        if prev_t is not None and t - prev_t > 60:
            _extend(segments, prev_t + 60, t, "awake")
        _extend(segments, t, t + 60, "deep" if q >= SLEEP_DEEP else "light")
        prev_t = t
    totals = {k: sum((b - a) // 60 for a, b, st in segments if st == k) for k in ("deep", "light", "awake")}
    hr = [m["avg"] for m in measurements(store.hr(s0, s1))]
    return {
        "start": s0,
        "end": s1,
        "total_min": totals["deep"] + totals["light"],
        "deep_min": totals["deep"],
        "light_min": totals["light"],
        "awake_min": totals["awake"],
        "hr_avg": round(statistics.fmean(hr), 1) if hr else None,
        "segments": segments,
        "source": "ring",
    }


def _extend(segments: list, a: int, b: int, stage: str):
    if segments and segments[-1][2] == stage and segments[-1][1] == a:
        segments[-1][1] = b
    else:
        segments.append([a, b, stage])


def estimate_sleep(store: Store, date: str) -> dict | None:
    """Main sleep of the night that ends on `date` (window: previous day 18:00 to 14:00)."""
    day_start, _ = day_bounds(date)
    w0, w1 = day_start - 6 * 3600, day_start + 14 * 3600
    meas = measurements(store.hr(w0 - WORN_NEAR_S, w1 + WORN_NEAR_S))
    if not meas:
        return None
    n_min = (w1 - w0) // 60
    steps = [0] * n_min
    for t, n in store.steps(w0, w1):
        steps[(t - w0) // 60] += n

    m_times = [m["t"] for m in meas]
    worn = [_nearest_gap(m_times, w0 + i * 60) <= WORN_NEAR_S for i in range(n_min)]
    still = []
    for i in range(n_min):
        lo, hi = max(0, i - STILL_WINDOW_MIN), min(n_min, i + STILL_WINDOW_MIN + 1)
        still.append(worn[i] and sum(steps[lo:hi]) <= STILL_MAX_STEPS)

    blocks = _blocks(still, MERGE_GAP_MIN)
    if not blocks:
        return None
    b0, b1 = max(blocks, key=lambda b: b[1] - b[0])
    if b1 - b0 < MIN_SLEEP_MIN:
        return None
    s0, s1 = w0 + b0 * 60, w0 + b1 * 60

    inside = [m for m in meas if s0 <= m["t"] < s1]
    stages = ["light"] * (b1 - b0)
    if len(inside) >= 3:
        avgs = sorted(m["avg"] for m in inside)
        deep_cut = avgs[len(avgs) // 4]
        awake_cut = avgs[min(len(avgs) - 1, (len(avgs) * 9) // 10)]
        for i in range(b1 - b0):
            t = s0 + i * 60
            m = min(inside, key=lambda m: abs(m["t"] - t))
            if abs(m["t"] - t) > 20 * 60:
                continue
            if m["avg"] <= deep_cut:
                stages[i] = "deep"
            elif m["avg"] >= awake_cut and m["avg"] > deep_cut + 8:
                stages[i] = "awake"
    for i in range(b1 - b0):
        if steps[b0 + i] > 0:
            stages[i] = "awake"

    segments = []
    for i, st in enumerate(stages):
        t = s0 + i * 60
        if segments and segments[-1][2] == st:
            segments[-1][1] = t + 60
        else:
            segments.append([t, t + 60, st])
    totals = {k: stages.count(k) for k in ("deep", "light", "awake")}
    return {
        "start": s0,
        "end": s1,
        "total_min": (b1 - b0) - totals["awake"],
        "deep_min": totals["deep"],
        "light_min": totals["light"],
        "awake_min": totals["awake"],
        "hr_avg": round(statistics.fmean(m["avg"] for m in inside), 1) if inside else None,
        "segments": segments,
    }


def _nearest_gap(sorted_times: list[int], t: int) -> int:
    i = bisect.bisect_left(sorted_times, t)
    gaps = [abs(sorted_times[j] - t) for j in (i - 1, i) if 0 <= j < len(sorted_times)]
    return min(gaps) if gaps else 1 << 30


def _blocks(flags: list[bool], merge_gap: int) -> list[tuple[int, int]]:
    blocks = []
    start = None
    for i, f in enumerate(flags + [False]):
        if f and start is None:
            start = i
        elif not f and start is not None:
            if blocks and start - blocks[-1][1] <= merge_gap:
                blocks[-1] = (blocks[-1][0], i)
            else:
                blocks.append((start, i))
            start = None
    return blocks
