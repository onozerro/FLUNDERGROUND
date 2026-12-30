import { useState } from "react";
import { exportRack, importFiles, pickFiles, rackOf, setRack } from "../actions";
import { BUILTIN_RACKS, moduleName, newModule, NOTE_NAMES, ParamSpec, SPEC_LIST, SPECS } from "../rack/specs";
import { patch, ui, useProject, useTransport, useUi } from "../store";
import { Module, uid } from "../types";
import { cn } from "../utils/cn";
import { Button, Icon, Meter, Slider } from "./common";

const menuIndex = (v: number, n: number) => Math.min(n - 1, Math.max(0, Math.floor(v * (n - 1) + 0.002)));
const menuValue = (i: number, n: number) => (i === 0 ? 0 : i === n - 1 ? 1 : (i + 0.01) / (n - 1));

function Row({ label, value, spec, onChange }: { label: string; value: number; spec: ParamSpec; onChange: (v: number) => void }) {
  if (spec.kind === "toggle")
    return (
      <label className="flex items-center justify-between gap-2 py-0.5 text-xs">
        <span className="text-neutral-400">{label}</span>
        <input type="checkbox" checked={value >= 0.5} onChange={(e) => onChange(e.target.checked ? 1 : 0)} className="accent-amber-400" />
      </label>
    );
  if (spec.kind === "menu") {
    const items = spec.items!;
    return (
      <label className="flex items-center justify-between gap-2 py-0.5 text-xs">
        <span className="text-neutral-400">{label}</span>
        <select value={menuIndex(value, items.length)} onChange={(e) => onChange(menuValue(+e.target.value, items.length))} className="rounded bg-neutral-800 px-1 py-0.5 outline-none">
          {items.map((it, i) => <option key={it} value={i}>{it}</option>)}
        </select>
      </label>
    );
  }
  return (
    <div className="grid grid-cols-[84px_1fr_62px] items-center gap-2 text-xs">
      <span className="truncate text-neutral-400" title={label}>{label}</span>
      <Slider title={label} value={value} def={spec.def} onChange={onChange} />
      <span className="truncate text-right tabular-nums text-neutral-300">{spec.fmt?.(value)}</span>
    </div>
  );
}

const SCALES = { Мажор: [0, 2, 4, 5, 7, 9, 11], Минор: [0, 2, 3, 5, 7, 8, 10], Хроматика: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] };

function ScaleEditor({ notes, onChange }: { notes: boolean[]; onChange: (n: boolean[]) => void }) {
  const [key, setKey] = useState(0);
  return (
    <div className="space-y-1.5 py-1">
      <div className="flex flex-wrap items-center gap-1">
        <span className="mr-1 text-xs text-neutral-400">Тональность</span>
        <select value={key} onChange={(e) => setKey(+e.target.value)} className="rounded bg-neutral-800 px-1 py-0.5 text-xs">
          {NOTE_NAMES.map((n, i) => <option key={n} value={i}>{n}</option>)}
        </select>
        {Object.entries(SCALES).map(([name, steps]) => (
          <button key={name} className="rounded bg-neutral-800 px-1.5 py-0.5 text-xs hover:bg-neutral-700" onClick={() => onChange(NOTE_NAMES.map((_, i) => steps.includes((i - key + 12) % 12)))}>{name}</button>
        ))}
      </div>
      <div className="grid grid-cols-12 gap-px">
        {NOTE_NAMES.map((n, i) => (
          <button key={n} aria-pressed={notes[i]} onClick={() => onChange(notes.map((v, k) => (k === i ? !v : v)))} className={cn("h-7 rounded-sm text-[10px]", notes[i] ? "bg-amber-400 text-neutral-950" : "bg-neutral-800 text-neutral-500")}>{n}</button>
        ))}
      </div>
    </div>
  );
}

function ModuleCard({ m, index, count, target, open, toggle }: { m: Module; index: number; count: number; target: string; open: boolean; toggle: () => void }) {
  const spec = SPECS.get(m.type);
  const on = m.params[0] >= 0.5;
  const change = (fn: (m: Module) => Module, tag = "") => setRack(target, (r) => r.map((x) => (x.uid === m.uid ? fn(x) : x)), tag);
  const param = (i: number, v: number) => change((x) => {
    const params = [...x.params];
    params[i] = v;
    return { ...x, params };
  }, `${m.uid}:${i}`);
  const move = (d: number) => setRack(target, (r) => {
    const a = [...r];
    [a[index], a[index + d]] = [a[index + d], a[index]];
    return a;
  });
  const iconBtn = "rounded p-1 text-neutral-500 hover:bg-neutral-700 hover:text-neutral-100 disabled:opacity-20";

  return (
    <div className="rounded-md border border-neutral-800 bg-neutral-900">
      <div className="flex items-center gap-1 px-1.5 py-1">
        <button title={on ? "Выключить" : "Включить"} aria-label="Вкл/выкл" onClick={() => param(0, on ? 0 : 1)} className={cn("rounded p-1", on && spec ? "text-amber-400" : "text-neutral-600")}><Icon name="power" /></button>
        <button onClick={toggle} className={cn("min-w-0 flex-1 truncate text-left text-[13px] font-medium", !on && "text-neutral-500")}>
          {moduleName(m.type)}
          {m.preset && <span className="ml-1.5 font-normal text-neutral-500">{m.preset}</span>}
        </button>
        <button className={iconBtn} disabled={index === 0} onClick={() => move(-1)} aria-label="Выше"><Icon name="up" className="h-3.5 w-3.5" /></button>
        <button className={iconBtn} disabled={index === count - 1} onClick={() => move(1)} aria-label="Ниже"><Icon name="down" className="h-3.5 w-3.5" /></button>
        <button className={iconBtn} onClick={() => setRack(target, (r) => r.filter((x) => x.uid !== m.uid))} aria-label="Удалить модуль"><Icon name="x" className="h-3.5 w-3.5" /></button>
      </div>
      {!spec && <p className="px-2.5 pb-2 text-xs text-amber-500/80">Этот модуль не эмулируется: сигнал проходит без изменений, настройки сохраняются.</p>}
      {open && spec && (
        <div className="space-y-1 border-t border-neutral-800 px-2.5 py-2">
          {spec.note && <p className="text-[11px] text-neutral-500">{spec.note}</p>}
          {m.type === 25 && <ScaleEditor notes={m.notes ?? []} onChange={(notes) => change((x) => ({ ...x, notes }))} />}
          {m.type === 45 && (
            <ScaleEditor
              notes={m.params.slice(1, 13).map((v) => v > 0.5)}
              onChange={(n) => change((x) => ({ ...x, params: x.params.map((v, i) => (i >= 1 && i <= 12 ? (n[i - 1] ? 1 : 0) : v)) }))}
            />
          )}
          {spec.params.map((ps, i) => (i === 0 || ps.kind === "hidden" ? null : <Row key={i} label={ps.name} spec={ps} value={m.params[i] ?? ps.def} onChange={(v) => param(i, v)} />))}
          <div className="mt-2 space-y-1 border-t border-neutral-800 pt-2">
            {([["Выход", 0, (v: number) => `${(40 * v - 20).toFixed(1)} дБ`, 0.5], ["Dry / Wet", 1, (v: number) => `${Math.round(v * 100)}%`, 1]] as const).map(([name, i, fmt, def]) => (
              <Row key={name} label={name} value={m.common[i]} spec={{ name, def, kind: "slider", fmt }} onChange={(v) => change((x) => {
                const common = [...x.common] as Module["common"];
                common[i] = v;
                return { ...x, common };
              }, `${m.uid}:c${i}`)} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function Rack() {
  const p = useProject();
  const u = useUi();
  const [open, setOpen] = useState<string[]>([]);
  const target = u.track !== "master" && p.tracks.some((t) => t.id === u.track) ? u.track : "master";
  const name = target === "master" ? "Мастер" : p.tracks.find((t) => t.id === target)!.name;
  const rack = rackOf(p, target);
  const peak = useTransport((s) => s.peaks.master || 0);
  const select = "h-8 min-w-0 flex-1 rounded-md bg-neutral-800 px-2 text-[13px] outline-none";

  return (
    <aside className="flex w-full shrink-0 flex-col border-neutral-800 bg-neutral-950 max-md:h-[45%] max-md:border-t md:w-80 md:border-l">
      <div className="space-y-2 border-b border-neutral-800 p-2.5">
        <div className="flex items-center gap-1.5">
          <span className="min-w-0 flex-1 truncate text-sm font-semibold">Рак: {name}</span>
          <Button active={target === "master"} onClick={() => ui.set({ track: "master" })} className="h-7 text-xs">Мастер</Button>
          <Button title="Закрыть рак" onClick={() => ui.set({ rackOpen: false })} className="h-7 w-7 px-0 md:hidden"><Icon name="x" /></Button>
        </div>
        <div className="flex gap-1.5">
          <Button className="flex-1" title="Загрузить .flmrack или .flmpst из FL Studio Mobile" onClick={() => pickFiles(".flmrack,.flmpst,.flm", (f) => void importFiles(f, target))}>Открыть пресет</Button>
          <Button className="flex-1" title="Сохранить рак в .flmrack" onClick={() => exportRack(target)}>Сохранить .flmrack</Button>
        </div>
        <div className="flex gap-1.5">
          <select className={select} value="" aria-label="Добавить эффект" onChange={(e) => {
            const m = newModule(+e.target.value);
            setRack(target, (r) => [...r, m]);
            setOpen((o) => [...o, m.uid]);
            e.target.blur();
          }}>
            <option value="" disabled>+ Эффект</option>
            {SPEC_LIST.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select className={select} value="" aria-label="Готовые раки" onChange={(e) => {
            const preset = BUILTIN_RACKS[+e.target.value];
            setRack(target, () => preset.make());
            e.target.blur();
          }}>
            <option value="" disabled>Готовые раки</option>
            {BUILTIN_RACKS.map((r, i) => <option key={r.name} value={i}>{r.name}</option>)}
          </select>
        </div>
      </div>

      <div
        className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2.5"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); void importFiles([...e.dataTransfer.files], target); }}
      >
        {rack.map((m, i) => (
          <ModuleCard key={m.uid} m={m} index={i} count={rack.length} target={target} open={open.includes(m.uid)} toggle={() => setOpen((o) => (o.includes(m.uid) ? o.filter((x) => x !== m.uid) : [...o, m.uid]))} />
        ))}
        {!rack.length && <p className="px-1 py-6 text-center text-xs leading-relaxed text-neutral-500">Эффектов нет. Добавьте свой или перетащите сюда пресет .flmrack из FL Studio Mobile.</p>}
        {rack.length > 0 && (
          <button className="w-full py-1 text-xs text-neutral-500 hover:text-neutral-300" onClick={() => {
            const copy = rack.map((m) => ({ ...m, uid: uid(), params: [...m.params] }));
            setRack(target, () => (rack.every((m) => m.params[0] < 0.5) ? copy.map((m) => ({ ...m, params: [1, ...m.params.slice(1)] })) : copy.map((m) => ({ ...m, params: [0, ...m.params.slice(1)] }))));
          }}>
            {rack.every((m) => m.params[0] < 0.5) ? "Включить все эффекты" : "Обойти все эффекты (сравнить)"}
          </button>
        )}
      </div>

      {target === "master" && (
        <div className="space-y-1.5 border-t border-neutral-800 p-2.5">
          <div className="flex items-center gap-2 text-xs text-neutral-400">
            Мастер
            <Slider title="Громкость мастера" value={p.master.volume} def={0.8531} onChange={(v) => patch((q) => ({ ...q, master: { ...q.master, volume: v } }))} />
          </div>
          <Meter level={peak} />
        </div>
      )}
    </aside>
  );
}
