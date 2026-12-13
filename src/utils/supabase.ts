import { createClient } from '@supabase/supabase-js';
import { logger } from '@/utils/logger';

import { isSupabaseConfigured, supabaseUrl, supabaseAnonKey } from './supabaseConfig';
export { isSupabaseConfigured } from './supabaseConfig';

export const SUPABASE_QUERY_TIMEOUT_MS = 5_000;
export const SUPABASE_SERVICE_TIMEOUT_MS = 10_000;

function resolveTimeoutMs(input: RequestInfo | URL): number {
  const url = typeof input === 'string'
    ? input
    : input instanceof URL
      ? input.href
      : input.url;

  if (/\/(?:auth|storage)\/v1\//.test(url)) {
    return SUPABASE_SERVICE_TIMEOUT_MS;
  }

  return SUPABASE_QUERY_TIMEOUT_MS;
}

export function createSupabaseFetch(baseFetch: typeof fetch = fetch): typeof fetch {
  return (input, init) => {
    const timeoutMs = resolveTimeoutMs(input);
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const callerSignal = init?.signal;

    let signal: AbortSignal = timeoutSignal;
    if (callerSignal) {
      signal = typeof AbortSignal.any === 'function'
        ? AbortSignal.any([callerSignal, timeoutSignal])
        : callerSignal;
    }

    return baseFetch(input, { ...init, signal });
  };
}

if (!isSupabaseConfigured) {
  logger.warn({
    event: 'entry',
    module: 'supabase',
    function: 'init',
    error: 'Supabase 配置缺失，请设置 VITE_SUPABASE_URL 和 VITE_SUPABASE_ANON_KEY 环境变量',
  });
}

export const supabase = createClient(
  isSupabaseConfigured ? supabaseUrl : 'https://example.supabase.co',
  isSupabaseConfigured ? supabaseAnonKey : 'placeholder-anon-key',
  {
    auth: {
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: 'pkce',
      persistSession: true,
    },
    global: {
      fetch: createSupabaseFetch(),
    },
  },
);
