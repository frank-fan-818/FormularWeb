import { describe, expect, it } from 'vitest';
import {
  hasCompleteSplitTelemetry,
  isCompleteFastF1Payload,
} from '../../scripts/fastf1-payload-completeness.ts';

const common = {
  season: '2026',
  round: '5',
  session: 'R',
  sessionResults: [{}],
  lapTimeSeries: [{}],
  tyreStrategies: [{}],
};

const raceIdentity = { season: '2026', round: '5', session: 'R' };

describe('isCompleteFastF1Payload', () => {
  it('requires practice times and sprint qualifying phase times, not just a roster', () => {
    expect(isCompleteFastF1Payload({ ...common, session: 'FP1' }, { ...raceIdentity, session: 'FP1' })).toBe(false);
    expect(isCompleteFastF1Payload({ ...common, session: 'FP1', classificationVersion: 1, sessionResults: [{ position: 1, time: '1:20.267' }] }, { ...raceIdentity, session: 'FP1' })).toBe(true);
    expect(isCompleteFastF1Payload({ ...common, session: 'SQ', qualifyingAnalysis: { bestLaps: [{}] } }, { ...raceIdentity, session: 'SQ' })).toBe(false);
  });

  it('accepts a completed untimed wet practice session only with explicit marker and chequered flag', () => {
    const untimedWetFp1 = {
      season: '2026',
      round: '21',
      session: 'FP1',
      classificationVersion: 1,
      noTimedLaps: true,
      sessionResults: [{ driver: 'GAS', position: null, time: '' }],
      lapTimeSeries: [],
      tyreStrategies: [{ driver: 'GAS', stints: [{ compound: 'WET' }] }],
      raceControlMessages: [{ category: 'Flag', flag: 'CHEQUERED', message: 'CHEQUERED FLAG' }],
    };
    const identity = { season: '2026', round: '21', session: 'FP1' };

    expect(isCompleteFastF1Payload(untimedWetFp1, identity)).toBe(true);
    expect(isCompleteFastF1Payload({ ...untimedWetFp1, noTimedLaps: false }, identity)).toBe(false);
    expect(isCompleteFastF1Payload({ ...untimedWetFp1, raceControlMessages: [] }, identity)).toBe(false);
    expect(isCompleteFastF1Payload({ ...untimedWetFp1, lapTimeSeries: [{}] }, identity)).toBe(false);
  });
  it('requires race weather and telemetry', () => {
    expect(isCompleteFastF1Payload(common, raceIdentity)).toBe(false);
    expect(isCompleteFastF1Payload({
      ...common,
      weather: { points: [{}] },
    }, raceIdentity, true)).toBe(true);
    expect(isCompleteFastF1Payload({
      ...common,
      weather: { points: [{}] },
      telemetry: { drivers: [{}] },
    }, raceIdentity)).toBe(true);
  });

  it('requires best laps for both qualifying naming formats', () => {
    const sprintQualifying = { ...common, session: 'SQ' };
    expect(isCompleteFastF1Payload(sprintQualifying, {
      ...raceIdentity, session: 'SQ',
    })).toBe(false);
    expect(isCompleteFastF1Payload({ ...common, session: 'SS' }, {
      ...raceIdentity, session: 'SS',
    })).toBe(false);
    expect(isCompleteFastF1Payload({
      ...sprintQualifying,
      qualifyingAnalysis: { bestLaps: [{}], phaseResults: [{ phases: { q1: { time: '1:20.267' } } }] },
    }, { ...raceIdentity, session: 'SQ' })).toBe(true);
  });

  it('rejects empty placeholder payloads', () => {
    expect(isCompleteFastF1Payload({}, raceIdentity)).toBe(false);
    expect(isCompleteFastF1Payload({}, { ...raceIdentity, session: 'S' })).toBe(false);
  });

  it('rejects a complete payload stored under another race identity', () => {
    const completeRace = {
      ...common,
      weather: { points: [{}] },
      telemetry: { drivers: [{}] },
    };
    expect(isCompleteFastF1Payload(completeRace, {
      ...raceIdentity, round: '6',
    })).toBe(false);
  });

  it('rejects split telemetry copied from another race', () => {
    const telemetry = {
      season: '2026',
      round: '5',
      session: 'R',
      telemetry: { drivers: [{}] },
    };
    expect(hasCompleteSplitTelemetry(telemetry, {
      season: '2026', round: '5', session: 'R',
    })).toBe(true);
    expect(hasCompleteSplitTelemetry(telemetry, {
      season: '2026', round: '6', session: 'R',
    })).toBe(false);
  });
});
