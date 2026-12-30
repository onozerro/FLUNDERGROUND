import { useSyncExternalStore } from "react";
import { Module, Project, Sample, Track, uid } from "./types";

function createStore<T extends object>(initial: T) {
  let state = initial;
  const subs = new Set<() => void>();
  return {
    get: () => state,
    set(patch: Partial<T>) {
      state = { ...state, ...patch };
      subs.forEach((f) => f());
    },
    subscribe(f: () => void) {
      subs.add(f);
      return () => void subs.delete(f);
    },
  };
}

export const newTrack = (name: string, extra: Partial<Track> = {}): Track => ({
  id: uid(), name, volume: 0.8531, pan: 0.5, mute: false, solo: false, arm: false, monitor: false, rack: [], ...extra,
});

let defaultRack: Module[] = [];
export const setDefaultRack = (rack: Module[]) => { defaultRack = rack; };
const cloneRack = () => defaultRack.map((module) => ({
  ...module,
  uid: uid(),
  params: [...module.params],
  common: [...module.common] as Module["common"],
  notes: module.notes ? [...module.notes] : undefined,
  cstm: module.cstm ? [...module.cstm] : undefined,
}));

export const emptyProject = (): Project => ({
  name: "Новый проект",
  bpm: 120,
  metronome: false,
  loop: { on: false, start: 0, end: 8 },
  tracks: [
    newTrack("Бит"),
    ...Array.from({ length: 3 }, (_, i) => newTrack(`ONEJAE ${i + 1}`, { rack: cloneRack(), arm: i === 0 })),
  ],
  master: { volume: 0.8531, rack: [] },
  clips: [],
});

/* ---------- project with undo/redo ---------- */
const first = emptyProject();
export const projectStore = createStore({ p: first, past: [] as Project[], future: [] as Project[] });
let lastTag = "";
let lastTime = 0;

/** Change the project. Changes with the same `tag` made in quick succession form one undo step. */
export function edit(fn: (p: Project) => Project, tag = "") {
  const { p, past } = projectStore.get();
  const next = fn(p);
  if (next === p) return;
  const now = performance.now();
  const merge = tag !== "" && tag === lastTag && now - lastTime < 800;
  lastTag = tag;
  lastTime = now;
  projectStore.set({ p: next, past: merge ? past : [...past.slice(-99), p], future: [] });
}
/** Change without an undo step (transport settings, drag previews). */
export const patch = (fn: (p: Project) => Project) => projectStore.set({ p: fn(projectStore.get().p) });
export function checkpoint() {
  const { p, past } = projectStore.get();
  lastTag = "";
  projectStore.set({ past: [...past.slice(-99), p], future: [] });
}
export function undo() {
  const { p, past, future } = projectStore.get();
  if (!past.length) return;
  lastTag = "";
  projectStore.set({ p: past[past.length - 1], past: past.slice(0, -1), future: [p, ...future] });
}
export function redo() {
  const { p, past, future } = projectStore.get();
  if (!future.length) return;
  lastTag = "";
  projectStore.set({ p: future[0], past: [...past, p], future: future.slice(1) });
}
export const replaceProject = (p: Project) => projectStore.set({ p, past: [], future: [] });

/* ---------- UI state ---------- */
export const ui = createStore({
  selected: [] as string[],
  track: first.tracks[1].id as string, // or "master"
  tool: "select" as "select" | "cut",
  snap: 1, // beats; 0 = off
  snapEnabled: true,
  pps: 60, // pixels per second
  toast: "",
  modal: "" as "" | "mic" | "export" | "help",
  busy: "",
  rackOpen: typeof window !== "undefined" ? window.innerWidth > 900 : true,
});

/* ---------- transport (30 fps, from the audio thread) ---------- */
export const transport = createStore({
  pos: 0, playing: false, recording: false, count: 0, input: 0,
  peaks: {} as Record<string, number>,
  recStart: 0, recLength: 0,
});

export const micStore = createStore({
  on: false,
  error: "",
  deviceId: "",
  outputId: "",
  devices: [] as MediaDeviceInfo[],
  outputs: [] as MediaDeviceInfo[],
  gain: 0, // dB
  channel: "auto" as "auto" | "1" | "2",
  offset: 0, // ms, manual latency correction
  latency: 0,
  countIn: true,
});

export const samples = new Map<string, Sample>();

export const useProject = () => useSyncExternalStore(projectStore.subscribe, () => projectStore.get().p);
export const useUi = () => useSyncExternalStore(ui.subscribe, ui.get);
export const useMic = () => useSyncExternalStore(micStore.subscribe, micStore.get);
export function useTransport<R>(select: (s: ReturnType<typeof transport.get>) => R): R {
  return useSyncExternalStore(transport.subscribe, () => select(transport.get()));
}

let toastTimer = 0;
export function toast(text: string) {
  ui.set({ toast: text });
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => ui.set({ toast: "" }), 4500);
}
