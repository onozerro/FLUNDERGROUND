/* Project file (.hdstudio, lossless, with audio) and autosave in IndexedDB. */
import { makeSample } from "./audio/engine";
import { projectStore, replaceProject, samples, ui } from "./store";
import { Project } from "./types";

interface Stored { id: string; name: string; sr: number; mono: boolean; length: number }

const used = (p: Project) => [...new Set(p.clips.map((c) => c.sampleId))].map((id) => samples.get(id)!).filter(Boolean);

export function packProject(): Blob {
  const project = projectStore.get().p;
  const list = used(project);
  const meta: Stored[] = list.map((s) => ({ id: s.id, name: s.name, sr: s.sr, mono: s.l === s.r, length: s.l.length }));
  let json = JSON.stringify({ project, samples: meta });
  let bytes = new TextEncoder().encode(json);
  while (bytes.length % 4) { json += " "; bytes = new TextEncoder().encode(json); }
  const head = new Uint32Array([0x54534448, bytes.length]); // "HDST"
  const audio = list.flatMap((s) => (s.l === s.r ? [s.l] : [s.l, s.r]));
  return new Blob([head, bytes, ...(audio as Float32Array<ArrayBuffer>[])], { type: "application/octet-stream" });
}

function apply(project: Project) {
  replaceProject(project);
  ui.set({ selected: [], track: project.tracks[0]?.id ?? "master" });
}

export async function openProject(file: File) {
  const buffer = await file.arrayBuffer();
  const [magic, size] = new Uint32Array(buffer, 0, 2);
  if (magic !== 0x54534448) throw new Error("Это не файл проекта .hdstudio");
  const { project, samples: meta } = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, size))) as { project: Project; samples: Stored[] };
  let offset = 8 + size;
  const read = (length: number) => {
    const a = new Float32Array(buffer.slice(offset, offset + length * 4));
    offset += length * 4;
    return a;
  };
  for (const s of meta) {
    const l = read(s.length);
    samples.set(s.id, makeSample(s.id, s.name, l, s.mono ? l : read(s.length), s.sr));
  }
  apply(project);
}

/* ---------- autosave ---------- */
const open = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open("hd-studio", 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore("project");
      r.result.createObjectStore("samples");
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
const done = <T>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export async function startAutosave() {
  let db: IDBDatabase;
  const saved = new Set<string>();
  try {
    db = await open();
    const project = await done<Project | undefined>(db.transaction("project").objectStore("project").get("current"));
    if (project) {
      const store = db.transaction("samples").objectStore("samples");
      const rows = await done<{ id: string; name: string; sr: number; l: Float32Array; r: Float32Array }[]>(store.getAll());
      const needed = new Set(project.clips.map((c) => c.sampleId));
      for (const s of rows) {
        saved.add(s.id);
        if (needed.has(s.id)) samples.set(s.id, makeSample(s.id, s.name, s.l, s.r, s.sr));
      }
      apply({ ...project, tracks: project.tracks.map((t) => ({ ...t, monitor: false })), clips: project.clips.filter((c) => samples.has(c.sampleId)) });
      const unused = rows.filter((r) => !needed.has(r.id));
      if (unused.length) {
        const tx = db.transaction("samples", "readwrite").objectStore("samples");
        unused.forEach((r) => { tx.delete(r.id); saved.delete(r.id); });
      }
    }
  } catch {
    return; // storage unavailable (private mode / sandbox)
  }
  let timer = 0;
  projectStore.subscribe(() => {
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      const project = projectStore.get().p;
      const tx = db.transaction(["project", "samples"], "readwrite");
      tx.objectStore("project").put(project, "current");
      for (const s of used(project)) {
        if (saved.has(s.id)) continue;
        tx.objectStore("samples").put({ id: s.id, name: s.name, sr: s.sr, l: s.l, r: s.r }, s.id);
        saved.add(s.id);
      }
    }, 1200);
  });
}
