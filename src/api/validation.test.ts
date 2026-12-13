import { describe, it, expect, vi, afterEach } from 'vitest';
import { z } from 'zod';
import { logger } from '@/utils/logger';
import { validateOrDefault, validateOrWarn } from './validation';

describe('validation helpers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const SampleSchema = z.object({
    id: z.string(),
    points: z.number(),
  });

  it('returns parsed data without warning when schema matches', () => {
    const warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const result = validateOrWarn(SampleSchema, { id: 'verstappen', points: 25 }, 'driver-sample');

    expect(result).toEqual({ id: 'verstappen', points: 25 });
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('logs a structured warning via logger and returns raw data on mismatch', () => {
    const warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const raw = { id: 'verstappen', points: 'invalid' };

    const result = validateOrWarn(SampleSchema, raw, 'driver-sample');

    expect(result).toBe(raw);
    expect(consoleWarnSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(expect.objectContaining({
      event: 'step',
      module: 'validation',
      function: 'validateOrWarn',
      input: 'driver-sample',
      status: 'failed',
      error: expect.stringContaining('points'),
    }));
  });

  it('returns parsed value or default value in validateOrDefault', () => {
    expect(validateOrDefault(SampleSchema, { id: 'norris', points: 18 }, { id: 'fallback', points: 0 }))
      .toEqual({ id: 'norris', points: 18 });
    expect(validateOrDefault(SampleSchema, { id: 'norris' }, { id: 'fallback', points: 0 }))
      .toEqual({ id: 'fallback', points: 0 });
  });
});
