export interface Module {
  uid: string;
  type: number;
  params: number[];
  common: [number, number, number]; // post gain, mix, wet pan
  notes?: boolean[]; // Pitcher scale
  preset?: string;
  cstm?: number[];
}

export interface Track {
  id: string;
  name: string;
  volume: number;
  pan: number;
  mute: boolean;
  solo: boolean;
  arm: boolean;
  monitor: boolean;
  rack: Module[];
}

export interface Clip {
  id: string;
  trackId: string;
  sampleId: string;
  start: number; // seconds
  offset: number;
  length: number;
  gain: number;
  fadeIn: number;
  fadeOut: number;
}

export interface Project {
  name: string;
  bpm: number;
  metronome: boolean;
  loop: { on: boolean; start: number; end: number };
  tracks: Track[];
  master: { volume: number; rack: Module[] };
  clips: Clip[];
}

export interface Sample {
  id: string;
  name: string;
  sr: number;
  l: Float32Array;
  r: Float32Array;
  peaks: Float32Array; // max |x| per PEAK_BLOCK samples
}

export const PEAK_BLOCK = 256;
export const uid = () => Math.random().toString(36).slice(2, 10);
