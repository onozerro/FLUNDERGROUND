/* Reader/writer for FL Studio Mobile files: .flmrack, .flmpst and .flm (layout as documented by Honeydew). */
import { Module, Project, uid } from "../types";
import { DEFAULT_NOTES, moduleName, newModule, SPECS } from "./specs";

interface Chunk { id: string; data: Uint8Array }

const ascii = (b: Uint8Array) => String.fromCharCode(...b);
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const cstr = (b: Uint8Array) => {
  const end = b.indexOf(0);
  return new TextDecoder().decode(b.subarray(0, end < 0 ? b.length : end));
};

function chunks(b: Uint8Array): Chunk[] {
  const out: Chunk[] = [];
  let off = 0;
  while (off + 8 <= b.length) {
    const id = ascii(b.subarray(off, off + 4));
    const size = Math.min(view(b).getUint32(off + 4, true), b.length - off - 8);
    out.push({ id, data: b.subarray(off + 8, off + 8 + size) });
    off += 8 + size;
  }
  return out;
}

const floats = (b: Uint8Array) => {
  const v = view(b);
  return Array.from({ length: b.length >> 2 }, (_, i) => {
    const x = v.getFloat32(i * 4, true);
    return Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0;
  });
};

function parseBody(type: number, children: Chunk[]): Module {
  const head = children.find((c) => c.id === "HEAD");
  if (head && head.data.length >= 4) {
    const t = view(head.data).getUint32(0, true);
    if (t !== type) type = t; // legacy Reverb saved inside a Reverb v2 slot
  }
  const m = SPECS.has(type) ? newModule(type) : { uid: uid(), type, params: [1], common: [0.5, 1, 0.5] as [number, number, number] };
  for (const c of children) {
    if (c.id === "PRMS") floats(c.data).forEach((v, i) => (m.params[i] = v));
    else if (c.id === "SMPR") floats(c.data).slice(0, 3).forEach((v, i) => (m.common[i] = v));
    else if (c.id === "DESC" && c.data.length >= 512) m.preset = cstr(c.data.subarray(256, 512)) || undefined;
    else if (c.id === "CSTM") {
      (m as Module).cstm = Array.from(c.data);
      if (type === 25) (m as Module).notes = c.data.length >= 12 ? Array.from(c.data.subarray(0, 12), (x) => x !== 0) : [...DEFAULT_NOTES];
    }
  }
  return m;
}

const parseModule = (c: Chunk) => parseBody(view(c.data).getUint32(0, true), chunks(c.data.subarray(8)));
const isModule = (c: Chunk) => (c.id === "RMOd" || c.id === "RMOD") && c.data.length >= 8;

export interface FlmProject {
  title: string;
  bpm: number;
  channels: { name: string; volume: number; pan: number; rack: Module[]; master: boolean }[];
}
export type FlmResult =
  | { kind: "rack"; modules: Module[] }
  | { kind: "project"; project: FlmProject };

function parseProject(bytes: Uint8Array): FlmProject {
  let title = "";
  let bpm = 120;
  const racks: { kind: number; volume: number; pan: number; rack: Module[] }[] = [];
  const names: string[] = [];
  for (const c of chunks(bytes.subarray(4))) {
    if (c.id === "HEAD" && c.data.length >= 272) {
      title = cstr(c.data.subarray(8, 264));
      const t = view(c.data).getFloat64(264, true);
      if (t >= 10 && t <= 999) bpm = t;
    } else if (c.id === "RACK" && c.data.length >= 8) {
      const children = chunks(c.data.subarray(8));
      const prm = children.find((x) => x.id === "RPRM");
      const p = prm ? floats(prm.data) : [];
      racks.push({ kind: view(c.data).getUint32(0, true), volume: p[0] ?? 0.8531, pan: p[1] ?? 0.5, rack: children.filter(isModule).map(parseModule) });
    } else if (c.id === "CHNL" && c.data.length >= 8) {
      const hd = chunks(c.data.subarray(8)).find((x) => x.id === "CHHD");
      names.push(hd ? cstr(hd.data.subarray(0, 1024)) : "");
    }
  }
  if (!racks.length) throw new Error("В проекте нет каналов");
  racks.sort((a, b) => a.kind - b.kind);
  return {
    title, bpm,
    channels: racks.map((r, i) => ({ name: names[i] || (i ? `Канал ${i}` : "Мастер"), volume: r.volume, pan: r.pan, rack: r.rack, master: i === 0 })),
  };
}

export function readFlm(buffer: ArrayBuffer): FlmResult {
  const bytes = new Uint8Array(buffer);
  if (ascii(bytes.subarray(0, 4)) === "10LF") return { kind: "project", project: parseProject(bytes) };
  const top = chunks(bytes);
  const modules = top.filter(isModule).map(parseModule);
  if (modules.length) return { kind: "rack", modules };
  const head = top.find((c) => c.id === "HEAD");
  if (head && head.data.length >= 4) return { kind: "rack", modules: [parseBody(view(head.data).getUint32(0, true), top)] };
  throw new Error("Не похоже на пресет FL Studio Mobile (.flmrack / .flmpst / .flm)");
}

/* ---------- writer ---------- */
const join = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};
const u32 = (n: number) => { const b = new Uint8Array(4); view(b).setUint32(0, n, true); return b; };
const f32s = (a: number[]) => { const b = new Uint8Array(a.length * 4); a.forEach((x, i) => view(b).setFloat32(i * 4, x, true)); return b; };
const chunk = (id: string, data: Uint8Array) => join([new TextEncoder().encode(id), u32(data.length), data]);

export function writeRack(rack: Module[]): Uint8Array {
  return join(rack.map((m, i) => {
    const desc = new Uint8Array(516);
    desc.set(new TextEncoder().encode((m.preset || moduleName(m.type)).slice(0, 200)), 256);
    const parts = [
      u32(m.type), u32(i + 2),
      chunk("HEAD", join([u32(m.type), u32(0), new Uint8Array([1])])),
      chunk("DESC", desc),
      chunk("PRMS", f32s(m.params)),
      chunk("SMPR", f32s(m.common)),
    ];
    let cstm = m.cstm ? Uint8Array.from(m.cstm) : undefined;
    if (m.type === 25 && m.notes) {
      const blob = new Uint8Array(Math.max(20, cstm?.length ?? 0));
      if (cstm) blob.set(cstm);
      m.notes.forEach((n, k) => (blob[k] = n ? 1 : 0));
      cstm = blob;
    }
    if (cstm) parts.push(chunk("CSTM", cstm));
    return chunk("RMOd", join(parts));
  }));
}

function fixedString(value: string, length: number) {
  const out = new Uint8Array(length);
  out.set(new TextEncoder().encode(value).subarray(0, length));
  return out;
}

function writeRackChunk(kind: number, volume: number, pan: number, rack: Module[], mute = false, solo = false) {
  const children = join([
    chunk("RHED", join([u32(0), u32(rack.length + 2), u32(0xffffffff), u32(0xffffffff)])),
    chunk("RPRM", f32s([volume, pan, +mute, +solo, 0.5, 0.5])),
    writeRack(rack),
  ]);
  return chunk("RACK", join([u32(kind), new TextEncoder().encode("10KR"), children]));
}

function writeChannelChunk(name: string, order: number, id: number, volume: number, mute: boolean, solo: boolean) {
  const channelHeader = new Uint8Array(1096);
  channelHeader.set(fixedString(name, 1024));
  const headerView = view(channelHeader);
  headerView.setUint32(1024, 1, true);
  headerView.setFloat64(1028, order, true);
  headerView.setFloat32(1036, order / 4, true);
  headerView.setUint32(1056, +mute, true);
  headerView.setUint32(1060, +solo, true);
  headerView.setUint32(1080, id, true);
  const nameBytes = new TextEncoder().encode(name);
  const channelChildren = join([
    chunk("CHHD", channelHeader),
    chunk("SEND", join([u32(0), f32s([1, Math.min(1, 10 ** (3.3 * volume ** 0.6 - 3)), 1, 0.853, volume])])),
    chunk("TRKH", chunk("DESc", join([
      u32(2), u32(0xffffffff), u32(0xffffffff), new Uint8Array(16),
      fixedString(name, 1024), u32(nameBytes.length), nameBytes,
    ]))),
  ]);
  return chunk("CHNL", join([u32(0x100), new TextEncoder().encode("20HC"), channelChildren]));
}

export function writeFlmProject(project: Project): Uint8Array {
  const head = new Uint8Array(368);
  const headView = view(head);
  headView.setUint32(0, 4, true);
  head.set(fixedString(project.name, 256), 8);
  headView.setFloat64(264, project.bpm, true);
  headView.setFloat64(272, project.loop.start * project.bpm / 60, true);
  headView.setFloat64(280, project.loop.end * project.bpm / 60, true);

  const metadata = new Uint8Array(3081);
  metadata.set(fixedString(new Date().toISOString().replace("T", " ").replace(/:/g, "-").slice(0, 19), 256));
  metadata.set(fixedString(project.name, 256), 520);
  const channels = [
    { name: "Master", volume: project.master.volume, pan: 0.5, mute: false, solo: false, rack: project.master.rack, master: true },
    ...project.tracks.map((track) => ({ ...track, master: false })),
  ];
  const racks = channels.map((channel) =>
    writeRackChunk(channel.master ? 0 : 0x100, channel.volume, channel.pan, channel.rack, channel.mute, channel.solo),
  );
  const channelChunks = channels.map((channel, i) => {
    if (!channel.master) return writeChannelChunk(channel.name, i, i, channel.volume, channel.mute, channel.solo);
    const masterHeader = new Uint8Array(1096);
    masterHeader.set(fixedString("Master", 1024));
    view(masterHeader).setFloat64(1028, 0, true);
    return chunk("CHNL", join([
      u32(0), new TextEncoder().encode("20HC"),
      chunk("CHHD", masterHeader),
    ]));
  });
  return join([
    new TextEncoder().encode("10LF"),
    chunk("HEAD", head),
    chunk("KEYB", join([u32(2), new TextEncoder().encode("[]")])),
    chunk("META", metadata),
    chunk("TDIV", new Uint8Array([4, 4])),
    ...racks,
    ...channelChunks,
  ]);
}
