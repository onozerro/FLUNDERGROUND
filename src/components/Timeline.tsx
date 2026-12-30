import { memo, PointerEvent as RPE, useEffect, useRef, useState } from "react";
import { addTrack, copy, cut, deleteRange, duplicate, importFiles, paste, pickFiles, processClip, remove, removeTrack, snapTime, split, updateClip } from "../actions";
import { seek, toggleMonitor } from "../audio/engine";
import { checkpoint, edit, patch, projectStore, samples, transport, ui, useMic, useProject, useTransport, useUi } from "../store";
import { Clip, PEAK_BLOCK, Track } from "../types";
import { cn } from "../utils/cn";
import { Button, Icon, Meter, Slider } from "./common";

const ROW = 96;
const HEAD = typeof window !== "undefined" && window.innerWidth < 640 ? 150 : 208;

/** Pointer drag helper. */
function drag(e: RPE, onMove: (dx: number, dy: number, ev: PointerEvent) => void, onUp?: (moved: boolean) => void) {
  const x = e.clientX, y = e.clientY;
  let moved = false;
  const move = (ev: PointerEvent) => {
    if (!moved && Math.hypot(ev.clientX - x, ev.clientY - y) < 3) return;
    moved = true;
    onMove(ev.clientX - x, ev.clientY - y, ev);
  };
  const up = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    onUp?.(moved);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
}

const Wave = memo(function Wave({ clip, width }: { clip: Clip; width: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const s = samples.get(clip.sampleId);
    if (!c || !s) return;
    const w = Math.max(1, Math.min(8000, Math.round(width))), h = ROW - 26;
    c.width = w;
    c.height = h;
    const g = c.getContext("2d")!;
    g.fillStyle = "rgba(255,255,255,0.65)";
    const from = (clip.offset * s.sr) / PEAK_BLOCK, per = (clip.length * s.sr) / PEAK_BLOCK / w;
    for (let x = 0; x < w; x++) {
      let max = 0;
      const a = Math.floor(from + x * per), b = Math.max(a + 1, Math.floor(from + (x + 1) * per));
      for (let i = a; i < b && i < s.peaks.length; i++) if (s.peaks[i] > max) max = s.peaks[i];
      const v = Math.max(0.5, Math.min(1, max * clip.gain) * (h / 2 - 1));
      g.fillRect(x, h / 2 - v, 1, v * 2);
    }
  }, [clip.sampleId, clip.offset, clip.length, clip.gain, width]);
  return <canvas ref={ref} className="pointer-events-none absolute bottom-0.5 left-0 h-[70px] w-full" />;
});

function ClipView({ clip, selected, pps }: { clip: Clip; selected: boolean; pps: number }) {
  const sample = samples.get(clip.sampleId);
  const width = clip.length * pps;

  const down = (e: RPE, mode: "move" | "left" | "right" | "fadeIn" | "fadeOut") => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const u = ui.get();
    ui.set({ track: clip.trackId });
    if (u.tool === "cut") {
      const rect = (e.currentTarget as HTMLElement).closest("[data-clip]")!.getBoundingClientRect();
      const t = clip.start + (e.clientX - rect.left) / pps;
      return split(e.altKey ? t : snapTime(t), [clip.id]);
    }
    let sel = u.selected;
    if (e.shiftKey || e.ctrlKey || e.metaKey) sel = sel.includes(clip.id) ? sel.filter((x) => x !== clip.id) : [...sel, clip.id];
    else if (!sel.includes(clip.id)) sel = [clip.id];
    ui.set({ selected: sel });

    const origin = new Map(projectStore.get().p.clips.filter((c) => sel.includes(c.id) || c.id === clip.id).map((c) => [c.id, c]));
    const rows = projectStore.get().p.tracks.map((t) => t.id);
    let saved = false;
    drag(
      e,
      (dx, dy, ev) => {
        if (!saved) { checkpoint(); saved = true; }
        const dt = dx / pps;
        const snap = (t: number) => (ev.altKey ? Math.max(0, t) : snapTime(t));
        const max = sample ? sample.l.length / sample.sr : 1e9;
        patch((p) => ({
          ...p,
          clips: p.clips.map((c) => {
            const o = origin.get(c.id);
            if (!o) return c;
            if (mode === "move") {
              const delta = snap(clip.start + dt) - clip.start;
              const row = Math.max(0, Math.min(rows.length - 1, rows.indexOf(o.trackId) + Math.round(dy / ROW)));
              return { ...o, start: Math.max(0, o.start + delta), trackId: rows[row] };
            }
            if (c.id !== clip.id) return c;
            if (mode === "left") {
              let d = snap(o.start + dt) - o.start;
              d = Math.max(-o.offset, -o.start, Math.min(o.length - 0.02, d));
              return { ...o, start: o.start + d, offset: o.offset + d, length: o.length - d, fadeIn: Math.min(o.fadeIn, o.length - d) };
            }
            if (mode === "right") {
              const length = Math.max(0.02, Math.min(max - o.offset, snap(o.start + o.length + dt) - o.start));
              return { ...o, length, fadeOut: Math.min(o.fadeOut, length) };
            }
            if (mode === "fadeIn") return { ...o, fadeIn: Math.max(0, Math.min(o.length, o.fadeIn + dt)) };
            return { ...o, fadeOut: Math.max(0, Math.min(o.length, o.fadeOut - dt)) };
          }),
        }));
      },
      (moved) => {
        if (!moved && mode === "move" && !e.shiftKey && !e.ctrlKey && !e.metaKey) ui.set({ selected: [clip.id] });
      },
    );
  };

  const fi = clip.fadeIn * pps, fo = clip.fadeOut * pps;
  return (
    <div
      data-clip
      onPointerDown={(e) => down(e, "move")}
      className={cn("group absolute top-1 bottom-1 overflow-hidden rounded border bg-neutral-700/70", selected ? "z-10 border-amber-400 bg-amber-900/50" : "border-neutral-600")}
      style={{ left: clip.start * pps, width: Math.max(3, width) }}
    >
      <div className="pointer-events-none truncate px-1.5 pt-0.5 text-[11px] text-neutral-300">{sample?.name}</div>
      <Wave clip={clip} width={width} />
      <svg className="pointer-events-none absolute inset-0 h-full w-full" preserveAspectRatio="none">
        {fi > 0 && <line x1="0" y1="100%" x2={fi} y2="0" stroke="#fbbf24" strokeWidth="1" />}
        {fo > 0 && <line x1={width - fo} y1="0" x2={width} y2="100%" stroke="#fbbf24" strokeWidth="1" />}
      </svg>
      <div title="Обрезать начало" onPointerDown={(e) => down(e, "left")} className="absolute bottom-0 left-0 top-3 w-2 cursor-ew-resize hover:bg-white/30" />
      <div title="Обрезать конец" onPointerDown={(e) => down(e, "right")} className="absolute bottom-0 right-0 top-3 w-2 cursor-ew-resize hover:bg-white/30" />
      <div title="Плавный вход" onPointerDown={(e) => down(e, "fadeIn")} className="absolute top-0 h-3 w-3 cursor-pointer rounded-br bg-amber-400 opacity-0 group-hover:opacity-90" style={{ left: Math.min(fi, width - 24) }} />
      <div title="Плавный выход" onPointerDown={(e) => down(e, "fadeOut")} className="absolute top-0 h-3 w-3 cursor-pointer rounded-bl bg-amber-400 opacity-0 group-hover:opacity-90" style={{ right: Math.min(fo, width - 24) }} />
    </div>
  );
}

function TrackHead({ track }: { track: Track }) {
  const u = useUi();
  const mic = useMic();
  const peak = useTransport((s) => s.peaks[track.id] || 0);
  const set = (p: Partial<Track>) => patch((q) => ({ ...q, tracks: q.tracks.map((t) => (t.id === track.id ? { ...t, ...p } : t)) }));
  const small = "h-6 w-7 px-0 text-xs font-semibold";
  return (
    <div
      onPointerDown={() => ui.set({ track: track.id })}
      className={cn("sticky left-0 z-20 flex shrink-0 gap-2 border-b border-r border-neutral-800 px-2 py-1.5", u.track === track.id ? "bg-neutral-800" : "bg-neutral-900")}
      style={{ width: HEAD, height: ROW }}
    >
      <div className="flex min-w-0 flex-1 flex-col justify-between">
        <div className="group flex items-center">
          <input
            aria-label="Название дорожки" value={track.name} onChange={(e) => set({ name: e.target.value })}
            className="min-w-0 flex-1 rounded bg-transparent px-1 text-[13px] font-medium outline-none focus:bg-neutral-950"
          />
          <button title="Удалить дорожку" aria-label="Удалить дорожку" onClick={() => removeTrack(track.id)} className="px-1 text-neutral-500 opacity-40 hover:text-red-400 group-hover:opacity-100"><Icon name="x" className="h-3 w-3" /></button>
        </div>
        <div className="flex gap-1">
          <Button title="Записывать на эту дорожку" onClick={() => patch((q) => ({ ...q, tracks: q.tracks.map((t) => ({ ...t, arm: t.id === track.id && !t.arm })) }))} className={cn(small, track.arm && "bg-red-600 text-white hover:bg-red-500")}>R</Button>
          <Button title="Слышать себя через эффекты этой дорожки (в наушниках)" onClick={() => void toggleMonitor(track.id)} className={cn(small, track.monitor && mic.on && "bg-emerald-500 text-neutral-950 hover:bg-emerald-400")}><Icon name="phones" className="h-3.5 w-3.5" /></Button>
          <Button title="Выключить звук" onClick={() => set({ mute: !track.mute })} className={cn(small, track.mute && "bg-amber-400 text-neutral-950 hover:bg-amber-300")}>M</Button>
          <Button title="Соло" onClick={() => set({ solo: !track.solo })} className={cn(small, track.solo && "bg-sky-400 text-neutral-950 hover:bg-sky-300")}>S</Button>
        </div>
        <div className="flex items-center gap-1.5">
          <Slider title="Громкость (двойной клик — 0 дБ)" value={track.volume} def={0.8531} onChange={(v) => set({ volume: v })} />
          <Slider title={`Панорама ${Math.round((track.pan - 0.5) * 200)}`} value={track.pan} def={0.5} onChange={(v) => set({ pan: v })} className="!w-12 shrink-0" />
        </div>
      </div>
      <Meter vertical level={peak} />
    </div>
  );
}

function Playhead({ scroller }: { scroller: React.RefObject<HTMLDivElement | null> }) {
  const pos = useTransport((s) => s.pos);
  const playing = useTransport((s) => s.playing);
  const pps = useUi().pps;
  useEffect(() => {
    const el = scroller.current;
    if (!el || !playing) return;
    const x = pos * pps;
    const view = el.clientWidth - HEAD;
    if (x > el.scrollLeft + view - 40 || x < el.scrollLeft) el.scrollLeft = Math.max(0, x - 60);
  }, [pos, playing, pps, scroller]);
  return <div className="pointer-events-none absolute bottom-0 top-0 z-[15] w-px bg-white" style={{ left: HEAD + pos * pps }} />;
}

function RecordingBlock({ pps, row }: { pps: number; row: number }) {
  const recording = useTransport((s) => s.recording);
  const start = useTransport((s) => s.recStart);
  const length = useTransport((s) => s.recLength);
  if (!recording || row < 0) return null;
  return <div className="pointer-events-none absolute z-[5] rounded border border-red-500 bg-red-500/30" style={{ left: HEAD + start * pps, width: length * pps, top: 28 + row * ROW + 4, height: ROW - 8 }} />;
}

export default function Timeline() {
  const p = useProject();
  const u = useUi();
  const scroller = useRef<HTMLDivElement>(null);
  const [viewW, setViewW] = useState(1200);
  const { pps } = u;
  const beat = 60 / p.bpm;
  const end = Math.max(30, ...p.clips.map((c) => c.start + c.length), p.loop.end) + 30;
  const width = Math.max(end * pps, viewW - HEAD);
  const barPx = beat * 4 * pps;
  const labelEvery = Math.max(1, 2 ** Math.ceil(Math.log2(40 / barPx)));

  useEffect(() => {
    const el = scroller.current!;
    const ro = new ResizeObserver(() => setViewW(el.clientWidth));
    ro.observe(el);
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const old = ui.get().pps;
      const next = Math.max(4, Math.min(600, old * Math.exp(-e.deltaY * 0.0025)));
      const x = e.clientX - el.getBoundingClientRect().left - HEAD;
      const t = (el.scrollLeft + x) / old;
      ui.set({ pps: next });
      requestAnimationFrame(() => (el.scrollLeft = t * next - x));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => { ro.disconnect(); el.removeEventListener("wheel", wheel); };
  }, []);

  const timeAt = (clientX: number, el: Element) => Math.max(0, (clientX - el.getBoundingClientRect().left) / pps);

  const rulerDown = (e: RPE) => {
    const el = e.currentTarget;
    const a = timeAt(e.clientX, el);
    drag(
      e,
      (_dx, _dy, ev) => {
        const b = timeAt(ev.clientX, el);
        const s = ev.altKey ? Math.min(a, b) : snapTime(Math.min(a, b));
        const f = ev.altKey ? Math.max(a, b) : snapTime(Math.max(a, b));
        if (f > s) patch((q) => ({ ...q, loop: { on: true, start: s, end: f } }));
      },
      (moved) => !moved && seek(e.altKey ? a : snapTime(a)),
    );
  };

  const laneDown = (e: RPE, trackId: string) => {
    if (e.button !== 0) return;
    ui.set({ track: trackId, selected: [] });
    if (e.pointerType !== "touch") seek(snapTime(timeAt(e.clientX, e.currentTarget)));
  };

  const drop = (e: React.DragEvent, trackId?: string) => {
    e.preventDefault();
    e.stopPropagation();
    const at = trackId ? snapTime(timeAt(e.clientX, e.currentTarget)) : undefined;
    void importFiles([...e.dataTransfer.files], trackId, at);
  };

  const zoom = (k: number) => ui.set({ pps: Math.max(4, Math.min(600, pps * k)) });
  const grid = barPx / 4 > 10 ? beat * pps : barPx * labelEvery;

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <div ref={scroller} className="min-h-0 flex-1 overflow-auto" onDragOver={(e) => e.preventDefault()} onDrop={(e) => drop(e)}>
        <div className="relative" style={{ width: HEAD + width, minHeight: "100%" }}>
          <div className="sticky top-0 z-30 flex h-7 border-b border-neutral-800 bg-neutral-900">
            <div className="sticky left-0 z-10 flex shrink-0 items-center gap-1 border-r border-neutral-800 bg-neutral-900 px-2" style={{ width: HEAD }}>
              <span className="mr-auto text-[11px] text-neutral-500">Масштаб</span>
              <button aria-label="Отдалить" className="w-6 rounded bg-neutral-800 text-sm hover:bg-neutral-700" onClick={() => zoom(0.7)}>−</button>
              <button aria-label="Приблизить" className="w-6 rounded bg-neutral-800 text-sm hover:bg-neutral-700" onClick={() => zoom(1.4)}>+</button>
            </div>
            <div className="relative cursor-pointer touch-none overflow-hidden" style={{ width }} onPointerDown={rulerDown}>
              {p.loop.end > p.loop.start && (
                <div className={cn("absolute inset-y-0", p.loop.on ? "bg-amber-400/30" : "bg-neutral-600/30")} style={{ left: p.loop.start * pps, width: (p.loop.end - p.loop.start) * pps }} />
              )}
              {Array.from({ length: Math.min(2000, Math.ceil(width / (barPx * labelEvery))) }, (_, i) => (
                <div key={i} className="absolute inset-y-0 border-l border-neutral-700 pl-1 text-[11px] leading-7 text-neutral-500" style={{ left: i * labelEvery * barPx }}>
                  {i * labelEvery + 1}
                </div>
              ))}
            </div>
          </div>

          {p.tracks.map((t) => (
            <div key={t.id} className="flex">
              <TrackHead track={t} />
              <div
                className={cn("relative border-b border-neutral-800", u.track === t.id && "bg-white/[0.02]", u.tool === "cut" && "cursor-crosshair")}
                style={{
                  width, height: ROW,
                  backgroundImage: `repeating-linear-gradient(to right, rgba(255,255,255,0.08) 0 1px, transparent 1px ${barPx * labelEvery}px), repeating-linear-gradient(to right, rgba(255,255,255,0.03) 0 1px, transparent 1px ${grid}px)`,
                }}
                onPointerDown={(e) => laneDown(e, t.id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => drop(e, t.id)}
              >
                {p.clips.filter((c) => c.trackId === t.id).map((c) => (
                  <ClipView key={c.id} clip={c} pps={pps} selected={u.selected.includes(c.id)} />
                ))}
              </div>
            </div>
          ))}

          <div className="sticky left-0 flex w-fit flex-wrap items-center gap-2 p-3">
            <Button onClick={addTrack}><Icon name="plus" /> Дорожка</Button>
            {p.clips.length === 0 && (
              <>
                <Button onClick={() => pickFiles("audio/*", (f) => void importFiles(f))}>Загрузить бит</Button>
                <span className="text-xs text-neutral-500">или перетащите аудиофайл / .flmrack сюда</span>
              </>
            )}
          </div>

          <RecordingBlock pps={pps} row={p.tracks.findIndex((t) => t.arm)} />
          <Playhead scroller={scroller} />
        </div>
      </div>
      <ClipBar />
    </div>
  );
}

function ClipBar() {
  const p = useProject();
  const u = useUi();
  const clips = p.clips.filter((c) => u.selected.includes(c.id));
  const one = clips.length === 1 ? clips[0] : null;
  const range = p.loop.end - p.loop.start > 0.01 && p.loop.on;
  return (
    <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-1.5 border-t border-neutral-800 px-3 py-1.5 text-xs text-neutral-400 max-md:flex-nowrap max-md:overflow-x-auto max-md:[&>*]:shrink-0">
      <Button title="Разрезать по курсору (S)" onClick={() => split(transport.get().pos)}><Icon name="scissors" /> Разрезать</Button>
      <ClipButtons disabled={!clips.length} />
      {one && (
        <>
          <label className="ml-2 flex items-center gap-2">
            Громкость клипа
            <Slider className="!w-24" min={0} max={2} value={one.gain} def={1} onChange={(v) => updateClip(one.id, { gain: v }, `gain${one.id}`)} />
            <span className="w-14 tabular-nums">{one.gain > 0 ? `${(20 * Math.log10(one.gain)).toFixed(1)} дБ` : "−∞"}</span>
          </label>
          <ProcessButtons id={one.id} />
        </>
      )}
      {range && (
        <span className="ml-auto flex items-center gap-1.5">
          Диапазон:
          <RangeButtons />
          <button title="Убрать диапазон" aria-label="Убрать диапазон" className="text-neutral-500 hover:text-neutral-200" onClick={() => edit((q) => ({ ...q, loop: { on: false, start: 0, end: 0 } }))}><Icon name="x" /></button>
        </span>
      )}
    </div>
  );
}

function ClipButtons({ disabled }: { disabled: boolean }) {
  return (
    <>
      <Button disabled={disabled} title="Ctrl+X" onClick={cut}>Вырезать</Button>
      <Button disabled={disabled} title="Ctrl+C" onClick={copy}>Копировать</Button>
      <Button title="Ctrl+V — вставить на курсор" onClick={() => paste()}>Вставить</Button>
      <Button disabled={disabled} title="Ctrl+D" onClick={duplicate}>Дубль</Button>
      <Button disabled={disabled} title="Delete" onClick={remove}>Удалить</Button>
    </>
  );
}
function ProcessButtons({ id }: { id: string }) {
  return (
    <>
      <Button onClick={() => processClip(id, "normalize")}>Нормализовать</Button>
      <Button onClick={() => processClip(id, "reverse")}>Реверс</Button>
    </>
  );
}
function RangeButtons() {
  return (
    <>
      <Button title="Вырезать диапазон на выбранной дорожке" onClick={() => deleteRange(false, false)}>Очистить на дорожке</Button>
      <Button title="Удалить кусок на всех дорожках и сдвинуть остальное влево" onClick={() => deleteRange(true, true)}>Вырезать со сдвигом</Button>
    </>
  );
}
