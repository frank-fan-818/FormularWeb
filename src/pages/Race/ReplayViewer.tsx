import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { CaretRightFilled, FullscreenExitOutlined, FullscreenOutlined, PauseOutlined, StepBackwardFilled, StepForwardFilled } from '@ant-design/icons';
import { PitwallMark, PitwallWordmark } from '@/components/PitwallMark';
import { useRaceReplay, type ReplayLoader } from '@/hooks/race/useRaceReplay';
import { useReplayClock } from '@/hooks/race/useReplayClock';
import type { ReplayData, ReplayCar } from '@/types/raceReplay';
import {
  activeFlag, flagLabels, gridLeaders, currentLap, lapTime, lineGap, replayClock, replayColor,
  replayEvents, replayOrder, telemetryAt, toggleDriver, twoDigits, type ReplayRow,
} from '@/utils/race/replay';
import { ReplayTrack } from './shared/components/ReplayTrack';
import './styles/replay.css';

const team = (car: ReplayCar) => ({ '--team': replayColor(car) } as CSSProperties);

function TimingTower({ order, selected, onSelect }: { order: ReplayRow[]; selected: string[]; onSelect: (id: string) => void }) {
  const [interval, setIntervalMode] = useState(false);
  return <aside className="rp-panel rp-tower" aria-label="动态排名">
    <div className="rp-tower-title"><h2>比赛排名</h2>
      <div className="rp-switch">
        <button aria-pressed={!interval} onClick={() => setIntervalMode(false)}>距榜首</button>
        <button aria-pressed={interval} onClick={() => setIntervalMode(true)}>距前车</button>
      </div>
    </div>
    <div className="rp-row rp-columns"><span>位次</span><span>车手</span><span>差距</span><span>轮胎</span><span>胎龄</span><span>进站</span><span>上圈</span></div>
    {order.map(({ car, retired, finish, gap, interval: ahead, last, pit, stops, age, compound }, i) => {
      const delta = car.dns ? '未发车' : retired ? '退赛' : pit ? 'PIT' : i === 0 ? (finish ? '完赛' : '领先') : (interval ? ahead : gap) ?? '—';
      return <button type="button" key={car.id} className="rp-row rp-driver" style={team(car)}
        aria-label={`追踪 ${car.id} ${car.name}`} aria-pressed={selected.includes(car.id)}
        data-out={retired} disabled={car.dns} onClick={() => onSelect(car.id)}>
        <span>{retired ? '—' : i+1}</span><b>{car.id}</b><span className={pit ? 'rp-pitting' : ''}>{delta}</span>
        <span className="rp-tyre" data-type={compound}>{pit ? '–' : compound}</span><span>{pit ? '—' : age}</span>
        <span>{stops}</span><span>{lapTime(last)}</span>
      </button>;
    })}
    <div className="rp-hint">点击车手追踪或取消 · 最多同时追踪两人</div>
  </aside>;
}

function Telemetry({ row, time, step }: { row?: ReplayRow; time: number; step: number }) {
  if (!row) return <div className="rp-slot rp-panel">从排名中选择车手</div>;
  const {car, rank, retired, finish, pit} = row;
  const sample = telemetryAt(car,time,step);
  return <article className="rp-panel rp-focus" style={team(car)} aria-label={car.id+' 遥测'}>
    <div className="rp-focus-title">
      <b>{car.id}</b><span>{retired ? '退赛' : finish ? '冲线' : pit ? 'PIT' : 'P'+rank}</span>
      <small>{car.team}</small>
    </div>
    <div className="rp-metrics">
      <div className="rp-speed"><strong>{sample?.speed ?? '—'}</strong><small>km/h</small></div>
      <div className="rp-gear">{sample ? sample.gear || 'N' : '—'}<small>挡</small></div>
      <div className="rp-inputs">
        <div><span>油门</span><div><i style={{width: (sample?.throttle ?? 0)+'%'}} /></div><span>{sample ? sample.throttle+'%' : '—'}</span></div>
        <div><span>刹车</span><div><i style={{width: sample?.brake ? '100%' : '0%'}} /></div><span>{sample ? sample.brake ? '制动' : '松开' : '—'}</span></div>
      </div>
    </div>
  </article>;
}

interface ReplayViewProps {
  title: string;
  circuit: string;
  preview?: { drivers: string[]; time: number };
}

function Playback({ data, title, circuit, preview }: ReplayViewProps & {data: ReplayData}) {
  const root = useRef<HTMLDivElement>(null);
  const events = useMemo(() => replayEvents(data), [data]);
  const [selected, setSelected] = useState(() => preview?.drivers ?? gridLeaders(data));
  const [fullscreen, setFullscreen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const {clock, playing, time, speed, seek, setSpeed, toggle} = useReplayClock(data.duration, preview?.time ?? 0);
  const order = replayOrder(data.cars,time);
  const lap = currentLap(data.laps,time);
  const focus = selected.map(id => order.find(s => s.car.id===id)!);
  const pair = focus.length === 2 && !focus.some(r => r.retired) ? lineGap(focus[0].car,focus[1].car,time) : null;
  const pit = order.filter(r => r.pit);
  const flag = activeFlag(data.flags, time);
  const status = time >= data.duration ? '比赛结束' : time >= data.laps[data.laps.length-1] ? '方格旗' :
    flag ? flagLabels[flag] :
    pit.length ? pit.slice(0,2).map(r => r.car.id).join(' / ')+' 进站' : '绿旗';
  const current = events.filter(e => e.time <= time).pop();
  const playLabel = playing ? '暂停' : time >= data.duration ? '重播' : '播放';
  useEffect(() => {
    const sync = () => setFullscreen(document.fullscreenElement === root.current);
    document.addEventListener('fullscreenchange',sync);
    return () => document.removeEventListener('fullscreenchange',sync);
  }, []);
  const enterFullscreen = async () => {
    if (fullscreen) return document.exitFullscreen();
    if (expanded) return setExpanded(false);
    try { await root.current!.requestFullscreen(); } catch { setExpanded(true); }
  };
  useEffect(() => {
    if (!expanded) return;
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setExpanded(false); };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [expanded]);
  const mode = expanded ? 'rp-expanded' : fullscreen || preview ? 'rp-preview' : 'rp-embedded';
  return <div ref={root} className={'rp-shell dark-mode ' + mode}>
    <section className="rp-view" aria-label="比赛回放">
    <header className="rp-head">
      {(preview || fullscreen || expanded) && <div className="rp-brand"><PitwallMark size={30}/><PitwallWordmark /></div>}
      <div className="rp-event">{preview && <div className="rp-flag"/>}
        <h1 title={title}>{title}</h1><span>{data.season} · R{data.round} · {circuit.toUpperCase()}</span>
      </div>
      <button className="rp-full" aria-label={fullscreen||expanded ? '退出全屏' : '全屏'} onClick={() => void enterFullscreen()}>
        {fullscreen||expanded ? <FullscreenExitOutlined/> : <FullscreenOutlined/>}
      </button>
    </header>
    <div className="rp-stage">
      <div className="rp-left">
        <section className="rp-panel rp-map">
          <div className="rp-heading">
            <div className="rp-lap">LAP <strong>{twoDigits(lap)}</strong> / {data.laps.length}</div>
            <div className="rp-signal" data-flag={flag} data-pit={pit.length>0}>{status}</div>
          </div>
          <div className="rp-field">
            <ReplayTrack data={data} selected={selected} playing={playing} clock={clock} time={time} />
            <div className="rp-duel">
              {pair ? <><small>L{pair.lap} · 过线差距</small>
                <strong>{pair.gap}<em>s</em></strong><span>{pair.first} 领先 {selected.find(id => id!==pair.first)}</span></>
                : <><small>{circuit.toUpperCase()}</small><span>{!selected.length ? '全场视角' : '车手追踪'}</span></>}
            </div>
          </div>
        </section>
        <div className="rp-comparison">
          {[0,1].map(i => <Telemetry key={i} row={focus[i]} time={time} step={data.step}/>)}
        </div>
        <section className="rp-panel rp-transport" aria-label="回放控制">
          <div className="rp-controls">
            <button aria-label="上一圈" disabled={time===0} onClick={() => seek(data.laps[lap-3] ?? 0)}><StepBackwardFilled/></button>
            <button aria-label={playLabel} className="rp-play" onClick={toggle}>
              {playing ? <PauseOutlined/> : <CaretRightFilled/>}<span>{playLabel}</span>
            </button>
            <button aria-label="下一圈" disabled={time>=data.duration} onClick={() => seek(lap===data.laps.length ? data.duration : data.laps[lap-1])}><StepForwardFilled/></button>
            <select aria-label="播放倍速" value={speed} onChange={e=>setSpeed(Number(e.target.value))}>
              {[1,2,4,10,20,50].map(v=><option key={v} value={v}>{v}×</option>)}
            </select>
            <div className="rp-clock">{replayClock(time)}<span> / {replayClock(data.duration)}</span></div>
          </div>
          <div className="rp-scrub">
            <input type="range" min={0} max={data.duration} step="0.001" value={time} aria-label="回放进度"
              aria-valuetext={`第${lap}圈 ${replayClock(time)}`} onChange={e=>seek(e.target.valueAsNumber)}
              onKeyDown={e=>{if (e.key==='ArrowLeft'||e.key==='ArrowRight') {e.preventDefault();seek(time+(e.key==='ArrowLeft'?-5:5));}}}
              style={{'--progress': 100*time/data.duration+'%'} as CSSProperties} />
            <div>{data.flags.map(([a,b,kind], i) => <span key={i} data-flag={kind}
              style={{left: 100*a/data.duration+'%', width: 100*(Math.min(b,data.duration)-a)/data.duration+'%'}}/>)}
              {events.slice(1).map(e=><i key={e.label+e.time} style={{left: (100*e.time/data.duration)+'%'}}/>)}</div>
          </div>
          <div className="rp-events">
            {events.map(e=><button key={e.label+e.time} aria-current={current===e && time-e.time<35}
              onClick={()=>seek(e.time)}><span>L{e.lap}</span>{e.label}</button>)}
          </div>
        </section>
      </div>
      <TimingTower order={order} selected={selected} onSelect={id=>setSelected(ids=>toggleDriver(ids,id))}/>
    </div>
    <footer><span>FastF1 · 赛道计时 · 位置每 {data.step} 秒采样并插值</span><span>空格 播放 / 暂停 · ← → 前后 5 秒</span></footer>
    </section>
  </div>;
}

export default function ReplayViewer({ load, ...props }: ReplayViewProps & { load: ReplayLoader }) {
  const { data, failed, retry } = useRaceReplay(load);
  if (data) return <Playback data={data} {...props} />;
  return <div className="rp-status" role={failed ? 'alert' : 'status'}>
    <PitwallMark size={36}/>
    <strong>{props.title}</strong>
    {failed ? '回放读取失败，请检查网络后重试。' : data===null ? '本站暂无完整的位置和计时数据。' : '正在加载比赛回放…'}
    {(failed || data===null) && <button onClick={retry}>重试</button>}
  </div>;
}
