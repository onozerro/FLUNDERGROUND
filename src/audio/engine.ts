import core from "../dsp/core.js?raw";
import effects from "../dsp/effects.js?raw";
import pitch from "../dsp/pitch.js?raw";
import processor from "../dsp/engine.js?raw";
import { edit, micStore, patch, projectStore, samples, toast, transport, ui } from "../store";
import { Module, PEAK_BLOCK, Project, Sample, uid } from "../types";

const code = [core, effects, pitch, processor].join("\n;\n");
let workletUrl = "";
const moduleUrl = () => (workletUrl ||= URL.createObjectURL(new Blob([code], { type: "text/javascript" })));

let ctx: AudioContext | null = null;
let node: AudioWorkletNode | null = null;
let starting: Promise<void> | null = null;
const sent = new Set<string>();

export function context() {
  if (!ctx) ctx = new AudioContext({ latencyHint: "interactive" });
  return ctx;
}

const post = (msg: unknown) => node?.port.postMessage(msg);

function syncSamples() {
  for (const s of samples.values()) {
    if (sent.has(s.id)) continue;
    post({ type: "sample", id: s.id, l: s.l, r: s.r });
    sent.add(s.id);
  }
}
let queued = false;
function syncProject() {
  if (queued) return;
  queued = true;
  queueMicrotask(() => {
    queued = false;
    syncSamples();
    post({ type: "project", project: projectStore.get().p });
  });
}
const syncMic = () => {
  const m = micStore.get();
  post({ type: "mic", mic: { on: m.on, gain: 10 ** (m.gain / 20), channel: m.channel } });
};

export async function init() {
  const c = context();
  if (c.state === "suspended") void c.resume();
  starting ||= (async () => {
    if (!c.audioWorklet) throw new Error("Браузер не поддерживает AudioWorklet (нужен HTTPS или localhost)");
    try {
      await c.audioWorklet.addModule(moduleUrl());
    } catch {
      await c.audioWorklet.addModule("data:text/javascript;charset=utf-8," + encodeURIComponent(code));
    }
    node = new AudioWorkletNode(c, "studio", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
    node.connect(c.destination);
    node.port.onmessage = onMessage;
    projectStore.subscribe(syncProject);
    micStore.subscribe(syncMic);
    syncSamples();
    post({ type: "project", project: projectStore.get().p });
    syncMic();
  })().catch((e) => {
    starting = null;
    toast(`Не удалось запустить звук: ${e.message}`);
    throw e;
  });
  return starting;
}

/* ---------- recording ---------- */
let chunks: Float32Array[] = [];
let recTrack = "";
let recStart = 0;

function latencySeconds() {
  const c = context() as AudioContext & { outputLatency?: number };
  const input = (stream?.getAudioTracks()[0]?.getSettings() as { latency?: number } | undefined)?.latency ?? 0.01;
  const output = c.outputLatency || (c.baseLatency || 0.01) * 2;
  return input + output;
}

function onMessage(e: MessageEvent) {
  const d = e.data;
  if (d.type === "tick") {
    const peaks = d.peaks as Record<string, number>;
    const prev = transport.get().peaks;
    const merged: Record<string, number> = {};
    for (const k of new Set([...Object.keys(prev), ...Object.keys(peaks)])) merged[k] = Math.max(peaks[k] || 0, (prev[k] || 0) * 0.82);
    transport.set({
      pos: Math.max(0, d.pos), playing: d.playing, recording: d.recording, count: d.count,
      input: Math.max(d.input, transport.get().input * 0.82), peaks: merged,
    });
  } else if (d.type === "recStart") {
    recStart = d.pos;
    transport.set({ recStart: d.pos, recLength: 0 });
  } else if (d.type === "rec") {
    chunks.push(d.data);
    transport.set({ recLength: chunks.reduce((n, x) => n + x.length, 0) / context().sampleRate });
  } else if (d.type === "recEnd") finishTake();
}

function finishTake() {
  const length = chunks.reduce((n, x) => n + x.length, 0);
  const sr = context().sampleRate;
  transport.set({ recording: false, recLength: 0 });
  if (length < sr * 0.1) return void (chunks = []);
  const data = new Float32Array(length);
  let o = 0;
  for (const c of chunks) { data.set(c, o); o += c.length; }
  chunks = [];
  const take = projectStore.get().p.clips.filter((c) => c.trackId === recTrack).length + 1;
  const sample = addSample(`Дубль ${take}`, data, data, sr);
  const comp = latencySeconds() + micStore.get().offset / 1000;
  let start = recStart - comp;
  let offset = 0;
  if (start < 0) { offset = -start; start = 0; }
  const id = uid();
  edit((p) => ({ ...p, clips: [...p.clips, { id, trackId: recTrack, sampleId: sample.id, start, offset, length: length / sr - offset, gain: 1, fadeIn: 0, fadeOut: 0 }] }));
  ui.set({ selected: [id] });
}

/* ---------- transport ---------- */
export async function play() {
  await init();
  let pos = transport.get().pos;
  const loop = projectStore.get().p.loop;
  if (loop.on && (pos < loop.start || pos >= loop.end)) pos = loop.start;
  post({ type: "play", pos });
  transport.set({ playing: true });
}
export function stop() {
  const t = transport.get();
  post({ type: "stop" });
  transport.set({ playing: false, recording: false, count: 0 });
  if (!t.playing) seek(0);
}
export const togglePlay = () => (transport.get().playing ? stop() : void play());
export function seek(pos: number) {
  if (transport.get().recording) return;
  pos = Math.max(0, pos);
  post({ type: "seek", pos });
  transport.set({ pos });
}
export async function record() {
  const state = transport.get();
  if (state.recording) return stop();
  const wasPlaying = state.playing;
  const p = projectStore.get().p;
  const sel = p.tracks.find((t) => t.id === ui.get().track);
  const target = p.tracks.find((t) => t.arm) ?? sel;
  if (!target) return toast("Выберите дорожку для записи (кнопка R)");
  await init();
  if (!micStore.get().on && !(await enableMic())) {
    ui.set({ modal: "mic" });
    return;
  }
  if (!target.arm) patch((q) => ({ ...q, tracks: q.tracks.map((t) => ({ ...t, arm: t.id === target.id })) }));
  chunks = [];
  recTrack = target.id;
  ui.set({ track: target.id });
  post({ type: "record", pos: transport.get().pos, countIn: !wasPlaying && micStore.get().countIn });
  transport.set({ playing: true, recording: true, recStart: transport.get().pos, recLength: 0 });
}

/* ---------- microphone ---------- */
let stream: MediaStream | null = null;
let source: MediaStreamAudioSourceNode | null = null;

export async function listDevices() {
  if (!navigator.mediaDevices?.enumerateDevices) return;
  const all = await navigator.mediaDevices.enumerateDevices();
  micStore.set({
    devices: all.filter((d) => d.kind === "audioinput" && d.deviceId),
    outputs: all.filter((d) => d.kind === "audiooutput" && d.deviceId),
  });
}

export async function enableMic(deviceId = micStore.get().deviceId): Promise<boolean> {
  try {
    await init();
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("insecure");
    disableMic();
    const audio = {
      deviceId: deviceId ? { exact: deviceId } : undefined,
      echoCancellation: false, noiseSuppression: false, autoGainControl: false,
      channelCount: { ideal: 2 }, latency: { ideal: 0 },
    } as MediaTrackConstraints;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio });
    } catch (e) {
      if ((e as Error).name !== "OverconstrainedError") throw e;
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    }
    source = context().createMediaStreamSource(stream);
    source.connect(node!);
    stream.getAudioTracks()[0].onended = () => {
      disableMic();
      micStore.set({ error: "Микрофон отключён. Подключите его и включите снова." });
    };
    micStore.set({ on: true, error: "", deviceId: stream.getAudioTracks()[0].getSettings().deviceId ?? deviceId, latency: latencySeconds() });
    await listDevices();
    return true;
  } catch (e) {
    const err = e as Error;
    const embedded = window.self !== window.top;
    const text =
      err.name === "NotAllowedError" ? `Доступ к микрофону запрещён. Разрешите его в настройках сайта (значок слева от адреса)${embedded ? " или откройте студию в отдельной вкладке" : ""}.`
      : err.name === "NotFoundError" ? "Микрофон не найден. Подключите устройство."
      : err.name === "NotReadableError" ? "Микрофон занят другой программой или заблокирован системой."
      : err.message === "insecure" ? "Микрофон работает только по HTTPS или на localhost."
      : `Ошибка микрофона: ${err.message}`;
    micStore.set({ on: false, error: text });
    toast(text);
    return false;
  }
}

export function disableMic() {
  source?.disconnect();
  stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
  source = null;
  stream = null;
  micStore.set({ on: false });
}

/** "Hear yourself": switches the mic on if needed and monitors it through the track's rack. */
export async function toggleMonitor(trackId: string) {
  const track = projectStore.get().p.tracks.find((t) => t.id === trackId);
  if (!track) return;
  const on = !(track.monitor && micStore.get().on);
  if (on && !micStore.get().on && !(await enableMic())) return ui.set({ modal: "mic" });
  patch((p) => ({ ...p, tracks: p.tracks.map((t) => (t.id === trackId ? { ...t, monitor: on } : t)) }));
  if (on) toast("Мониторинг включён. Используйте наушники, иначе будет свист от колонок.");
}

export async function setOutput(id: string) {
  const c = context() as AudioContext & { setSinkId?: (id: string) => Promise<void> };
  try {
    await c.setSinkId?.(id);
    micStore.set({ outputId: id });
  } catch (e) {
    toast(`Не удалось выбрать выход: ${(e as Error).message}`);
  }
}

/* ---------- samples ---------- */
export function makeSample(id: string, name: string, l: Float32Array, r: Float32Array, sr: number): Sample {
  const peaks = new Float32Array(Math.ceil(l.length / PEAK_BLOCK));
  for (let i = 0; i < l.length; i++) {
    const v = Math.max(Math.abs(l[i]), Math.abs(r[i]));
    const k = (i / PEAK_BLOCK) | 0;
    if (v > peaks[k]) peaks[k] = v;
  }
  return { id, name, l, r, sr, peaks };
}
export function addSample(name: string, l: Float32Array, r: Float32Array, sr: number) {
  const s = makeSample(uid(), name, l, r, sr);
  samples.set(s.id, s);
  return s;
}
export async function decodeFile(file: File) {
  const buffer = await context().decodeAudioData(await file.arrayBuffer());
  const l = buffer.getChannelData(0).slice();
  const r = buffer.numberOfChannels > 1 ? buffer.getChannelData(1).slice() : l;
  return addSample(file.name.replace(/\.[^.]+$/, ""), l, r, buffer.sampleRate);
}

/* ---------- offline render ---------- */
function rackLatency(rack: Module[], sr: number) {
  return rack.reduce((n, m) => {
    if (m.params[0] < 0.5 || m.common[1] === 0) return n;
    if (m.type === 25) return n + (Math.floor(sr / 55) & ~3);
    if (m.type === 45) return n + Math.max(256, Math.floor(sr / 65) * 2);
    if (m.type === 28) return n + Math.trunc(sr * 0.002);
    if (m.type === 27) return n + 255;
    return n;
  }, 0);
}

export async function render(opts: { trackId?: string; from: number; to: number; tail: boolean }): Promise<AudioBuffer> {
  const sr = context().sampleRate;
  const p = projectStore.get().p;
  const project: Project = {
    ...p,
    metronome: false,
    loop: { ...p.loop, on: false },
    tracks: opts.trackId ? p.tracks.filter((t) => t.id === opts.trackId).map((t) => ({ ...t, mute: false, solo: false, monitor: false })) : p.tracks.map((t) => ({ ...t, monitor: false })),
    clips: p.clips
      .map((c) => ({ ...c, start: c.start - opts.from }))
      .filter((c) => c.start + c.length > 0 && c.start < opts.to - opts.from),
  };
  const length = opts.to - opts.from;
  const tail = opts.tail ? 6 : 0;
  const pad = Math.round(sr * 0.1);
  const skip = pad + rackLatency(p.master.rack, sr);
  const total = Math.ceil((length + tail) * sr);
  const offline = new OfflineAudioContext(2, total + skip, sr);
  await offline.audioWorklet.addModule(moduleUrl());
  const used = new Set(project.clips.map((c) => c.sampleId));
  const n = new AudioWorkletNode(offline, "studio", {
    numberOfInputs: 0,
    outputChannelCount: [2],
    processorOptions: { project, pad, samples: [...samples.values()].filter((s) => used.has(s.id)).map(({ id, l, r }) => ({ id, l, r })) },
  });
  n.connect(offline.destination);
  const out = await offline.startRendering();
  const L = out.getChannelData(0).subarray(skip);
  const R = out.getChannelData(1).subarray(skip);
  let end = total;
  const min = Math.ceil(length * sr);
  while (end > min && Math.abs(L[end - 1]) < 2e-4 && Math.abs(R[end - 1]) < 2e-4) end--;
  const result = new AudioBuffer({ numberOfChannels: 2, length: Math.max(1, end), sampleRate: sr });
  result.copyToChannel(L.slice(0, end), 0);
  result.copyToChannel(R.slice(0, end), 1);
  return result;
}
