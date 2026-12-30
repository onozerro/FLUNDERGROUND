import { Module, uid } from "../types";

export interface ParamSpec {
  name: string;
  def: number;
  kind: "slider" | "toggle" | "menu" | "hidden";
  items?: string[];
  fmt?: (v: number) => string;
}
export interface ModuleSpec {
  id: number;
  name: string;
  params: ParamSpec[];
  note?: string;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const lin = (a: number, b: number, d = 0, u = "") => (v: number) => `${(a + (b - a) * v).toFixed(d)}${u}`;
const pow = (a: number, b: number, e: number, d = 0, u = "") => (v: number) => `${(a + (b - a) * v ** e).toFixed(d)}${u}`;
const expo = (a: number, b: number, d = 0, u = "") => (v: number) => {
  const x = a * (b / a) ** v;
  return u === " Hz" && x >= 1000 ? `${(x / 1000).toFixed(2)} kHz` : `${x.toFixed(d)}${u}`;
};
const bi = lin(-100, 100, 0, "%");
const db12 = lin(-12, 12, 1, " дБ");
const db24 = lin(-24, 24, 1, " дБ");

const S = (name: string, def: number, fmt: (v: number) => string = pct): ParamSpec => ({ name, def, kind: "slider", fmt });
const T = (name: string, def: number): ParamSpec => ({ name, def, kind: "toggle" });
const M = (name: string, def: number, items: string[]): ParamSpec => ({ name, def, kind: "menu", items });
const H = (def = 0): ParamSpec => ({ name: "", def, kind: "hidden" });
const EN = T("Enable", 1);

const SYNC = ["1/4", "3/8", "1/2", "3/4", "1/1", "2/1", "4/1", "8/1", "1 Bar", "2 Bars", "4 Bars", "8 Bars", "16 Bars"];
const SHAPES = ["Sine", "Saw", "Square"];
export const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

const eqBand = (i: number, f: number) => [
  S(`Gain ${i}`, 0.5, db12),
  S(`Freq ${i}`, f, (v) => expo(32, 32 * 608.8, 0, " Hz")(v)),
  S(`Width ${i}`, 0.5),
  M(`Type ${i}`, 0.5, ["Low Shelf", "Peak", "High Shelf"]),
];

const mbBand = (n: string) => [
  S(`${n} Input`, 0.5, db24), S(`${n} Thresh`, 1, lin(-48, 0, 1, " дБ")), S(`${n} Ratio`, 0, lin(1, 31, 1, ":1")),
  S(`${n} Attack`, 0.3, pow(0, 50, 2, 1, " мс")), S(`${n} Release`, 0.3, lin(10, 1000, 0, " мс")), S(`${n} Gain`, 0.5, db24),
  M(`${n} State`, 0, ["On", "Bypass", "Mute"]),
];

const list: ModuleSpec[] = [
  { id: 3, name: "Param EQ", params: [EN, ...eqBand(1, 0.2), ...eqBand(2, 0.4), ...eqBand(3, 0.6), ...eqBand(4, 0.8), ...[1, 2, 3, 4].map((i) => M(`Channel ${i}`, 0, ["Both", "Left", "Right", "Opp. L", "Opp. R"]))] },
  { id: 7, name: "Graphic EQ", params: [EN, ...["80 Hz", "160 Hz", "375 Hz", "750 Hz", "1.5 kHz", "3 kHz", "6 kHz", "12 kHz"].map((n) => S(n, 0.5, db12))] },
  { id: 30, name: "Tuned EQ", params: [EN, ...["65 Hz", "130 Hz", "261 Hz", "523 Hz", "1 kHz", "2.1 kHz", "4.2 kHz", "8.4 kHz"].map((n) => S(n, 0.5, db12)), M("Tuning", 0, NOTE_NAMES), S("Bandwidth", 0.6)] },
  { id: 9, name: "Filter", params: [EN, S("Frequency", 0.7, expo(16, 20171, 0, " Hz")), S("Resonance", 0), M("Kind", 0, ["Low Pass", "Band Pass", "High Pass"]), M("Slope", 0.5, ["24 dB", "48 dB", "96 dB"])] },
  { id: 8, name: "Compressor", params: [EN, S("Thresh", 0.499, lin(-40, 0, 1, " дБ")), S("Ratio", 0, pow(1, 20, 2, 1, ":1")), S("Attack", 0.6, pow(0, 50, 2, 1, " мс")), S("Release", 0.6, pow(10, 500, 2, 0, " мс")), S("Level", 0.5, lin(-20, 20, 1, " дБ")), S("Hold", 0, pow(0, 50, 2, 1, " мс")), T("Auto gain", 1), S("Input gain", 0.5, lin(-20, 20, 1, " дБ")), T("RMS", 0)] },
  { id: 36, name: "Multiband Compressor", params: [EN, S("Gain", 0.5, db24), S("Low Freq", 0.3, expo(20, 20000, 0, " Hz")), S("High Freq", 0.7, expo(20, 20000, 0, " Hz")), H(), S("Dry Mix", 0), ...mbBand("Low"), ...mbBand("Mid"), ...mbBand("High"), S("Low Width", 0.5), S("Mid Width", 0.5), S("High Width", 0.5), H()] },
  { id: 28, name: "Limiter", params: [EN, S("In Gain", 0.5, db24), S("Out Gain", 0.5, db24), S("Release", 0.2, pow(0.1, 2, 4, 2, " с")), S("Threshold", 1, lin(-24, 0, 1, " дБ"))] },
  { id: 5, name: "Limiter (Legacy)", params: [EN, S("Threshold", 1, lin(-24, 0, 1, " дБ")), S("Release", 0.7), S("Out Gain", 0.6667, lin(-24, 12, 1, " дБ"))] },
  { id: 27, name: "Gate", params: [EN, S("Threshold", 0, lin(-60, 6, 0, " дБ")), S("Asymmetry", 0, pow(0, 66, 2, 0, " дБ")), S("Attack", 0.01, lin(0, 1000, 0, " мс")), S("A. Curve", 0, lin(0, 1, 1)), S("Release", 0.25, lin(0, 1000, 0, " мс")), S("R. Curve", 1, lin(0, 1, 1)), S("Mix", 1, bi), S("Hold", 0.25, lin(0, 1000, 0, " мс"))] },
  { id: 20, name: "Leveller", params: [EN, S("Gain", 0.738, (v) => `${(-60 + 72 * v ** 0.6).toFixed(1)} дБ`), S("Pan", 0.5, bi)] },
  { id: 25, name: "Pitcher (автотюн)", params: [EN, S("Speed", 0), S("Transpose", 0.5, (v) => `${Math.trunc(24 * v - 12)} st`), S("Fine", 0.5, (v) => `${Math.trunc(100 * v - 50)} ct`), T("Formant", 0), S("F-Shift", 0.5, expo(0.5, 2, 2, "×")), M("Input", 0, ["Left", "Mono", "Right"]), S("Tune A", 0.5, expo(415.3, 466.16, 1, " Hz")), S("Stability", 0), S("Mix", 1), ...NOTE_NAMES.map(() => H()), H()] },
  { id: 45, name: "Pitcher 2 (автотюн)", params: [EN, ...[1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 0].map((d) => H(d)), S("Speed", 0.5), H(), H(), T("Formant", 0), S("F-Shift", 0.5, lin(-12, 12, 1, " st")), M("Input", 1, ["Left", "Right", "Mono"]), S("Stability", 0.5), S("Humanize", 0), H(), S("Mix", 1), S("Sensitivity", 0.5), S("Vibrato", 0), H(), H()] },
  { id: 6, name: "Distortion", params: [EN, S("Drive", 0.25), S("BitCrush", 0), S("Gain", 1, lin(-24, 0, 1, " дБ")), S("Stereo", 0.5, bi), M("Kind", 0, ["Hard", "Tube", "Soft", "Clip"]), S("Bias", 0.5, bi)] },
  { id: 41, name: "Waveshaper", note: "приближённая эмуляция", params: [EN, M("Shape", 0, ["Smooth", "Analog", "Moshpit", "Foldback", "Chainsaw", "Rectifuzz", "Cyclone"]), T("Auto-Gain", 0), S("X", 0.5), S("Y", 0.5), S("Drive", 0), S("Post Gain", 1 / 6, lin(-18, 18, 1, " дБ")), H(), S("Mix", 1), S("High Cut", 1, expo(20, 20000, 0, " Hz")), S("Low Cut", 0, expo(20, 20000, 0, " Hz")), S("Bass", 0.5, lin(-18, 18, 1, " дБ")), S("Mid Freq", 0.5, expo(500, 2000, 0, " Hz")), S("Mid Gain", 0.5, lin(-18, 18, 1, " дБ")), S("Treble", 0.5, lin(-18, 18, 1, " дБ")), H(), H(), H(), H(), H(), H()] },
  { id: 32, name: "Reverb", params: [EN, S("Decay", 0.4), S("High Damp", 0.8), S("Mix", 0.4), S("Pan", 0.5, bi), S("Early Refl.", 0.25), S("Predelay", 0), S("Room Size", 1), S("Diffusion", 1), S("Width", 1), S("Lo-Cut", 0), S("Hi-Cut", 1), S("Mod Speed", 0.499), S("Mod Amount", 0), S("Wet Level", 1), S("Dry Level", 1)] },
  { id: 35, name: "Reverb 2", params: [EN, S("High Cut", 0.16, lin(0.51, 22.09, 1, " kHz")), S("Low Cut", 0, lin(19, 3000, 0, " Hz")), S("Size", 0.5), S("Decay", 0.068, lin(0.1, 20, 1, " с")), S("Diffusion", 1), S("Damping", 0.16, lin(0.51, 22.09, 1, " kHz")), S("Dry", 0.8, lin(0, 125, 0, "%")), S("ER", 0.8, lin(0, 125, 0, "%")), S("Wet", 0.56, lin(0, 125, 0, "%")), T("Side Input", 0), S("Delay", 0, lin(0, 1000, 0, " мс")), T("Tempo", 0), S("Mod", 0), S("Bass", 0.28, lin(0.2, 3, 1, "×")), S("Separation", 0.5, bi), S("Speed", 0.33), S("Cross", 0.2405), S("Pan", 0.5, bi)] },
  { id: 12, name: "Reverb (Legacy)", params: [EN, S("Decay", 0.4), S("High Damp", 0.8), S("Mix", 0.4), S("Predelay", 0), S("Room Size", 1), S("Diffusion", 1), S("Width", 1), S("Lo-Cut", 0), S("Hi-Cut", 1), S("Input", 1), S("Early Refl.", 0.25), S("Dry Level", 0), H(), H(), H(), H(), S("Bass Mult.", 0), S("Crossover", 0), S("Mod Speed", 0.499), S("Mod Amount", 0), H()] },
  { id: 16, name: "Trance Delay", params: [EN, M("Time", 0.775, ["1/4", "3/8", "1/2", "3/4", "1/1"]), S("Feedback", 0.4), S("Mix", 1), S("Filter", 0.5), M("Mode", 0, ["Stereo", "Ping-Pong", "Mirror"]), H(0.5)] },
  { id: 18, name: "Tape Delay", params: [EN, S("Time", 0.6, pow(0, 1000, 2, 0, " мс")), S("Feedback", 0.6), S("Async", 0.5, bi), S("Mix", 0.4)] },
  { id: 11, name: "Chorus", params: [EN, S("Rate", 0.4, pow(0.2, 4.2, 2, 2, " Hz")), S("Depth", 0.6), S("Stereo", 1), S("Mix", 0.6)] },
  { id: 13, name: "Flanger", params: [EN, M("Sync Rate", 0.4, SYNC), T("Sync", 0), S("Speed", 0.55, pow(0.099, 9.999, 3, 2, " Hz")), M("Shape", 0, SHAPES), S("Amount", 1), S("Delay", 0.25, pow(0, 2.5, 2, 2, " мс")), S("Feedback", 0.75), T("Inv. Feedback", 1), S("Stereo", 0), S("Mix", 1), T("Inv. Mix", 1)] },
  { id: 14, name: "Phaser", params: [EN, M("Sync Rate", 0.1122, SYNC), S("Amount", 0.25), S("Feedback", 0.1), S("Frequency", 0.25, pow(50, 16000, 2, 0, " Hz")), S("Mix", 1), T("Sync", 1), S("Speed", 0, pow(0.099, 9.999, 3, 2, " Hz")), M("Shape", 0, SHAPES), S("Stereo", 1)] },
  { id: 40, name: "Comb Filter", note: "приближённая эмуляция", params: [EN, M("Mode", 0, ["Manual", "Note", "Pitch"]), S("Pitch", 0.33, pow(1, 2500, 4, 0, " Hz")), S("Feedback", 0.8), S("Mix", 0.75), M("Offset", 0.5, ["-2 Oct", "-1 Oct", "0", "+1 Oct", "+2 Oct"]), S("Smoothing", 0.25), T("Snap", 1), M("Polarity", 0, ["Both +", "Left -", "Right -", "Both -"]), S("Asymmetry", 0.5, bi), S("Pitch Oct", 0.5), S("Pitch Note", 0.4)] },
  { id: 15, name: "Stereoizer", params: [EN, S("Strength", 0.7), S("Timbre", 0.52), S("Focus", 0.75, bi), S("L/R Delay", 0.5, bi), S("Pan", 0.5, bi), H()] },
  { id: 34, name: "Spacer", params: [EN, S("L/R Delay", 0.5, bi), S("Pan", 0.5, bi), S("Separation", 0.5, bi), M("L/R Invert", 0, ["Off", "Left", "Right", "Both"]), S("M/S Delay", 0.5, bi), M("M/S Invert", 0, ["Off", "Mid", "Side", "Both"]), M("Mode", 0, ["Standard", "Out M/S", "In M/S"])] },
  { id: 44, name: "Spreader", note: "приближённая эмуляция", params: [EN, S("Width", 0, lin(0, 2, 1)), S("Low Bypass", 0), S("Mono Bass", 0), S("Separation", 0.5, bi)] },
  { id: 46, name: "Tremolo", params: [EN, S("Rate", 0.045467, lin(0.1, 20, 2, " Hz")), M("Sync Rate", 0, ["1/8", "1/4", "3/8", "1/2", "3/4", "1 beat", "2", "4", "8", "16"]), S("Max", 1), S("Min", 0), S("Phase", 0, lin(0, 360, 0, "°")), S("Stereo", 0, lin(0, 360, 0, "°")), T("Sync", 0), S("Shape", 0.5), S("Smooth", 1), S("Skew", 0.5, bi), S("Width", 0.5)] },
  { id: 29, name: "Autoduck", note: "приближённая эмуляция", params: [EN, S("Ducking", 0.501), S("Attack", 0.1), S("Curve", 0.501), S("Time", 1), S("Shift", 0.5, lin(-50, 50, 0, "%")), S("Hold", 0), M("Shape", 0, ["Accel", "Accel 2", "Decel", "Decel 2", "S-Curve", "S-Curve 2"])] },
  { id: 10, name: "Trancer (Legacy)", note: "приближённая эмуляция", params: [EN, S("Ducking", 0.501), S("Attack", 0.1), S("Curve", 0.501)] },
  { id: 42, name: "Tape Stop", params: [EN, S("Stop Time", 0.2), S("Start Time", 0.2), H(0.333), H(0.333), T("Play (выкл = стоп)", 1), H(0.5), H()] },
  { id: 43, name: "Wow & Flutter", note: "приближённая эмуляция", params: [EN, S("Wow Rate", 0.2), H(0.3), S("Wow Depth", 0.3), S("Flutter Rate", 0.3), H(0.3), S("Flutter Depth", 0.2), H(), S("Random Rate", 0.2), H(), S("Random", 0.1)] },
  { id: 4, name: "MultiFX", note: "приближённая эмуляция", params: [EN, M("FX", 0, ["Delay", "Reverb", "LP Filter", "HP Filter", "Flanger", "Phaser", "Panner", "Vox"]), S("X", 0.5), S("Y", 0.5), M("LFO Rate", 0.61, ["1/8", "1/4", "3/8", "1/2", "3/4", "beat", "2 beats", "bar", "2 bars", "4 bars"]), S("LFO Amount", 0), M("LFO Shape", 0, SHAPES)] },
];

export const SPECS = new Map(list.map((s) => [s.id, s]));
export const SPEC_LIST = list;

const OTHER: Record<number, string> = {
  0: "MiniSynth", 1: "DW Sampler", 2: "GMSynth", 19: "Transistor Bass", 23: "SuperSaw", 24: "Tuner", 26: "Analyzer",
  39: "3x Osc", 47: "Note Echo", 52: "SoundFont", 1004: "Dynamic EQ", 1005: "Modulator", 1006: "De-esser", 1007: "Denoise", 1008: "Half Time",
};
export const moduleName = (type: number) => SPECS.get(type)?.name ?? OTHER[type] ?? `Модуль #${type}`;

export const DEFAULT_NOTES = [1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 0].map(Boolean); // C minor

export function newModule(type: number, patch: Record<number, number> = {}, mix = 1): Module {
  const spec = SPECS.get(type);
  const params = spec ? spec.params.map((p) => p.def) : [1];
  for (const [i, v] of Object.entries(patch)) params[+i] = v;
  return { uid: uid(), type, params, common: [0.5, mix, 0.5], notes: type === 25 ? [...DEFAULT_NOTES] : undefined };
}

export const BUILTIN_RACKS: { name: string; make: () => Module[] }[] = [
  { name: "Чистый вокал", make: () => [newModule(9, { 1: 0.27, 3: 1, 4: 0 }), newModule(8, { 1: 0.5, 2: 0.45, 3: 0.35 }), newModule(7, { 4: 0.45, 7: 0.62, 8: 0.66 }), newModule(32, { 1: 0.35, 3: 0.14 }), newModule(28)] },
  { name: "Автотюн", make: () => [newModule(25, { 1: 1 }), newModule(8, { 1: 0.45, 2: 0.45, 3: 0.3 }), newModule(32, { 1: 0.35, 3: 0.15 }), newModule(28)] },
  { name: "Эхо и пространство", make: () => [newModule(8, { 2: 0.4 }), newModule(16, { 2: 0.45, 3: 0.5 }), newModule(32, { 1: 0.6, 3: 0.25 })] },
  { name: "Телефон", make: () => [newModule(9, { 1: 0.68, 2: 0.3, 3: 0.5, 4: 0 }), newModule(6, { 1: 0.3, 3: 0.75 })] },
];
