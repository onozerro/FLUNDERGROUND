import { useEffect } from "react";
import { copy, cut, duplicate, paste, remove, selectAll, snapTime, split } from "./actions";
import { init, record, seek, togglePlay } from "./audio/engine";
import { download } from "./audio/wav";
import Dialogs from "./components/Dialogs";
import Rack from "./components/Rack";
import Timeline from "./components/Timeline";
import TopBar from "./components/TopBar";
import { packProject, startAutosave } from "./project";
import { patch, projectStore, redo, toast, transport, ui, undo, useUi } from "./store";

let restored = false;

function onKey(e: KeyboardEvent) {
  const el = e.target as HTMLElement;
  const typing = el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !["range", "checkbox"].includes((el as HTMLInputElement).type)) || el.tagName === "SELECT";
  if (e.code === "Escape") return ui.set({ modal: "", selected: [], tool: "select" });
  if (typing || ui.get().modal) return;
  const mod = e.ctrlKey || e.metaKey;
  // e.code keeps shortcuts working with a Russian keyboard layout
  const actions: Record<string, (() => void) | undefined> = mod
    ? {
        KeyZ: e.shiftKey ? redo : undo,
        KeyY: redo,
        KeyX: cut,
        KeyC: copy,
        KeyV: () => paste(),
        KeyD: duplicate,
        KeyA: selectAll,
        KeyS: () => { download(packProject(), `${projectStore.get().p.name || "project"}.hdstudio`); toast("Проект сохранён"); },
      }
    : {
        Space: togglePlay,
        KeyR: () => void record(),
        KeyS: () => split(transport.get().pos),
        KeyC: () => ui.set({ tool: "cut" }),
        KeyV: () => ui.set({ tool: "select" }),
        KeyL: () => patch((p) => ({ ...p, loop: { ...p.loop, on: !p.loop.on, end: p.loop.end > p.loop.start ? p.loop.end : p.loop.start + (240 / p.bpm) * 2 } })),
        KeyM: () => patch((p) => ({ ...p, metronome: !p.metronome })),
        Delete: remove,
        Backspace: remove,
        Home: () => seek(0),
        Enter: el.tagName === "BUTTON" ? undefined : () => seek(0),
        ArrowLeft: el.tagName === "INPUT" ? undefined : () => seek(snapTime(transport.get().pos - (60 / projectStore.get().p.bpm) * (ui.get().snap || 0.25))),
        ArrowRight: el.tagName === "INPUT" ? undefined : () => seek(snapTime(transport.get().pos + (60 / projectStore.get().p.bpm) * (ui.get().snap || 0.25))),
      };
  const action = actions[e.code];
  if (!action) return;
  e.preventDefault();
  if (e.repeat && (e.code === "Space" || e.code === "KeyR")) return;
  action();
}

export default function App() {
  const u = useUi();

  useEffect(() => {
    if (!restored) {
      restored = true;
      void startAutosave();
    }
    // browsers allow audio only after a user gesture
    const wake = () => void init().catch(() => {});
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <div className="flex h-dvh select-none flex-col overflow-hidden bg-neutral-950 text-neutral-200">
      <TopBar />
      <main className="flex min-h-0 flex-1 max-md:flex-col">
        <Timeline />
        {u.rackOpen && <Rack />}
      </main>
      <Dialogs />
      {(u.toast || u.busy) && (
        <div role="status" className="pointer-events-none fixed bottom-16 left-1/2 z-[60] max-w-[90vw] -translate-x-1/2 rounded-md border border-neutral-700 bg-neutral-800 px-4 py-2 text-[13px] shadow-lg">
          {u.busy || u.toast}
        </div>
      )}
    </div>
  );
}
