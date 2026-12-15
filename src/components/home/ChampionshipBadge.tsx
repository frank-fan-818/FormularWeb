import { useCallback, useState } from 'react';
import { useViewportActivation } from '@/hooks/race/useViewportActivation';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import type { ChampionshipStatus } from '@/utils/championship';

export default function ChampionshipBadge({ status, title }: { status: ChampionshipStatus; title: string }) {
  const [inView, setInView] = useState(false);
  const reducedMotion = useReducedMotion();
  const onActivate = useCallback(() => setInView(true), []);
  const badgeRef = useViewportActivation({
    enabled: !inView && !reducedMotion && (status.state === 'clinched' || status.state === 'champion'),
    onActivate,
    rootMargin: '0px',
  });

  if (status.state === 'unavailable') return <span className="standings-gap-f1">冠军状态待更新</span>;
  if (status.state === 'open') return <span className="standings-gap-f1">争冠未定 · 最多可追 {status.remainingPoints} 分</span>;

  return (
    <div ref={badgeRef} className="home-championship-badge" data-shine={inView || undefined}>
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M7 3h10v6a5 5 0 0 1-10 0V3Zm0 2H3v2a4 4 0 0 0 4 4m10-6h4v2a4 4 0 0 1-4 4m-5 3v5m-5 2h10" />
      </svg>
      <span>{title}{status.state === 'clinched' ? ' · 提前锁定' : ''}</span>
    </div>
  );
}
