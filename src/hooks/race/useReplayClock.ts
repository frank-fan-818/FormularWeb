import { useCallback, useEffect, useRef, useState } from 'react';

export function useReplayClock(duration: number, initial: number) {
  const clock = useRef(initial);
  const [time, setTime] = useState(initial);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(4);

  const seek = useCallback((value: number) => {
    clock.current = Math.max(0, Math.min(value, duration));
    setPlaying(false);
    setTime(clock.current);
  }, [duration]);

  const toggle = useCallback(() => {
    if (clock.current >= duration) seek(0);
    if (playing) setTime(clock.current);
    setPlaying(!playing);
  }, [duration, playing, seek]);

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let rendered = last;
    let frame: number;
    const tick = (now: number) => {
      clock.current = Math.min(duration, clock.current + speed * Math.max(0, now - last) / 1000);
      last = now;
      if (clock.current >= duration) return seek(duration);
      // The map consumes clock.current each frame. Refresh the timing tower at 10 Hz.
      if (now - rendered >= 100) {
        rendered = now;
        setTime(clock.current);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    const pauseHidden = () => { if (document.hidden) seek(clock.current); };
    document.addEventListener('visibilitychange', pauseHidden);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', pauseHidden);
    };
  }, [duration, playing, seek, speed]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.repeat ||
          (event.target instanceof HTMLElement && event.target.closest('button,select,input,a,textarea,[contenteditable],[role="tab"],[role="dialog"]'))) return;
      if (event.code === 'Space') toggle();
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') seek(clock.current + (event.key === 'ArrowLeft' ? -5 : 5));
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [seek, toggle]);
  return { time, clock, playing, toggle, seek, speed, setSpeed };
}
