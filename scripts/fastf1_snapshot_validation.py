"""Completeness contract for FastF1 analysis snapshots."""

from __future__ import annotations

from typing import Any

INCOMPLETE_SNAPSHOT_EXIT_CODE = 3


def _items(value: Any) -> list[Any]:
    return value if isinstance(value, list) else []


def _nested_items(payload: dict[str, Any], key: str) -> list[Any]:
    value = payload.get(key)
    return _items(value.get("drivers")) if isinstance(value, dict) else []


def has_chequered_flag(payload: dict[str, Any]) -> bool:
    return any(
        isinstance(message, dict)
        and (
            str(message.get("flag") or "").upper() == "CHEQUERED"
            or "CHEQUERED" in str(message.get("message") or "").upper()
        )
        for message in _items(payload.get("raceControlMessages"))
    )


def is_completed_untimed_practice(payload: dict[str, Any], session: str) -> bool:
    """Return True for a practice session that reached the chequered flag with zero timed laps."""
    if session.upper() not in {"FP1", "FP2", "FP3"}:
        return False
    if payload.get("noTimedLaps") is not True or payload.get("classificationVersion") != 1:
        return False
    if not _items(payload.get("sessionResults")) or _items(payload.get("lapTimeSeries")):
        return False
    if not has_chequered_flag(payload):
        return False
    weather = payload.get("weather")
    has_weather = isinstance(weather, dict) and bool(_items(weather.get("points")))
    return bool(_items(payload.get("tyreStrategies"))) or has_weather


def incomplete_snapshot_fields(
    payload: dict[str, Any],
    session: str,
    telemetry_payload: dict[str, Any] | None = None,
) -> list[str]:
    """Return required fields that are empty for a publishable analysis snapshot."""
    session_code = session.upper()
    if is_completed_untimed_practice(payload, session_code):
        return []
    missing = []

    for field in ("sessionResults", "lapTimeSeries", "tyreStrategies"):
        if not _items(payload.get(field)):
            missing.append(field)

    if session_code in {'FP1', 'FP2', 'FP3'} and not any(
        row.get('position') and row.get('time') for row in _items(payload.get('sessionResults'))
    ):
        missing.append('sessionResults.timing')
    if session_code in {'FP1', 'FP2', 'FP3'} and payload.get('classificationVersion') != 1:
        missing.append('classificationVersion')

    if session_code == "R":
        weather = payload.get("weather")
        if not isinstance(weather, dict) or not _items(weather.get("points")):
            missing.append("weather.points")

        telemetry_drivers = _nested_items(payload, "telemetry")
        if telemetry_payload:
            telemetry_drivers = telemetry_drivers or _nested_items(telemetry_payload, "telemetry")
        if not telemetry_drivers:
            missing.append("telemetry.drivers")

    if session_code in {"Q", "SQ", "SS"}:
        qualifying = payload.get("qualifyingAnalysis")
        if not isinstance(qualifying, dict) or not _items(qualifying.get("bestLaps")):
            missing.append("qualifyingAnalysis.bestLaps")

    if session_code in {'SQ', 'SS'}:
        qualifying = payload.get('qualifyingAnalysis') or {}
        if not any(
            phase.get('time')
            for row in _items(qualifying.get('phaseResults'))
            for phase in (row.get('phases') or {}).values()
        ):
            missing.append('qualifyingAnalysis.phaseResults')

    return missing
