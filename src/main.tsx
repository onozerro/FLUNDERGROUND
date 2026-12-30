import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import { emptyProject, replaceProject, setDefaultRack, ui } from "./store";
import { loadDefaultRack } from "./rack/defaultPreset";

const root = createRoot(document.getElementById("root")!);

async function start() {
  try {
    setDefaultRack(await loadDefaultRack());
    const project = emptyProject();
    replaceProject(project);
    ui.set({ track: project.tracks[1].id });
    root.render(<StrictMode><App /></StrictMode>);
  } catch (error) {
    console.error("Не удалось подготовить стартовый проект", error);
    root.render(
      <div role="alert" className="p-6 text-sm text-red-300">
        Не удалось загрузить стартовый пресет ONEJAE. Проверьте файл ONEJAE.flmrack и перезапустите приложение.
      </div>,
    );
  }
}

void start();
