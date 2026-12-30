import { createRoot } from 'react-dom/client';
import { readReplay } from '@/api/raceReplay';
import ReplayViewer from '@/pages/Race/ReplayViewer';
import '@/styles/design-tokens.css';
import '@/styles/fonts.css';

async function load(signal: AbortSignal) {
  const response = await fetch('/__replay/monza.json', { signal, cache: 'no-store', mode: 'same-origin' });
  return readReplay(response, '2024', '16');
}

createRoot(document.getElementById('root')!).render(
  <ReplayViewer title="意大利大奖赛" circuit="Monza" load={load} preview={{drivers:['LEC','PIA'], time:3212.649}} />,
);
