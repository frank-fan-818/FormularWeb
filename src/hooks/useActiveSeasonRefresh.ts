import { useEffect } from 'react';
import { getSeasonCacheDuration, isActiveSeason } from '@/utils/currentSeason';

// Refresh only mounted, visible views. Tabs returning after a race should not
// have to wait for the next timer tick. The data hooks handle the initial load.
export function useActiveSeasonRefresh(season: string, refresh: () => void, enabled = true) {
  useEffect(() => {
    if (!enabled || !isActiveSeason(season) || typeof window === 'undefined') return;

    const interval = getSeasonCacheDuration(season);
    const update = () => {
      if (!document.hidden && navigator.onLine !== false) refresh();
    };
    const timer = window.setInterval(update, interval);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [season, enabled, refresh]);
}
