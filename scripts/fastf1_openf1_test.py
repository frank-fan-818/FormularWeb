import unittest
from unittest.mock import Mock

import pandas as pd
import requests

from scripts.fastf1_openf1 import OpenF1Pending, OpenF1Session, deleted_laps, select_session, validate_timing


class OpenF1Tests(unittest.TestCase):
    def test_retry_exhaustion_is_a_fetch_error_rather_than_missing_data(self):
        session = OpenF1Session.__new__(OpenF1Session)
        for status in (408, 429, 503):
            with self.subTest(status=status):
                response = requests.Response()
                response.status_code = status
                session.diagnostics = Mock()
                session.diagnostics.get.return_value = response
                with self.assertRaises(requests.HTTPError):
                    session.read('session_result')

    def test_matches_the_session_on_the_scheduled_weekend(self):
        rows = [
            {"year": 2026, "session_name": "Practice 1", "date_start": "2026-11-06T15:30:00Z", "session_key": 11405},
            {"year": 2026, "session_name": "Practice 1", "date_start": "2026-11-20T00:30:00Z", "session_key": 11413},
        ]
        self.assertEqual(select_session(rows, 2026, "FP1", "2026-11-20T08:30:00+08:00")["session_key"], 11413)
        with self.assertRaises(OpenF1Pending):
            select_session(rows, 2026, "FP2", "2026-11-20T08:30:00+08:00")

    def test_reinstatement_restores_only_the_reported_driver_lap(self):
        rows = [
            {"date": "2026-11-07T19:40:00Z", "message": "CAR 18 (STR) LAP TIME 1:42.680 REINSTATED - LAP 4"},
            {"date": "2026-11-07T19:31:05Z", "message": "CAR 18 (STR) TIME 1:42.680 DELETED - DOUBLE YELLOW AT TURN 3 LAP 4 16:29:11"},
            {"date": "2026-11-07T19:31:33Z", "message": "CAR 51 (CAM) LAP DELETED - TRACK LIMITS AT TURN 4 LAP 4 16:29:11"},
        ]
        laps = [{"driver_number": 18, "lap_number": 3, "lap_duration": 102.68},
                {"driver_number": 18, "lap_number": 4, "lap_duration": 87.0}]
        self.assertEqual(set(deleted_laps(rows[:0:-1], laps)), {(18, 3), (51, 4)})
        self.assertEqual(set(deleted_laps(rows, laps)), {(51, 4)})

    def test_rejects_laps_with_partial_or_inconsistent_classification(self):
        results = [{"driver_number": 1, "number_of_laps": 3, "duration": 71.717}]
        laps = [{"driver_number": 1, "lap_number": n, "lap_duration": duration}
                for n, duration in [(1, None), (2, 71.717), (3, 73.0)]]
        validate_timing("FP1", results, laps, {})
        with self.assertRaises(OpenF1Pending):
            validate_timing("FP1", results, laps[:2], {})
        with self.assertRaises(OpenF1Pending):
            validate_timing("FP1", results, laps, {(1, 2): "deleted"})

    def test_preserves_untimed_out_laps_without_inventing_a_lap_time(self):
        session = OpenF1Session.__new__(OpenF1Session)
        session.origin = pd.Timestamp("2026-11-06T15:30:00Z")
        drivers = {1: {"name_acronym": "NOR", "team_name": "McLaren"}}
        lap = {"driver_number": 1, "lap_number": 1, "date_start": "2026-11-06T15:31:00Z",
               "lap_duration": None, "is_pit_out_lap": True}
        frame = session.lap_frame([lap], drivers, [], {}, [])
        self.assertTrue(pd.isna(frame.at[0, "LapTime"]))
        self.assertEqual(frame.at[0, "PitOutTime"], pd.Timedelta(minutes=1))
