import { useCallback, useEffect, useRef } from 'react';
import { useCachedData } from './useCachedData';

const SUPABASE_METADATA_CACHE_DURATION = 24 * 60 * 60 * 1000;

interface UseSupabaseMetadataReturn<T> {
  data: T | null;
  loading: boolean;
  error: Error | null;
  isOffline: boolean;
  refetch: () => void;
}

export function useSupabaseMetadata<T>(
  cacheKey: string,
  fetchFn: (signal?: AbortSignal) => Promise<T>,
  enabled: boolean,
): UseSupabaseMetadataReturn<T> {
  const fetchFnRef = useRef(fetchFn);
  useEffect(() => {
    fetchFnRef.current = fetchFn;
  }, [fetchFn]);

  const stableFetchFn = useCallback((signal?: AbortSignal) => fetchFnRef.current(signal), []);

  return useCachedData(stableFetchFn, {
    cacheKey,
    cacheDuration: SUPABASE_METADATA_CACHE_DURATION,
    enabled,
    refreshOnMount: false,
  });
}
