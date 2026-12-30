import { useEffect, useRef, type MutableRefObject } from 'react';
import type { ReplayData, ReplayPoint } from '@/types/raceReplay';
import { positionAt, replayColor } from '@/utils/race/replay';

function trackGeometry(data: ReplayData, width: number, height: number) {
  const coords = [...data.track, ...data.pit];
  const xs = coords.map(([x]) => x);
  const ys = coords.map(([,y]) => y);
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  const w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
  const rotate = h > w;
  let availableHeight = height;
  const fit = () => Math.min((width - 60) / (rotate ? h : w), (availableHeight - 68) / (rotate ? w : h));
  let scale = fit();
  const project = ([x, y]: ReplayPoint): ReplayPoint => {
    const a = (x - x0 - w / 2) * scale, b = (y - y0 - h / 2) * scale;
    return [width/2 + (rotate ? -b : a), availableHeight/2 + (rotate ? a : b)];
  };
  // Leave the original large comparison in the corner only when the circuit clears it.
  const cornerFree = width > 510 && !coords.map(project).some(([x,y]) => x < width*0.04+202 && y > height*0.94-134);
  if (!cornerFree) {
    availableHeight -= 43;
    scale = fit();
  }
  const path = (coords: ReplayPoint[]) => {
    const line = new Path2D();
    coords.forEach((p, index) => index ? line.lineTo(...project(p)) : line.moveTo(...project(p)));
    return line;
  };
  const circuit = path(data.track);
  circuit.closePath();
  return { project, circuit, lane: path(data.pit), cornerFree, availableHeight };
}

function drawTrack(ctx: CanvasRenderingContext2D, data: ReplayData, geom: ReturnType<typeof trackGeometry>, small: boolean) {
  const { project, circuit, lane } = geom;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const thickness = small ? 0.66 : 1;
  for (const [line, color] of [[20,'#090c12'], [16, '#687388'], [13, '#282e3a'], [8, '#414b5d']] as const) {
    ctx.strokeStyle = color;
    ctx.lineWidth = line * thickness;
    ctx.stroke(circuit);
  }
  ctx.strokeStyle = '#a9b5cd';
  ctx.lineWidth = 2;
  ctx.setLineDash([3,4]);
  ctx.stroke(lane);
  ctx.setLineDash([]);
  const [fx,fy] = project(data.track[0]);
  ctx.save();
  ctx.translate(fx,fy);
  const [ax,ay] = project(data.track[1]);
  ctx.rotate(Math.atan2(ay-fy, ax-fx));
  ctx.scale(thickness,thickness);
  for (let i=-1;i<=0;i++) for (let j=-3;j<3;j++) {
    ctx.fillStyle = (i+j)%2 ? '#12151d' : '#fcfcff';
    ctx.fillRect(i*3,j*3,3.2,3.2);
  }
  ctx.restore();
  const signs: [string,number,number][] = [['S/F',fx,fy-19]];
  const path = data.track.map(project);
  const bounds = [ctx.canvas.width / ctx.getTransform().a, ctx.canvas.height / ctx.getTransform().d];
  data.turns.forEach(([number,x,y]) => {
    const [tx,ty] = project([x,y]);
    const offset = small ? 18 : 25;
    for (const [dx,dy] of [[0,-1],[0,1],[1,0],[-1,0],[1,-1],[-1,-1],[1,1],[-1,1]]) {
      const u = tx+dx*offset, v = ty+dy*offset;
      if (u < 15 || u > bounds[0]-15 || v < 12 || v > bounds[1]-12) continue;
      if (signs.some(([,a,b])=>Math.abs(a-u)<(small?50:35) && Math.abs(b-v)<24)) continue;
      if (path.some(([a,b])=>Math.abs(a-u)<(small?16:21) && Math.abs(b-v)<15)) continue;
      signs.push(['T'+number,u,v+4]);
      break;
    }
  });
  return signs;
}

interface TrackProps {
  data: ReplayData;
  selected: string[];
  clock: MutableRefObject<number>;
  playing: boolean;
  time: number;
}

export function ReplayTrack({ data, selected, clock, playing, time }: TrackProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pausedAt = playing ? null : time;
  useEffect(() => {
    const el = canvas.current!;
    const ctx = el.getContext('2d');
    if (!ctx) return;
    const style = getComputedStyle(el);
    const display = style.getPropertyValue('--font-display');
    const sans = style.getPropertyValue('--font-family');
    const selectedFont = `700 15px ${display}`;
    const driverFont = `700 13px ${display}`;
    const cornerFont = `600 12px ${sans}`;
    const background = document.createElement('canvas');
    const staticCtx = background.getContext('2d')!;
    const colors = new Map(data.cars.map(c => [c.id, replayColor(c)]));
    const cars = [...data.cars].sort((a,b) => Number(selected.includes(a.id)) - Number(selected.includes(b.id)));
    let geom: ReturnType<typeof trackGeometry>;
    let signs: ReturnType<typeof drawTrack>;
    const preferred = new Map<string, number>();
    let width: number;
    let height: number;
    let raf = 0;
    const draw = () => {
      const now = clock.current;
      const small = width < 500;
      ctx.clearRect(0,0,width,height);
      ctx.drawImage(background,0,0,width,height);
      const points = cars.flatMap(car => {
        const point = positionAt(car, now, data.step);
        return point ? [{ car, p: geom.project(point), color: colors.get(car.id)!, focus: selected.includes(car.id) }] : [];
      });
      const used: ReplayPoint[] = [];
      for (const { car, p:[x,y], focus, color } of points) {
        const radius = (focus ? 8 : 5) * (small ? 0.78 : 1);
        if (focus) {
          ctx.lineCap='round';
          ctx.lineWidth = radius * 0.85;
          ctx.strokeStyle = color;
          let prev: ReplayPoint = [x,y];
          for (let j = 1; j <= 10; j++) {
            const behind = positionAt(car, now - data.step*j, data.step);
            if (!behind) break;
            const next = geom.project(behind);
            ctx.globalAlpha = 0.8*(1-j/11);
            ctx.beginPath(); ctx.moveTo(...prev); ctx.lineTo(...next); ctx.stroke();
            prev = next;
          }
        }
        ctx.globalAlpha = focus ? 1 : 0.86;
        ctx.beginPath(); ctx.arc(x,y,radius,0,2*Math.PI);
        ctx.fillStyle = color; ctx.fill();
        ctx.lineWidth = focus ? 2 : 1.3;
        ctx.strokeStyle = focus ? '#fff' : '#0a0e14'; ctx.stroke();
      }
      ctx.globalAlpha = 1;
      for (const {car,p:[x,y],color,focus} of points.reverse()) {
        if (!focus && small) continue;
        const options = [[0,-31],[0,31],[38,-23],[-38,-23],[38,23],[-38,23],[48,0],[-48,0],[0,54],[0,-54]];
        const places = options.map(([dx,dy]): ReplayPoint =>
          [Math.max(24, Math.min(width-24, x+dx)),Math.max(14, Math.min(geom.availableHeight-14,y+dy))]);
        const previous = preferred.get(car.id) ?? 0;
        const available = ([a,b]: ReplayPoint) => !used.some(([u,v])=>Math.abs(a-u)<49 && Math.abs(b-v)<28)
          && !points.some(({p:[u,v]})=>Math.abs(a-u)<30 && Math.abs(b-v)<20);
        const place = available(places[previous]) ? places[previous] : places.find(available);
        if (!place && !focus) continue;
        if (place) preferred.set(car.id,places.indexOf(place));
        const [a,b] = place ?? places.find(([u,v])=>!used.some(([i,j])=>Math.abs(u-i)<49 && Math.abs(v-j)<28)) ?? places[0];
        used.push([a,b]);
        ctx.strokeStyle = focus ? color : '#656e80';
        ctx.lineWidth = focus ? 1.8 : 1;
        ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(a,b);ctx.stroke();
        ctx.beginPath();ctx.roundRect(a-22,b-11,44,22,5);
        ctx.fillStyle = focus ? '#fafbff' : '#151923';ctx.fill();
        if (focus) { ctx.fillStyle = color;ctx.fillRect(a-19,b-7,4,14); }
        ctx.fillStyle = focus ? '#101219' : '#c8d2e3';
        ctx.font = focus ? selectedFont : driverFont;
        ctx.fillText(car.id,Math.round(a)+(focus?3:0),Math.round(b)+(focus?5:4));
      }
      ctx.fillStyle = '#a6b1c5';
      ctx.font = cornerFont;
      for (const [label,x,y] of signs) {
        if (used.some(([u,v])=>Math.abs(x-u)<36 && Math.abs(y-4-v)<21)) continue;
        if (points.some(({p:[u,v]})=>Math.abs(x-u)<18 && Math.abs(y-4-v)<14)) continue;
        ctx.fillText(label,Math.round(x),Math.round(y));
      }
    };
    const resize = () => {
      width = el.clientWidth;
      height = el.clientHeight;
      if (!width || !height) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      el.width = background.width = Math.round(width*ratio);
      el.height = background.height = Math.round(height*ratio);
      for (const context of [ctx, staticCtx]) {
        context.scale(ratio,ratio);
        context.textAlign = 'center';
      }
      geom = trackGeometry(data,width,height);
      el.dataset.duel = geom.cornerFree ? 'corner' : 'below';
      signs = drawTrack(staticCtx,data,geom,width<500);
      draw();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    // A paused canvas won't repaint itself when the site's web fonts arrive.
    document.fonts.addEventListener('loadingdone', resize);
    const animate = () => { if (width && height) draw(); raf = requestAnimationFrame(animate); };
    if (playing) raf = requestAnimationFrame(animate);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener('loadingdone', resize);
      cancelAnimationFrame(raf);
    };
  }, [data, selected, clock, playing, pausedAt]);
  return <canvas className="rp-track" ref={canvas} aria-label="赛道和赛车位置，选中的车手带有白色标签和轨迹" />;
}
