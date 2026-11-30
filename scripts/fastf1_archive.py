"""Read F1Archive sessions in the tabular format used by the snapshot exporter."""

from types import SimpleNamespace
from urllib.parse import quote

import pandas as pd
import requests
from fastf1.core import Telemetry


BASE_URL = "https://f1archive.org/api/v1"
SESSION_SLUGS = {
    "R": "race", "Q": "qualifying", "S": "sprint", "SQ": "sprint-qualifying",
    "SS": "sprint-shootout", "FP1": "practice-1", "FP2": "practice-2", "FP3": "practice-3",
}
LAP_COLUMNS = {
    "lap": "LapNumber", "position": "Position", "compound": "Compound", "tyre_age": "TyreLife",
    "deleted": "Deleted", "deleted_reason": "DeletedReason", "track_status": "TrackStatus",
    "is_accurate": "IsAccurate", "speed_i1": "SpeedI1", "speed_i2": "SpeedI2",
    "speed_fl": "SpeedFL", "speed_st": "SpeedST", "is_personal_best": "IsPersonalBest",
}
LAP_TIMES = {
    "lap_time_ns": "LapTime", "start_ns": "LapStartTime", "end_ns": "Time",
    "pit_in_ns": "PitInTime", "pit_out_ns": "PitOutTime",
    "s1_ns": "Sector1Time", "s2_ns": "Sector2Time", "s3_ns": "Sector3Time",
}
RESULT_COLUMNS = {
    "driver_number": "DriverNumber", "driver_id": "DriverId", "abbreviation": "Abbreviation",
    "full_name": "FullName", "team_name": "TeamName", "position": "Position",
    "position_text": "ClassifiedPosition", "grid_position": "GridPosition", "status": "Status",
    "points": "Points", "laps": "Laps",
}
WEATHER_COLUMNS = {
    "air_temp_c": "AirTemp", "track_temp_c": "TrackTemp", "humidity_pct": "Humidity",
    "pressure_mbar": "Pressure", "rainfall": "Rainfall", "wind_direction_deg": "WindDirection",
    "wind_speed_ms": "WindSpeed",
}


class ArchivePending(Exception):
    """The archive has a schedule entry, but has not published the session."""


def archive_frame(rows, values, times):
    frame = pd.DataFrame([{target: row.get(source) for source, target in values.items()} for row in rows],
                         columns=list(values.values()))
    for source, target in times.items():
        frame[target] = pd.to_timedelta([row.get(source) for row in rows], unit="ns")
    return frame


def lap_frame(rows, drivers, stints):
    frame = archive_frame(rows, {"driver": "DriverNumber", **LAP_COLUMNS}, LAP_TIMES)
    by_driver = {}
    for stint in stints:
        if stint.get("from_ns") is not None:
            by_driver.setdefault(stint["driver"], []).append(stint)

    # The archive may supply zero for start_lap, including after a tyre change.
    def find_stint(row):
        start = row.get("start_ns")
        if start is None:
            start = row.get("end_ns")
        if start is None:
            return {}
        candidates = (
            stint for stint in by_driver.get(row["driver"], ())
            if stint["from_ns"] <= start and stint["compound"] == row.get("compound")
        )
        return max(candidates, key=lambda stint: stint["from_ns"], default={})

    matched = [find_stint(row) for row in rows]
    frame["Driver"] = [drivers[row["driver"]]["abbreviation"] for row in rows]
    frame["Team"] = [drivers[row["driver"]]["team_name"] for row in rows]
    frame["Stint"] = [stint.get("stint") for stint in matched]
    frame["FreshTyre"] = [stint.get("new") for stint in matched]
    return frame


class ArchiveSession:
    def __init__(self, season, round_number, code, diagnostics, expected_start=None, include_weather=True, event_name=None):
        self.diagnostics = diagnostics
        events = self.read(f"seasons/{season}/events")
        slug = SESSION_SLUGS[code.upper()]
        matches = [(event, session) for event in events if event["round"] == round_number and not event["is_testing"]
                   for session in event["sessions"] if session["slug"] == slug]
        if expected_start:
            start = pd.Timestamp(expected_start)
            matches = [(event, session) for event, session in matches
                       if abs(pd.Timestamp(session["start_utc"]) - start) <= pd.Timedelta(hours=6)]
        if not matches:
            raise ValueError("Archive session differs from the championship schedule")
        if len(matches) > 1 and event_name:
            matches = [(event, session) for event, session in matches
                       if event["name"].strip().casefold() == event_name.strip().casefold()]
        if len(matches) != 1:
            raise ValueError("Archive session match is ambiguous")
        event, session = matches[0]
        if session["status"] == "upcoming":
            raise ArchivePending()
        self.path = f"sessions/{season}/{quote(event['slug'], safe='')}/{slug}"
        metadata = self.read(self.path)
        if (metadata["year"], metadata["event_round"], metadata["slug"]) != (season, round_number, slug):
            raise ValueError("Archive session identity mismatch")
        if metadata["status"] != "archived":
            raise ValueError("Archive session status is unsupported")
        self.event = {"EventName": event["name"]}
        self.name = metadata["name"]

        raw_results = self.read(f"{self.path}/results")
        drivers = {row["driver_number"]: row for row in raw_results if row["abbreviation"]}
        raw_laps = self.read(f"{self.path}/laps")
        # A timing feed can include a car omitted from a provisional results table.
        if not set(row["driver"] for row in raw_laps).issubset(drivers):
            raise ValueError("Archive classification omits a timed driver")
        self.results = archive_frame(raw_results, RESULT_COLUMNS, {
            "time_ns": "Time", "q1_ns": "Q1", "q2_ns": "Q2", "q3_ns": "Q3",
        })
        self.laps = lap_frame(raw_laps, drivers, self.read(f"{self.path}/stints"))
        self.weather_data = archive_frame(self.read(f"{self.path}/weather"), WEATHER_COLUMNS, {
            "ts_ns": "Time",
        }) if include_weather else pd.DataFrame()
        messages = self.read(f"{self.path}/race-control")
        self.race_control_messages = archive_frame(messages, {
            "category": "Category", "message": "Message", "status": "Status", "flag": "Flag",
            "scope": "Scope", "sector": "Sector", "lap": "Lap",
        }, {"ts_ns": "Time"})
        timeline = self.read(f"{self.path}/timeline") if include_weather else {"periods": []}
        self.track_status = archive_frame(timeline["periods"], {
            "status": "Status",
        }, {"from_ns": "Time"})

    def read(self, path):
        response = self.diagnostics.get(
            requests.get, f"{BASE_URL}/{path}",
            headers={"Accept": "application/json", "User-Agent": "FormularWeb/1.0 (race analytics importer)"},
            timeout=(10, 25),
        )
        response.raise_for_status()
        return response.json()

    def lap_telemetry(self, lap):
        driver = quote(str(lap["DriverNumber"]), safe="")
        number = int(lap["LapNumber"])
        data = self.read(f"{self.path}/laps/{driver}/{number}/telemetry")
        samples = pd.DataFrame(data["samples"])
        if samples.empty:
            return pd.DataFrame(), pd.DataFrame()
        samples["Time"] = pd.to_timedelta(samples["ts_ns"] - data["lap"]["start_ns"], unit="ns")
        car = samples.rename(columns={
            "speed": "Speed", "rpm": "RPM", "gear": "nGear", "throttle": "Throttle",
            "brake": "Brake", "drs": "DRS",
        }).dropna(subset=["Speed"])
        positions = samples.rename(columns={"x": "X", "y": "Y"}).dropna(subset=["X", "Y"])
        return Telemetry(car).add_distance() if not car.empty else car, positions

    def get_circuit_info(self):
        track = self.read(f"{self.path}/track")
        corners = archive_frame(track["corners"], {
            "number": "Number", "letter": "Letter", "x": "X", "y": "Y", "angle": "Angle",
        }, {})
        return SimpleNamespace(corners=corners)
