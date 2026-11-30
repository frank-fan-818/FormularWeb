import unittest
from unittest.mock import patch

from scripts.fastf1_archive import ArchivePending, ArchiveSession, lap_frame


class ArchiveTests(unittest.TestCase):
    def test_same_compound_pit_stop_starts_a_second_stint(self):
        drivers = {'1': {'abbreviation': 'NOR', 'team_name': 'McLaren'}}
        laps = [
            {'driver': '1', 'lap': 1, 'start_ns': 10, 'end_ns': 100,
             'lap_time_ns': 90, 'compound': 'SOFT', 'tyre_age': 4, 'deleted': False},
            {'driver': '1', 'lap': 2, 'start_ns': 100, 'end_ns': 200,
             'lap_time_ns': 100, 'compound': 'SOFT', 'tyre_age': 1, 'deleted': False},
        ]
        stints = [
            {'driver': '1', 'stint': 1, 'from_ns': 0, 'compound': 'SOFT', 'new': False},
            {'driver': '1', 'stint': 2, 'from_ns': 98, 'compound': 'SOFT', 'new': True},
        ]
        result = lap_frame(laps, drivers, stints)
        self.assertEqual(result['Stint'].tolist(), [1, 2])
        self.assertEqual(result['FreshTyre'].tolist(), [False, True])
        self.assertEqual(result['Deleted'].tolist(), [False, False])

    def test_unarchived_session_can_wait_only_after_its_identity_is_matched(self):
        event = {'round': 21, 'is_testing': False, 'sessions': [{
            'slug': 'practice-1', 'start_utc': '2026-11-20T00:30:00Z', 'status': 'upcoming',
        }]}
        with patch.object(ArchiveSession, 'read', return_value=[event]) as read:
            with self.assertRaises(ArchivePending):
                ArchiveSession(2026, 21, 'FP1', None, '2026-11-20T00:30:00Z')
            read.assert_called_once_with('seasons/2026/events')
            with self.assertRaisesRegex(ValueError, 'differs from the championship schedule'):
                ArchiveSession(2026, 21, 'FP1', None, '2026-11-27T00:30:00Z')

    def test_round_reuse_selects_the_session_at_the_championship_date(self):
        events = [
            {'round': 20, 'name': 'Brazilian Grand Prix', 'is_testing': False, 'sessions': [{
                'slug': 'race', 'start_utc': '2026-11-08T17:00:00Z', 'status': 'missing',
            }]},
            {'round': 20, 'name': 'São Paulo Grand Prix', 'is_testing': False, 'sessions': [{
                'slug': 'race', 'start_utc': '2026-11-08T17:00:00Z', 'status': 'upcoming',
            }]},
        ]
        with patch.object(ArchiveSession, 'read', return_value=events):
            with self.assertRaises(ArchivePending):
                ArchiveSession(2026, 20, 'R', None, '2026-11-08T17:00:00Z', event_name='São Paulo Grand Prix')
            with self.assertRaisesRegex(ValueError, 'match is ambiguous'):
                ArchiveSession(2026, 20, 'R', None)
