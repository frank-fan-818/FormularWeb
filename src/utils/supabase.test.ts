import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createSupabaseFetch,
  SUPABASE_QUERY_TIMEOUT_MS,
  SUPABASE_SERVICE_TIMEOUT_MS,
} from './supabase';

describe('createSupabaseFetch', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('applies 5s timeout to PostgREST queries and 10s timeout to auth/storage endpoints', async () => {
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout');
    const baseFetch = vi.fn(async () => new Response('{}', { status: 200 })) as unknown as typeof fetch;
    const wrappedFetch = createSupabaseFetch(baseFetch);

    await wrappedFetch('https://example.supabase.co/rest/v1/drivers?select=driver_id');
    expect(timeoutSpy).toHaveBeenLastCalledWith(SUPABASE_QUERY_TIMEOUT_MS);

    await wrappedFetch('https://example.supabase.co/auth/v1/user');
    expect(timeoutSpy).toHaveBeenLastCalledWith(SUPABASE_SERVICE_TIMEOUT_MS);

    await wrappedFetch('https://example.supabase.co/storage/v1/object/fastf1/race.json');
    expect(timeoutSpy).toHaveBeenLastCalledWith(SUPABASE_SERVICE_TIMEOUT_MS);
  });

  it('propagates caller abort signal when combined with the timeout signal', async () => {
    let receivedSignal: AbortSignal | null | undefined;
    const baseFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      receivedSignal = init?.signal;
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;

    const wrappedFetch = createSupabaseFetch(baseFetch);
    const caller = new AbortController();
    caller.abort('cancelled');

    await wrappedFetch('https://example.supabase.co/rest/v1/races', { signal: caller.signal });
    expect(receivedSignal?.aborted).toBe(true);
  });
});
