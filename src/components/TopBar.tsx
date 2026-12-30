import { useEffect, useRef, useState } from "react";
import { pickFiles, importFiles, addTrack } from "../actions";
import { record, stop, togglePlay } from "../audio/engine";
import { download } from "../audio/wav";
import { packProject } from "../project";
import { edit, emptyProject, patch, projectStore, redo, replaceProject, toast, ui, undo, useMic, useProject, useTransport, useUi } from "../store";
import { Button, Icon, Meter } from "./common";

const fmtTime = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, "0")}`;

function Position({ bpm }: { bpm: number }) {
  const pos = useTransport((s) => s.pos);
  const count = useTransport((s) => s.count);
  const beats = (pos * bpm) / 60;
  return (
    <div className="w-28 text-center leading-tight tabular-nums">
      {count > 0 ? (
        <div className="text-base font-semibold text-red-400">{Math.ceil((count * bpm) / 60)}</div>
      ) : (
        <>
          <div className="text-sm font-medium">{fmtTime(pos)}</div>
          <div className="text-[11px] text-neutral-500">такт {Math.floor(beats / 4) + 1}.{Math.floor(beats % 4) + 1}</div>
        </>
      )}
    </div>
  );
}

function Tempo() {
  const bpm = useProject().bpm;
  const [text, setText] = useState(String(bpm));
  useEffect(() => setText(String(bpm)), [bpm]);
  const taps = useRef<number[]>([]);
  const set = (v: number) => v >= 40 && v <= 300 && edit((p) => ({ ...p, bpm: v }), "bpm");
  const tap = () => {
    const now = performance.now();
    taps.current = [...taps.current.filter((t) => now - t < 2500), now].slice(-6);
    const a = taps.current;
    if (a.length > 2) set(Math.round((60000 * (a.length - 1)) / (a[a.length - 1] - a[0])));
  };
  return (
    <div className="flex items-center gap-1">
      <input
        aria-label="Темп BPM" value={text} inputMode="decimal"
        onChange={(e) => setText(e.target.value)}
        onBlur={() => { set(+text.replace(",", ".")); setText(String(projectStore.get().p.bpm)); }}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        className="h-8 w-14 rounded-md bg-neutral-800 text-center text-[13px] tabular-nums outline-none focus:ring-1 focus:ring-neutral-500"
      />
      <Button title="Нажимайте в такт, чтобы задать темп" onClick={tap} className="px-2 text-xs">BPM</Button>
    </div>
  );
}

export default function TopBar() {
  const p = useProject();
  const u = useUi();
  const mic = useMic();
  const playing = useTransport((s) => s.playing);
  const recording = useTransport((s) => s.recording);
  const input = useTransport((s) => s.input);
  const master = useTransport((s) => s.peaks.master || 0);

  const newProject = () => {
    if (projectStore.get().p.clips.length && !window.confirm("Начать новый проект? Несохранённое будет потеряно.")) return;
    stop();
    const next = emptyProject();
    replaceProject(next);
    ui.set({ selected: [], track: next.tracks[1].id });
  };

  return (
    <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-neutral-800 px-3 py-2 max-md:flex-nowrap max-md:overflow-x-auto max-md:[&>*]:shrink-0">
      <input
        aria-label="Название проекта" value={p.name}
        onChange={(e) => patch((q) => ({ ...q, name: e.target.value }))}
        className="w-36 rounded bg-transparent px-1 text-sm font-semibold outline-none focus:bg-neutral-800"
      />

      <div className="flex items-center gap-1">
        <Button title="Играть / стоп (Пробел)" active={playing && !recording} onClick={togglePlay} className="w-10"><Icon name={playing ? "stop" : "play"} /></Button>
        <Button title="Запись (R)" onClick={() => void record()} className={recording ? "w-10 bg-red-600 text-white hover:bg-red-500" : "w-10 text-red-400"}><Icon name="rec" /></Button>
        <Position bpm={p.bpm} />
        <Button title="Петля (L)" active={p.loop.on} onClick={() => patch((q) => ({ ...q, loop: { ...q.loop, on: !q.loop.on } }))}><Icon name="loop" /></Button>
        <Button title="Метроном (M)" active={p.metronome} onClick={() => patch((q) => ({ ...q, metronome: !q.metronome }))}><Icon name="metro" /></Button>
      </div>

      <Tempo />

      <div className="flex items-center gap-1">
        <Button title="Выделение (V)" active={u.tool === "select"} onClick={() => ui.set({ tool: "select" })}><Icon name="cursor" /></Button>
        <Button title="Ножницы: клик по клипу режет его (C)" active={u.tool === "cut"} onClick={() => ui.set({ tool: "cut" })}><Icon name="scissors" /></Button>
        <select
          aria-label="Шаг сетки" value={u.snap} onChange={(e) => { const snap = +e.target.value; ui.set({ snap, snapEnabled: snap > 0 }); e.target.blur(); }}
          className="h-8 rounded-md bg-neutral-800 px-1.5 text-[13px] outline-none"
        >
          <option value={4}>Сетка: такт</option>
          <option value={1}>Сетка: 1/4</option>
          <option value={0.5}>Сетка: 1/8</option>
          <option value={0.25}>Сетка: 1/16</option>
          <option value={0}>Без сетки</option>
        </select>
        <Button
          title={u.snapEnabled ? "Отключить автопривязку к сетке" : "Включить автопривязку к сетке"}
          active={u.snapEnabled}
          onClick={() => ui.set({ snapEnabled: !u.snapEnabled, snap: u.snap || 1 })}
        >
          {u.snapEnabled ? "Привязка" : "Свободно"}
        </Button>
        <Button title="Отменить (Ctrl+Z)" onClick={undo}><Icon name="undo" /></Button>
        <Button title="Повторить (Ctrl+Y)" onClick={redo}><Icon name="redo" /></Button>
      </div>

      <div className="ml-auto flex items-center gap-1 md:flex-wrap">
        <Button onClick={() => ui.set({ modal: "mic" })} title="Настройки микрофона">
          <Icon name="mic" className={mic.on ? "text-emerald-400" : ""} />
          <span className="w-12"><Meter level={mic.on ? input : 0} /></span>
        </Button>
        <Button title="Бит, вокал, .flmrack, .flm, проект" onClick={() => pickFiles("audio/*,.wav,.mp3,.ogg,.flac,.m4a,.flm,.flmrack,.flmpst,.hdstudio", (f) => void importFiles(f))}>Импорт</Button>
        <Button onClick={addTrack} title="Добавить дорожку"><Icon name="plus" /> Дорожка</Button>
        <Button title="Новый проект" onClick={newProject}>Новый</Button>
        <Button title="Сохранить проект в файл (Ctrl+S)" onClick={() => { download(packProject(), `${p.name || "project"}.hdstudio`); toast("Проект сохранён"); }}>Сохранить</Button>
        <Button onClick={() => ui.set({ modal: "export" })} className="bg-amber-400 font-medium text-neutral-950 hover:bg-amber-300">Экспорт</Button>
        <Button title="Горячие клавиши" onClick={() => ui.set({ modal: "help" })} className="w-8 px-0">?</Button>
        <Button title="Рак эффектов" active={u.rackOpen} onClick={() => ui.set({ rackOpen: !u.rackOpen })}><Icon name="sliders" /></Button>
        <span className="h-7"><span className="flex h-full"><Meter vertical level={master} /></span></span>
      </div>
    </header>
  );
}
