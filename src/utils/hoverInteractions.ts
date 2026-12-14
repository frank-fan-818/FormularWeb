import '@/styles/hover-interactions.css';

const GLOW_SELECTOR = [
  '.home-fact-tile',
  '.home-weekend-session',
  '.home-circuit-stage',
  '.home-prediction-strip',
  '.official-standings-card',
  '.product-metric',
  '.product-masthead',
  '.race-calendar-row',
  '.official-season-row',
  '.driver-lineup-card',
  '.constructor-profile-card',
  '.circuit-atlas-card',
  '.news-entry',
  '.pit-module',
  '.race-story-card',
  '.race-podium-driver',
  '.settings-card',
].join(',');

let initialized = false;

export function initHoverInteractions(): () => void {
  if (initialized || typeof window === 'undefined' || typeof document === 'undefined') {
    return () => undefined;
  }

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const finePointer = window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;
  if (reducedMotion || !finePointer) {
    return () => undefined;
  }

  initialized = true;
  let activeElement: HTMLElement | null = null;
  let activeHero: HTMLElement | null = null;
  let rafId: number | null = null;
  let lastX = 0;
  let lastY = 0;

  const clearActive = () => {
    if (activeElement) {
      activeElement.removeAttribute('data-glow-active');
      activeElement = null;
    }
  };

  const clearHero = () => {
    if (activeHero) {
      activeHero.style.setProperty('--pointer-active', '0');
      activeHero = null;
    }
  };

  const flush = () => {
    rafId = null;
    if (activeElement) {
      const rect = activeElement.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        activeElement.style.setProperty('--mx', `${(lastX - rect.left).toFixed(1)}px`);
        activeElement.style.setProperty('--my', `${(lastY - rect.top).toFixed(1)}px`);
      }
    }
    if (activeHero) {
      const rect = activeHero.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        activeHero.style.setProperty('--pointer-x', `${(((lastX - rect.left) / rect.width) * 100).toFixed(1)}%`);
        activeHero.style.setProperty('--pointer-y', `${(((lastY - rect.top) / rect.height) * 100).toFixed(1)}%`);
        activeHero.style.setProperty('--pointer-active', '1');
      }
    }
  };

  const handlePointerMove = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse') return;
    const el = event.target instanceof Element ? event.target : null;
    const target = el?.closest<HTMLElement>(GLOW_SELECTOR) ?? null;
    const hero = el?.closest<HTMLElement>('.home-command-surface') ?? null;

    if (target !== activeElement) {
      clearActive();
      if (target) {
        activeElement = target;
        activeElement.setAttribute('data-glow-active', 'true');
      }
    }

    if (hero !== activeHero) {
      clearHero();
      if (hero) activeHero = hero;
    }

    if (!activeElement && !activeHero) return;
    lastX = event.clientX;
    lastY = event.clientY;
    if (rafId === null) {
      rafId = window.requestAnimationFrame(flush);
    }
  };

  const handleWindowLeave = () => {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    clearActive();
    clearHero();
  };

  document.addEventListener('pointermove', handlePointerMove, { passive: true });
  document.addEventListener('pointerleave', handleWindowLeave, { passive: true });
  window.addEventListener('blur', handleWindowLeave, { passive: true });

  return () => {
    initialized = false;
    handleWindowLeave();
    document.removeEventListener('pointermove', handlePointerMove);
    document.removeEventListener('pointerleave', handleWindowLeave);
    window.removeEventListener('blur', handleWindowLeave);
  };
}
