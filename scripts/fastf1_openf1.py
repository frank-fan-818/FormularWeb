"""Map completed OpenF1 sessions into the existing analytics exporter."""

from bisect import bisect_right
import re
import time

import pandas as pd
import requests
from fastf1.core import Telemetry
from fastf1.mvapi import get_circuit_info


BASE_URL = "https://api.openf1.org/v1"
SESSION_NAMES = {
    "R": "Race", "Q": "Qualifying", "S": "Sprint", "SQ": "Sprint Qualifying",
    "SS": "Sprint Shootout", "FP1": "Practice 1", "FP2": "Practice 2", "FP3": "Practice 3",
}
QUALIFYING = {"Q", "SQ", "SS"}
LAP_DECISION = re.compile(r"^CAR (\d+)\b.*?\b(DELETED|REINSTATED)\b.*?\bLAP (\d+)\b")
REPORTED_TIME = re.compile(r"\bTIME (\d+):(\d+\.\d+)\b")
TRACK_FLAGS = {"GREEN": "1", "YELLOW": "2", "DOUBLE YELLOW": "2", "RED": "5", "CLEAR": "1"}


class OpenF1Pending(Exception):
    """A complete session is not available from the anonymous API."""


def select_session(rows, season, code, expected_start):
    target = pd.Timestamp(expected_start)
    matches = [row for row in rows if row["year"] == season and row["session_name"] == SESSION_NAMES[code]
               and abs(pd.Timestamp(row["date_start"]) - target) <= pd.Timedelta(hours=6)]
    if not matches:
        raise OpenF1Pending("The scheduled session is not available.")
    if len(matches) != 1:
        raise ValueError("OpenF1 session match is ambiguous")
    return matches[0]


def deleted_laps(messages, laps):
    recorded = {(lap["driver_number"], lap["lap_number"]): lap.get("lap_duration") for lap in laps}
    deleted = {}
    for row in sorted(messages, key=lambda item: pd.Timestamp(item["date"])):
        text = row["message"]
        match = LAP_DECISION.match(text)
        if match:
            driver, action, lap = match.groups()
            number, reported_lap = int(driver), int(lap)
            key = (number, reported_lap)
            timed = REPORTED_TIME.search(text)
            if timed:
                minutes, seconds = timed.groups()
                target = int(minutes) * 60 + float(seconds)
                # Race control can report the driver's current lap, after crossing the line.
                same_time = [candidate for candidate in (key, (number, reported_lap - 1))
                             if recorded.get(candidate) is not None
                             and abs(recorded[candidate] - target) < 0.001]
                if len(same_time) != 1:
                    continue
                key = same_time[0]
            elif recorded.get(key) is not None:
                # An untimed decision cannot reliably identify a timed lap by itself.
                continue
            if action == "DELETED":
                deleted[key] = text
            else:
                deleted.pop(key, None)
    return deleted


def validate_timing(code, results, laps, deleted):
    by_driver = {}
    for lap in laps:
        by_driver.setdefault(lap["driver_number"], {})[lap["lap_number"]] = lap
    for row in results:
        driver = row["driver_number"]
        seen = by_driver.get(driver, {})
        lap_count = row.get("number_of_laps") or 0
        if not set(range(1, lap_count + 1)).issubset(seen):
            raise OpenF1Pending(f"Lap feed is incomplete for car {driver}.")
        if code in {"R", "S"}:
            continue
        duration = row.get("duration")
        official = [value for value in duration if value is not None] if isinstance(duration, list) else [duration]
        official = [value for value in official if value is not None and value > 0]
        if not official:
            continue
        valid = [lap["lap_duration"] for number, lap in seen.items() if lap.get("lap_duration")
                 and not lap.get("is_pit_out_lap") and (driver, number) not in deleted]
        if not valid or abs(min(valid) - min(official)) > 0.001:
            raise OpenF1Pending(f"Lap feed differs from the published classification for car {driver}.")


def track_status(messages, origin):
    changes = []
    for row in sorted(messages, key=lambda item: pd.Timestamp(item["date"])):
        text = row["message"]
        status = None
        if row["category"] == "Flag" and row.get("scope") == "Track":
            status = TRACK_FLAGS.get(row.get("flag"))
        elif row["category"] == "SafetyCar":
            if text in {"SAFETY CAR DEPLOYED", "VIRTUAL SAFETY CAR DEPLOYED"}:
                status = "6" if text.startswith("VIRTUAL") else "4"
            elif text == "VIRTUAL SAFETY CAR ENDING":
                status = "7"
        if status and (not changes or changes[-1]["Status"] != status):
            changes.append({"Status": status, "Time": pd.Timestamp(row["date"]) - origin})
    return pd.DataFrame(changes, columns=["Status", "Time"])


class OpenF1Session:
    def __init__(self, season, code, diagnostics, expected_start, event_name, include_weather=True):
        self.diagnostics = diagnostics
        self.season = season
        self.next_request = 0.0
        code = code.upper()
        metadata = select_session(self.read("sessions", year=season), season, code, expected_start)
        if metadata.get("is_cancelled") or pd.Timestamp(metadata["date_end"]) >= pd.Timestamp.now(tz="UTC"):
            raise OpenF1Pending("The session has not completed.")
        self.key = metadata["session_key"]
        self.circuit_key = metadata["circuit_key"]
        self.origin = pd.Timestamp(metadata["date_start"])
        self.name = metadata["session_name"]
        self.event = {"EventName": event_name}
        drivers = {row["driver_number"]: row for row in self.feed("drivers")}
        results = self.feed("session_result")
        if len(drivers) < 15 or {row["driver_number"] for row in results} != set(drivers) or len(results) != len(drivers):
            raise OpenF1Pending("The driver classification is incomplete.")
        if not any(row.get("position") == 1 and row.get("duration") for row in results):
            raise OpenF1Pending("The leading classification has no time.")
        raw_laps = self.feed("laps")
        if not {row["driver_number"] for row in raw_laps}.issubset(drivers):
            raise OpenF1Pending("The roster omits a timed driver.")
        raw_stints = self.feed("stints")
        raw_messages = self.feed("race_control")
        deleted = deleted_laps(raw_messages, raw_laps)
        validate_timing(code, results, raw_laps, deleted)
        positions = self.feed("position") if code in {"R", "S"} else []
        self.laps = self.lap_frame(raw_laps, drivers, raw_stints, deleted, positions)
        grid = self.feed("starting_grid", optional=True) if code == "R" else []
        self.results = self.result_frame(code, results, drivers, grid)
        self.race_control_messages = pd.DataFrame([{
            "Time": pd.Timestamp(row["date"]) - self.origin,
            "Category": row["category"], "Message": row["message"],
            "Flag": row.get("flag"), "Scope": row.get("scope"), "Sector": row.get("sector"),
            "Lap": row.get("lap_number"),
        } for row in raw_messages])
        self.track_status = track_status(raw_messages, self.origin)
        self.weather_data = self.weather_frame(self.feed("weather")) if include_weather else pd.DataFrame()

    def read(self, route, optional=False, **params):
        def paced_get(url, **options):
            time.sleep(max(0, self.next_request - time.monotonic()))
            # Anonymous access allows 30 requests per minute, including retries.
            self.next_request = time.monotonic() + 2.4
            return requests.get(url, **options)

        response = self.diagnostics.get(
            paced_get, f"{BASE_URL}/{route}", params=params,
            headers={"Accept": "application/json", "User-Agent": "FormularWeb/1.0 (race analytics importer)"},
            timeout=(10, 25),
        )
        if response.status_code == 404:
            if optional:
                return []
            raise OpenF1Pending(f"{route} has not been published.")
        if response.status_code in {401, 403} and "Live F1 session in progress" in response.text:
            raise OpenF1Pending("Anonymous access is paused during a live session.")
        response.raise_for_status()
        rows = response.json()
        if optional and isinstance(rows, dict) and isinstance(rows.get("data"), list):
            rows = rows["data"]
        if not isinstance(rows, list):
            raise ValueError(f"Unexpected OpenF1 {route} response")
        if not rows and not optional:
            raise OpenF1Pending(f"{route} is empty.")
        return rows

    def feed(self, route, optional=False, **params):
        rows = self.read(route, optional, session_key=self.key, **params)
        if any(row.get("session_key") != self.key for row in rows):
            raise ValueError(f"OpenF1 {route} response does not match the session")
        return rows

    def result_frame(self, code, rows, drivers, grid):
        grid_by_driver = {row["driver_number"]: row["position"] for row in grid}
        results = []
        for row in rows:
            number = row["driver_number"]
            driver = drivers[number]
            duration = row.get("duration")
            position = row["position"]
            time_seconds = duration if code.startswith("FP") or position == 1 else row.get("gap_to_leader")
            phases = duration if isinstance(duration, list) else []
            status = next((key.upper() for key in ("dsq", "dns", "dnf") if row.get(key)), "")
            if not status and code in {"R", "S"}:
                gap = row.get("gap_to_leader")
                status = gap if isinstance(gap, str) else "Finished"
            results.append({
                "DriverNumber": str(number), "Abbreviation": driver["name_acronym"], "TeamName": driver["team_name"],
                "FirstName": driver.get("first_name"), "LastName": driver.get("last_name"),
                "FullName": driver.get("full_name"), "Position": position, "ClassifiedPosition": status or position,
                "GridPosition": grid_by_driver.get(number), "Status": status, "Points": row.get("points"),
                "Laps": row.get("number_of_laps"),
                "Time": pd.to_timedelta(time_seconds, unit="s") if isinstance(time_seconds, (int, float)) else pd.NaT,
                **{phase: pd.to_timedelta(value, unit="s") for phase, value in zip(("Q1", "Q2", "Q3"), phases)},
            })
        return pd.DataFrame(results)

    def lap_frame(self, rows, drivers, stints, deleted, positions):
        stint_by_lap = {}
        for stint in sorted(stints, key=lambda row: row["stint_number"]):
            if stint.get("lap_start") is None or stint.get("lap_end") is None:
                continue
            for number in range(stint["lap_start"], stint["lap_end"] + 1):
                stint_by_lap[stint["driver_number"], number] = stint
        position_times, position_values = {}, {}
        for row in sorted(positions, key=lambda item: pd.Timestamp(item["date"])):
            driver = row["driver_number"]
            position_times.setdefault(driver, []).append(pd.Timestamp(row["date"]))
            position_values.setdefault(driver, []).append(row["position"])
        laps = []
        for row in rows:
            driver, number = row["driver_number"], row["lap_number"]
            duration = pd.to_timedelta(row["lap_duration"], unit="s") if row.get("lap_duration") is not None else pd.NaT
            start = pd.Timestamp(row["date_start"]) - self.origin if row.get("date_start") else pd.NaT
            end = start + duration
            if row.get("is_pit_out_lap"):
                duration = pd.NaT
            stint = stint_by_lap.get((driver, number), {})
            if pd.notna(duration) and not stint.get("compound"):
                raise OpenF1Pending(f"Tyre stint is missing for car {driver}, lap {number}.")
            tyre_age = stint.get("tyre_age_at_start")
            position_index = bisect_right(position_times.get(driver, []), self.origin + end) - 1 if pd.notna(end) else -1
            reason = deleted.get((driver, number))
            laps.append({
                "DriverNumber": str(driver), "Driver": drivers[driver]["name_acronym"], "Team": drivers[driver]["team_name"],
                "LapNumber": number, "LapTime": duration, "LapStartTime": start, "Time": end,
                "PitOutTime": start if row.get("is_pit_out_lap") else pd.NaT,
                "Position": position_values[driver][position_index] if position_index >= 0 else None,
                "Compound": stint.get("compound"), "Stint": stint.get("stint_number"),
                "FreshTyre": tyre_age == 0 if tyre_age is not None else None,
                "TyreLife": tyre_age + number - stint["lap_start"] + 1 if tyre_age is not None else None,
                "Deleted": reason is not None, "DeletedReason": reason,
                **{f"Sector{i}Time": pd.to_timedelta(row.get(f"duration_sector_{i}"), unit="s") for i in range(1, 4)},
                "SpeedI1": row.get("i1_speed"), "SpeedI2": row.get("i2_speed"), "SpeedST": row.get("st_speed"),
            })
        return pd.DataFrame(laps)

    def weather_frame(self, rows):
        return pd.DataFrame([{
            "Time": pd.Timestamp(row["date"]) - self.origin, "AirTemp": row["air_temperature"],
            "TrackTemp": row["track_temperature"], "Humidity": row["humidity"], "Pressure": row["pressure"],
            "Rainfall": row["rainfall"], "WindDirection": row["wind_direction"], "WindSpeed": row["wind_speed"],
        } for row in rows])

    def lap_telemetry(self, lap):
        if pd.isna(lap["LapStartTime"]):
            raise OpenF1Pending("The telemetry lap has no start timestamp.")
        start = self.origin + lap["LapStartTime"]
        end = start + lap["LapTime"]
        filters = {"driver_number": lap["DriverNumber"], "date>": start.isoformat(), "date<": end.isoformat()}
        car = pd.DataFrame(self.feed("car_data", **filters)).rename(columns={
            "speed": "Speed", "rpm": "RPM", "n_gear": "nGear", "throttle": "Throttle",
            "brake": "Brake", "drs": "DRS",
        }).dropna(subset=["Speed"])
        positions = pd.DataFrame(self.feed("location", **filters)).rename(columns={
            "x": "X", "y": "Y", "z": "Z",
        }).dropna(subset=["X", "Y"])
        for frame in (car, positions):
            frame["Time"] = pd.to_datetime(frame["date"], format="ISO8601", utc=True) - start
            frame.sort_values("Time", inplace=True)
            if frame.empty or frame["Time"].iloc[0] > pd.Timedelta(seconds=3) or (
                lap["LapTime"] - frame["Time"].iloc[-1] > pd.Timedelta(seconds=3)
            ):
                raise OpenF1Pending("The telemetry feed does not cover the complete lap.")
        return Telemetry(car).add_distance(), positions

    def get_circuit_info(self):
        return get_circuit_info(year=self.season, circuit_key=self.circuit_key)
