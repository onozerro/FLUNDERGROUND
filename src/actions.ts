/* Editing operations: cut / copy / paste / split / import. */
import { addSample, decodeFile, record, stop, togglePlay } from "./audio/engine";
import { openProject } from "./project";
import { readFlm, writeRack } from "./rack/flm";
import { download } from "./audio/wav";
import { moduleName, SPECS } from "./rack/specs";
import { edit, newTrack, projectStore, samples, toast, transport, ui } from "./store";
import { Clip, Module, Project, uid } from "./types";

const project = () => projectStore.get().p;
const selected = () => {
  const s = new Set(ui.get().selected);
  return project().clips.filter((c) => s.has(c.id));
};

export function snapTime(t: number, force = false) {
  const { snap, snapEnabled } = ui.get();
  if ((!snapEnabled || !snap) && !force) return Math.max(0, t);
  const step = (60 / project().bpm) * (snap || 1);
  return Math.max(0, Math.round(t / step) * step);
}

function splitClip(c: Clip, at: number): Clip[] {
  const k = at - c.start;
  if (k <= 0.005 || k >= c.length - 0.005) return [c];
  return [
    { ...c, length: k, fadeOut: 0, fadeIn: Math.min(c.fadeIn, k) },
    { ...c, id: uid(), start: at, offset: c.offset + k, length: c.length - k, fadeIn: 0, fadeOut: Math.min(c.fadeOut, c.length - k) },
  ];
}

export function split(at: number, ids?: string[]) {
  let targets = ids ?? ui.get().selected;
  const under = project().clips.filter((c) => at > c.start && at < c.start + c.length);
  if (!under.some((c) => targets.includes(c.id))) targets = under.map((c) => c.id);
  if (!targets.length) return toast("Под курсором нет клипов");
  edit((p) => ({ ...p, clips: p.clips.flatMap((c) => (targets.includes(c.id) ? splitClip(c, at) : [c])) }));
}

let clipboard: Clip[] = [];
export function copy() {
  const sel = selected();
  if (!sel.length) return;
  clipboard = sel.map((c) => ({ ...c }));
  toast(`Скопировано: ${sel.length}`);
}
export function remove() {
  const ids = new Set(ui.get().selected);
  if (!ids.size) return;
  edit((p) => ({ ...p, clips: p.clips.filter((c) => !ids.has(c.id)) }));
  ui.set({ selected: [] });
}
export function cut() {
  copy();
  remove();
}
export function paste(at = transport.get().pos) {
  if (!clipboard.length) return;
  const first = Math.min(...clipboard.map((c) => c.start));
  const tracks = project().tracks;
  const oneTrack = new Set(clipboard.map((c) => c.trackId)).size === 1;
  const target = tracks.find((t) => t.id === ui.get().track)?.id;
  const added = clipboard.map((c) => ({
    ...c, id: uid(), start: at + c.start - first,
    trackId: oneTrack && target ? target : tracks.some((t) => t.id === c.trackId) ? c.trackId : tracks[0].id,
  }));
  edit((p) => ({ ...p, clips: [...p.clips, ...added] }));
  ui.set({ selected: added.map((c) => c.id) });
}
export function duplicate() {
  const sel = selected();
  if (!sel.length) return;
  const from = Math.min(...sel.map((c) => c.start));
  const to = Math.max(...sel.map((c) => c.start + c.length));
  const added = sel.map((c) => ({ ...c, id: uid(), start: c.start + (to - from) }));
  edit((p) => ({ ...p, clips: [...p.clips, ...added] }));
  ui.set({ selected: added.map((c) => c.id) });
}
export const selectAll = () => ui.set({ selected: project().clips.map((c) => c.id) });

/** Cut the loop range out of the selected track (or all); `ripple` closes the gap. */
export function deleteRange(allTracks: boolean, ripple: boolean) {
  const { start, end } = project().loop;
  const track = ui.get().track;
  if (end - start < 0.01) return toast("Выделите диапазон: потяните мышью по линейке");
  const all = allTracks || track === "master";
  edit((p) => ({
    ...p,
    clips: p.clips.flatMap((c) => {
      if (!all && c.trackId !== track) return [c];
      return splitClip(c, start)
        .flatMap((x) => splitClip(x, end))
        .filter((x) => !(x.start >= start - 0.005 && x.start + x.length <= end + 0.005))
        .map((x) => (ripple && x.start >= end - 0.005 ? { ...x, start: x.start - (end - start) } : x));
    }),
  }));
}

export function updateClip(id: string, patch: Partial<Clip>, tag = "") {
  edit((p) => ({ ...p, clips: p.clips.map((c) => (c.id === id ? { ...c, ...patch } : c)) }), tag);
}

/** Destructive-looking but non-destructive: creates a new sample for the clip region. */
export function processClip(id: string, kind: "reverse" | "normalize") {
  const c = project().clips.find((x) => x.id === id);
  const s = c && samples.get(c.sampleId);
  if (!c || !s) return;
  const a = Math.floor(c.offset * s.sr);
  const b = Math.min(s.l.length, a + Math.floor(c.length * s.sr));
  const l = s.l.slice(a, b);
  const r = s.l === s.r ? l : s.r.slice(a, b);
  const chans = l === r ? [l] : [l, r];
  if (kind === "reverse") chans.forEach((x) => x.reverse());
  else {
    let peak = 0;
    for (const x of chans) for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
    if (!peak) return;
    for (const x of chans) for (let i = 0; i < x.length; i++) x[i] *= 0.95 / peak;
  }
  const next = addSample(`${s.name}${kind === "reverse" ? " (реверс)" : " (норм)"}`, l, r, s.sr);
  updateClip(id, { sampleId: next.id, offset: 0, length: l.length / s.sr });
}

export function addTrack() {
  const t = newTrack(`Дорожка ${project().tracks.length + 1}`);
  edit((p) => ({ ...p, tracks: [...p.tracks, t] }));
  ui.set({ track: t.id });
}
export function removeTrack(id: string) {
  if (transport.get().recording) return;
  edit((p) => ({ ...p, tracks: p.tracks.filter((t) => t.id !== id), clips: p.clips.filter((c) => c.trackId !== id) }));
  ui.set({ track: "master", selected: [] });
}

/* ---------- rack ---------- */
export function setRack(target: string, fn: (rack: Module[]) => Module[], tag = "") {
  edit((p): Project => {
    if (target === "master") return { ...p, master: { ...p.master, rack: fn(p.master.rack) } };
    return { ...p, tracks: p.tracks.map((t) => (t.id === target ? { ...t, rack: fn(t.rack) } : t)) };
  }, tag);
}
export const rackOf = (p: Project, target: string) => (target === "master" ? p.master.rack : p.tracks.find((t) => t.id === target)?.rack ?? []);

export function exportRack(target: string) {
  const rack = rackOf(project(), target);
  if (!rack.length) return toast("Рак пуст");
  const name = target === "master" ? "Master" : project().tracks.find((t) => t.id === target)?.name ?? "Rack";
  download(new Blob([writeRack(rack) as Uint8Array<ArrayBuffer>]), `${name}.flmrack`);
}

/* ---------- import ---------- */
/** BPM from the onset envelope's autocorrelation. */
function detectBpm(l: Float32Array, sr: number) {
  const hop = 512;
  const n = Math.min(Math.floor(l.length / hop), Math.floor((sr * 60) / hop));
  if (n < 250) return 0;
  const env = new Float32Array(n);
  let prev = 0;
  for (let i = 0; i < n; i++) {
    let e = 0;
    for (let k = i * hop; k < (i + 1) * hop; k++) e += l[k] * l[k];
    const v = Math.log1p(e * 10);
    env[i] = Math.max(0, v - prev);
    prev = v;
  }
  const rate = sr / hop;
  const at = (x: number) => {
    let s = 0;
    const lag = Math.floor(x), f = x - lag;
    for (let i = lag + 1; i < n; i++) s += env[i] * (env[i - lag] * (1 - f) + env[i - lag - 1] * f);
    return s / (n - lag);
  };
  let best = 0, score = 0;
  for (let bpm = 70; bpm <= 180; bpm += 0.5) {
    const lag = (60 * rate) / bpm;
    const s = (at(lag) + 0.5 * at(lag * 2) + 0.5 * at(lag * 4)) * Math.exp(-0.5 * (Math.log2(bpm / 125) / 0.7) ** 2);
    if (s > score) { score = s; best = bpm; }
  }
  return best;
}

export async function importFiles(files: File[], trackId?: string, at?: number) {
  for (const file of files) {
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    try {
      ui.set({ busy: `Импорт: ${file.name}` });
      if (ext === "hdstudio") {
        stop();
        await openProject(file);
        toast("Проект открыт");
      } else if (["flm", "flmrack", "flmpst"].includes(ext)) {
        const result = readFlm(await file.arrayBuffer());
        if (result.kind === "rack") {
          const target = trackId ?? ui.get().track;
          setRack(target, (rack) => (ext === "flmpst" ? [...rack, ...result.modules] : result.modules));
          ui.set({ track: target, rackOpen: true });
          const missing = result.modules.filter((m) => !SPECS.has(m.type)).map((m) => moduleName(m.type));
          toast(`Загружено модулей: ${result.modules.length}${missing.length ? `. Без звука в браузере (пропускают сигнал): ${missing.join(", ")}` : ""}`);
        } else {
          const f = result.project;
          const tracks = f.channels.filter((c) => !c.master).map((c) => newTrack(c.name, { volume: c.volume, pan: c.pan, rack: c.rack }));
          const master = f.channels.find((c) => c.master);
          edit((p) => ({
            ...p,
            name: f.title || file.name.replace(/\.flm$/i, ""),
            bpm: f.bpm,
            master: master ? { volume: master.volume, rack: master.rack } : p.master,
            tracks: [...p.tracks.filter((t) => p.clips.some((c) => c.trackId === t.id)), ...tracks],
          }));
          ui.set({ track: tracks[0]?.id ?? "master" });
          toast(`Структура импортирована: ${tracks.length} дорожек, ${f.bpm} BPM, раки. Звуки из .flm перетащите отдельно.`);
        }
      } else {
        const sample = await decodeFile(file);
        const p = project();
        const firstBeat = p.clips.length === 0;
        let target = trackId ?? ui.get().track;
        if (!p.tracks.some((t) => t.id === target) || (firstBeat && !trackId)) target = p.tracks[0]?.id ?? "";
        if (!target) { addTrack(); target = ui.get().track; }
        const start = at ?? (p.clips.length ? snapTime(transport.get().pos) : 0);
        const length = sample.l.length / sample.sr;
        const id = uid();
        const bpm = firstBeat ? detectBpm(sample.l, sample.sr) : 0;
        edit((q) => ({
          ...q,
          bpm: bpm || q.bpm,
          clips: [...q.clips, { id, trackId: target, sampleId: sample.id, start, offset: 0, length, gain: 1, fadeIn: 0, fadeOut: 0 }],
        }));
        ui.set({ selected: [id] });
        if (bpm) toast(`Темп бита определён: ~${bpm} BPM (можно изменить вверху)`);
      }
    } catch (e) {
      toast(`${file.name}: ${ext.startsWith("flm") || ext === "hdstudio" ? (e as Error).message : "формат аудио не поддерживается этим браузером"}`);
    } finally {
      ui.set({ busy: "" });
    }
  }
}

export function pickFiles(accept: string, onFiles: (files: File[]) => void) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = accept;
  input.multiple = true;
  input.onchange = () => onFiles([...(input.files ?? [])]);
  input.click();
}

export { record, stop, togglePlay };
