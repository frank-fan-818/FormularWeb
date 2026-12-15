import { useEffect, useState } from 'react';

interface HeroCircuitOutline {
  width: string;
  height: string;
  path: string;
}

interface HeroCircuitStageProps {
  circuitId?: string;
  round?: string;
}

export default function HeroCircuitStage({ circuitId, round }: HeroCircuitStageProps) {
  const [outline, setOutline] = useState<HeroCircuitOutline | null>(null);

  useEffect(() => {
    if (!circuitId) {
      setOutline(null);
      return undefined;
    }
    let cancelled = false;
    void import('@/utils/circuitImageResolver')
      .then(({ resolveCircuitImageSvg }) => resolveCircuitImageSvg(circuitId, 'black-outline'))
      .then((svgText) => {
        if (cancelled) return;
        const path = svgText?.match(/<path[^>]*\sd=("|')([^"']+)\1/)?.[2];
        setOutline(path ? {
          width: svgText.match(/width=("|')([^"']+)\1/)?.[2] || '500',
          height: svgText.match(/height=("|')([^"']+)\1/)?.[2] || '500',
          path,
        } : null);
      })
      .catch(() => {
        if (!cancelled) setOutline(null);
      });
    return () => { cancelled = true; };
  }, [circuitId]);

  if (!outline) return null;

  return (
    <div className="home-circuit-stage" aria-hidden="true">
      <div className="home-circuit-badge">
        <strong>{round ? `R${round}` : ''}</strong>
      </div>
      <svg
        className="home-circuit-svg"
        viewBox={`0 0 ${outline.width} ${outline.height}`}
        preserveAspectRatio="xMidYMid meet"
      >
        <defs>
          <linearGradient id="home-circuit-prism" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.92" />
            <stop offset="62%" stopColor="#D1D5DB" stopOpacity="0.72" />
            <stop offset="100%" stopColor="#E10600" stopOpacity="0.95" />
          </linearGradient>
        </defs>
        <path className="home-circuit-halo" d={outline.path} />
        <path className="home-circuit-track" d={outline.path} pathLength={100} />
        <path className="home-circuit-pulse" d={outline.path} pathLength={100} />
      </svg>
    </div>
  );
}
