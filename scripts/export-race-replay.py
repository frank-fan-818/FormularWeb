"""Build private replay snapshots from trusted, locally generated FastF1 caches only."""
import argparse
import json
import math
import subprocess
import sys
import tempfile
from base64 import b64encode
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
MAX_BYTES = 10 * 1024 * 1024


def gap(value):
    text = str(value).replace(" ", "")
    if text.endswith("L") and text[:-1].isdigit():
        return f"+{text[:-1]} 圈"
    try:
        return f"{float(text):+.3f}" if math.isfinite(float(text)) else None
    except ValueError:
        return None


def sample_rows(pos, tel, finish, step):
    """8 bytes per tick: XY, speed (uint16 LE), gear, throttle + brake bit."""
    times = np.arange(1 + math.ceil(finish / step)) * step
    rows = np.zeros((len(times), 8), dtype=np.uint8)
    words = rows.view("<u2")
    words[:, :3] = 65535
    if pos is not None and len(pos) > 1:
        ts, coords = pos.index.to_numpy(), pos[["Y", "X"]].to_numpy(dtype=float)
        p = np.searchsorted(ts, times).clip(1, len(ts) - 1)
        span = ts[p] - ts[p - 1]
        distance = np.linalg.norm(coords[p] - coords[p - 1], axis=1) / 10
        invalid = ((times < ts[0]) | (times > ts[-1]) | (span > 1.5)
                   | ((distance > 60) & (distance > 120 * span)))
        # FastF1 coordinates are signed decimetres. Offset to unsigned words.
        for i in range(2):
            values = np.interp(times, ts, coords[:, i]).round() + 32768
            invalid |= (values < 0) | (values >= 65535)
            words[:, i] = values.clip(0, 65534)
        words[invalid, :2] = 65535
    if tel is not None and len(tel) > 1:
        tt = tel.index.to_numpy()
        idx = (np.searchsorted(tt, times, side="right") - 1).clip(0, len(tt) - 2)
        words[:, 2] = np.interp(times, tt, tel.Speed).round().clip(0, 500)
        rows[:, 6] = tel.nGear.to_numpy()[idx].clip(0, 8)
        rows[:, 7] = tel.Throttle.to_numpy()[idx].clip(0, 100) + 128 * tel.Brake.to_numpy()[idx].astype(np.uint8)
        words[(times < tt[0]) | (times > tt[-1]) | (tt[idx + 1] - tt[idx] > 1.5), 2] = 65535
    return b64encode(rows.tobytes()).decode("ascii")


def build_replay(race, cache, corners):
    def cached(key):
        return pd.read_pickle(cache / f"{key}.ff1pkl")["data"]

    positions, telemetry = cached("position_data"), cached("car_data")
    timing, stream, *_ = cached("_extended_timing_data")
    status = cached("session_status_data")
    # Date is the sampling clock. FastF1 session timestamps alone have duplicates.
    origin = max((d.Date - d.Time).max() for d in [*positions.values(), *telemetry.values()]).round("ms")
    start = status["Time"][status["Status"].index("Started")].total_seconds()
    results = race["sessionResults"]
    winner = next(r for r in results if r["position"] == 1)
    if winner.get("timeSeconds"):
        inferred = timing[timing.Driver == winner["driverNumber"]].Time.max().total_seconds() - winner["timeSeconds"]
        if abs(start - inferred) < 2:
            start = inferred

    def seconds(v):
        return round(v.total_seconds() - start, 3)

    def align(frames):
        for number, frame in frames.items():
            frame = frame.dropna(subset=["Date"]).drop_duplicates("Date", keep="last").sort_values("Date")
            frame.index = (frame.Date - origin).dt.total_seconds() - start
            frames[number] = frame

    align(positions)
    align(telemetry)
    laps = timing.groupby("NumberOfLaps").Time.min().apply(seconds).tolist()
    # During a red flag FastF1 may add a partial lap to the session summary.
    if len(laps) != (winner.get("laps") or race["totalLaps"]) or not laps or laps[0] <= 0 or not (np.diff(laps) > 0).all():
        raise ValueError("Incomplete leader crossings")
    step = 0.5 if (laps[-1] + 300) * len(results) > 207000 else 0.25
    flags = []
    for period in race.get("trackStatusPeriods", []):
        left = max(0, round(period["startTimeSeconds"] - start, 3))
        right = round(period["endTimeSeconds"] - start, 3)
        if right > left and left < laps[-1]:
            flags.append([left, right, period["type"]])

    def line(number, begin, end):
        frame = positions[number].loc[begin:end]
        if len(frame) < 20 or np.diff(frame.index).max() > 2:
            return []
        points = frame[["Y", "X"]].to_numpy(dtype=float)
        if np.linalg.norm(np.diff(points, axis=0), axis=1).max() > 900:
            return []
        return (points.round() + 32768).astype(int).tolist()

    clean_laps, transits, cars = [], [], []
    for result in results:
        number, code = result["driverNumber"], result["driver"]
        records = timing[timing.Driver == number].sort_values("NumberOfLaps")
        ends = list(map(seconds, records.Time))
        if (ends and ends[0] <= 0) or not (np.diff(ends) > 0).all():
            raise ValueError(f"Invalid crossings for {code}")
        dns = result["status"] in ("Did not start", "Withdrew") and not ends
        retired = result["status"] not in ("Finished", "Lapped", "Disqualified") and not result["status"].startswith("+")
        tel = telemetry.get(number)
        finish = ends[-1] if ends else 0
        if retired and not dns and tel is not None:
            # A retirement may occur before the first timing line or mid-lap.
            moving = tel.loc[finish:laps[-1]]
            last_move = moving.index[moving.Speed > 5]
            if len(last_move):
                finish = round(float(last_move[-1]), 3)
        pits = []
        for i, row in enumerate(records.itertuples()):
            if pd.notna(row.PitInTime) and i+1 < len(ends):
                entry, exit_time = seconds(row.PitInTime), seconds(records.iloc[i+1].PitOutTime)
                if 0 <= entry < exit_time <= finish and not any(
                    kind == "RED" and a < exit_time and b > entry for a, b, kind in flags
                ):
                    pits.append([entry, exit_time])
                    if number in positions:
                        transits.append((exit_time - entry, number, entry, exit_time))
            if i and number in positions and pd.isna(row.PitInTime) and pd.isna(row.PitOutTime):
                clean_laps.append((ends[i]-ends[i-1], number, ends[i-1], ends[i]))

        stints = next((s["stints"] for s in race["tyreStrategies"] if s["driver"] == code), [])
        tyres = [[s["startLap"], s["startTyreLife"], (s.get("compound") or "—")[0]] for s in stints]
        updates = [[seconds(r.Time), int(r.Position), gap(r.GapToLeader), gap(r.IntervalToPositionAhead)]
                   for r in stream[stream.Driver == number].sort_values("Time").itertuples()
                   if pd.notna(r.Position) and r.Position > 0 and 0 <= seconds(r.Time) <= finish]
        series = next((d["laps"] for d in race["lapTimeSeries"] if d["driver"] == code), [])
        lap_times = {p["lapNumber"]: p["lapTimeSeconds"] for p in series}
        cars.append(dict(id=code, name=result["fullName"] or code, team=result["team"] or "",
                         grid=result["gridPosition"] or 0, end=ends, finish=finish,
                         pit=pits, tyres=tyres, retired=retired, dns=dns, feed=updates,
                         lapTimes=[lap_times.get(n+1) for n in range(len(ends))],
                         samples=sample_rows(positions.get(number), tel, finish, step)))

    def first_path(options, padding):
        for _, number, begin, end in sorted(options):
            points = line(number, begin - padding, end + padding)
            if points and (padding or math.dist(points[0], points[-1]) < 1000):
                return points
        return []

    track = first_path(clean_laps, 0)
    if not track or sum(bool(c["feed"]) for c in cars) < 2:
        raise ValueError("Missing track or timing")
    turns = [[c["number"], round(c["y"])+32768, round(c["x"])+32768] for c in corners]
    return dict(version=1, season=str(race["season"]), round=str(race["round"]), session="R",
                cars=cars, laps=laps, track=track, pit=first_path(transits, 1.8), turns=turns,
                step=step, flags=flags, duration=max(c["finish"] for c in cars))


def export(path, cache_root):
    race = json.loads(path.read_text(encoding="utf8"))
    season, number = path.parent.parent.name, path.parent.name
    if (str(race["season"]), str(race["round"]), race["session"]) != (season, number, "R"):
        raise ValueError("Wrong snapshot identity")
    event = race["eventName"].replace(" ", "_")
    matches = [p.parent for p in (cache_root / season).glob("*/*_Race/position_data.ff1pkl")
               if p.parent.parent.name[11:] == event]
    if not matches or not race.get("sessionResults"):
        return False
    if len(matches) != 1:
        raise ValueError("Ambiguous event cache")
    split = path.with_name("R-telemetry.json")
    source = json.loads(split.read_text(encoding="utf8")) if split.exists() else race
    corners = source.get("telemetry", {}).get("corners", [])
    data = build_replay(race, matches[0], corners)
    raw = json.dumps(data, separators=(",", ":"), allow_nan=False).encode("utf8")
    if len(raw) > MAX_BYTES:
        raise ValueError("Snapshot exceeds private bucket limit")
    temp = path.with_name("R-replay.json.tmp")
    temp.write_bytes(raw)
    temp.replace(path.with_name("R-replay.json"))
    return True


def collect_next(root, season, cache, requested):
    """Use an isolated FastF1 source even when ordinary analytics use another provider."""
    published = json.loads((root / season / "publication-report.json").read_text(encoding="utf8"))
    existing = json.loads((root / "existing-replays.json").read_text(encoding="utf8"))
    available = [int(p.parent.name) for p in (root / season).glob("*/R.json")
                 if p.parent.name.isdecimal() and f"{season}/{p.parent.name}/R" in published["published"]
                 and (int(p.parent.name) == requested if requested else p.parent.name not in existing)]
    if not available:
        return
    number = str(max(available))
    target = root / season / number
    with tempfile.TemporaryDirectory(dir=root) as stage:
        subprocess.run([
            sys.executable, str(ROOT / "scripts/export-fastf1-race-data.py"),
            "--season", season, "--round", number, "--source", "fastf1",
            "--cache", str(cache), "--output", stage, "--session", "R",
        ], check=True, timeout=420)
        path = Path(stage) / season / number / "R.json"
        expected = json.loads((target / "R.json").read_text(encoding="utf8"))
        actual = json.loads(path.read_text(encoding="utf8"))
        if actual["eventName"] != expected["eventName"] or not export(path, cache):
            raise ValueError("Matching replay data is unavailable")
        path.with_name("R-replay.json").replace(target / "R-replay.json")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=ROOT / "data/private-fastf1")
    parser.add_argument("--cache", type=Path, default=ROOT / "f1_cache")
    parser.add_argument("--season", type=int)
    parser.add_argument("--round", type=int)
    parser.add_argument("--next-missing", action="store_true",
                        help="Refresh workflow only: collect the newest unpublished race or an explicit round")
    args = parser.parse_args()
    root = args.input.resolve()
    if root.is_relative_to(ROOT / "public") or root.is_relative_to(ROOT / "dist"):
        parser.error("Use a private output directory")
    if args.next_missing:
        if not args.season:
            parser.error("--next-missing requires --season")
        collect_next(root, str(args.season), args.cache.resolve(), args.round)
        return 0
    written = missing = errors = 0
    paths = root.glob(f"{args.season or '20??'}/{args.round or '*'}/R.json")
    for path in sorted(paths):
        try:
            if export(path, args.cache):
                written += 1
            else:
                missing += 1
        except Exception as exc:
            errors += 1
            print(f"{path.relative_to(root)}: {type(exc).__name__} {exc}", file=sys.stderr, flush=True)
    print(f"Race replays: {written} written, {missing} unavailable, {errors} failed")
    return int(errors > 0 or (args.round and not written) or False)


if __name__ == "__main__":
    sys.exit(main())
