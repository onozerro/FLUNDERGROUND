import { useEffect, useState } from "react";
import { disableMic, enableMic, listDevices, render, setOutput, toggleMonitor } from "../audio/engine";
import { Depth, download, encodeWav } from "../audio/wav";
import { writeFlmProject } from "../rack/flm";
import { micStore, projectStore, toast, ui, useMic, useProject, useTransport, useUi } from "../store";
import { Button, Meter, Modal } from "./common";

const close = () => ui.set({ modal: "" });
const field = "h-9 w-full rounded-md bg-neutral-800 px-2 text-[13px] outline-none";
const label = "block space-y-1 text-xs text-neutral-400";

function MicDialog() {
  const mic = useMic();
  const p = useProject();
  const input = useTransport((s) => s.input);
  const u = useUi();
  useEffect(() => void listDevices(), []);
  const target = p.tracks.find((t) => t.arm) ?? p.tracks.find((t) => t.id === u.track) ?? p.tracks[p.tracks.length - 1];
  return (
    <Modal title="Микрофон" onClose={close}>
      <div className="space-y-4">
        <div className="flex gap-2">
          <Button className="h-9 flex-1" active={mic.on} onClick={() => (mic.on ? disableMic() : void enableMic())}>{mic.on ? "Микрофон включён — выключить" : "Включить микрофон"}</Button>
          {target && (
            <Button className="h-9 flex-1" active={target.monitor && mic.on} onClick={() => void toggleMonitor(target.id)}>
              {target.monitor && mic.on ? `Слышу себя (${target.name})` : "Слышать себя"}
            </Button>
          )}
        </div>
        {mic.error && <p className="rounded-md bg-red-950 p-2.5 text-xs text-red-200">{mic.error}</p>}
        <Meter level={mic.on ? input : 0} />
        <label className={label}>
          Устройство ввода
          <select className={field} value={mic.deviceId} onChange={(e) => { micStore.set({ deviceId: e.target.value }); void enableMic(e.target.value); }}>
            <option value="">По умолчанию</option>
            {mic.devices.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Микрофон ${i + 1}`}</option>)}
          </select>
        </label>
        {"setSinkId" in AudioContext.prototype && mic.outputs.length > 0 && (
          <label className={label}>
            Наушники / выход
            <select className={field} value={mic.outputId} onChange={(e) => void setOutput(e.target.value)}>
              <option value="">По умолчанию</option>
              {mic.outputs.filter((d) => d.deviceId !== "default").map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Выход ${i + 1}`}</option>)}
            </select>
          </label>
        )}
        <div className="grid grid-cols-2 gap-3">
          <label className={label}>
            Канал (для аудиокарт)
            <select className={field} value={mic.channel} onChange={(e) => micStore.set({ channel: e.target.value as "auto" })}>
              <option value="auto">Авто</option>
              <option value="1">Вход 1</option>
              <option value="2">Вход 2</option>
            </select>
          </label>
          <label className={label}>
            Усиление: {mic.gain > 0 ? "+" : ""}{mic.gain} дБ
            <input type="range" className="slider mt-3" min={-18} max={30} step={1} value={mic.gain} onChange={(e) => micStore.set({ gain: +e.target.value })} />
          </label>
        </div>
        <label className={label}>
          Поправка задержки записи: {mic.offset} мс {mic.latency > 0 && `(авто ≈ ${Math.round(mic.latency * 1000)} мс)`}
          <input type="range" className="slider" min={-200} max={300} step={5} value={mic.offset} onChange={(e) => micStore.set({ offset: +e.target.value })} />
        </label>
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" className="accent-amber-400" checked={mic.countIn} onChange={(e) => micStore.set({ countIn: e.target.checked })} />
          Отсчёт один такт перед записью
        </label>
        <p className="text-xs leading-relaxed text-neutral-500">
          Шумодав, эхоподавление и авто-громкость браузера отключены, голос пишется чистым, эффекты можно менять после записи. Слушайте себя только в проводных наушниках: Bluetooth даёт большую задержку. Если записанный голос отстаёт от бита, увеличьте поправку.
        </p>
      </div>
    </Modal>
  );
}

function ExportDialog() {
  const p = useProject();
  const [format, setFormat] = useState<"wav" | "flm">("wav");
  const [source, setSource] = useState("mix");
  const [range, setRange] = useState("all");
  const [depth, setDepth] = useState<Depth>(24);
  const [normalize, setNormalize] = useState(true);
  const [busy, setBusy] = useState(false);
  const hasRange = p.loop.end - p.loop.start > 0.05;

  const run = async () => {
    const q = projectStore.get().p;
    if (format === "flm") {
      const bytes = writeFlmProject(q);
      download(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/octet-stream" }), `${q.name || "project"}.flm`);
      toast("Структура проекта сохранена в FLM; аудиоклипы нужно экспортировать отдельно в WAV");
      close();
      return;
    }
    const clips = q.clips.filter((c) => source === "mix" || c.trackId === source);
    const useRange = range === "range" && hasRange;
    const from = useRange ? q.loop.start : 0;
    const to = useRange ? q.loop.end : Math.max(0, ...clips.map((c) => c.start + c.length));
    if (to - from <= 0) return toast("Нечего экспортировать: добавьте бит или запись");
    setBusy(true);
    try {
      const buffer = await render({ trackId: source === "mix" ? undefined : source, from, to, tail: !useRange });
      const name = source === "mix" ? q.name : `${q.name} - ${q.tracks.find((t) => t.id === source)?.name}`;
      download(encodeWav(buffer, depth, normalize), `${name}.wav`);
      toast("WAV готов");
      close();
    } catch (e) {
      toast(`Ошибка экспорта: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Экспорт проекта" onClose={close}>
      <div className="space-y-3">
        <label className={label}>
          Формат
          <select className={field} value={format} onChange={(e) => setFormat(e.target.value as "wav" | "flm")}>
            <option value="wav">WAV — аудио</option>
            <option value="flm">FLM — проект и эффекты</option>
          </select>
        </label>
        {format === "wav" ? (
          <>
            <label className={label}>
              Что
              <select className={field} value={source} onChange={(e) => setSource(e.target.value)}>
                <option value="mix">Весь микс</option>
                {p.tracks.map((t) => <option key={t.id} value={t.id}>Только дорожка «{t.name}»</option>)}
              </select>
            </label>
            <label className={label}>
              Участок
              <select className={field} value={range} onChange={(e) => setRange(e.target.value)}>
                <option value="all">Весь трек с хвостами эффектов</option>
                {hasRange && <option value="range">Выделенный диапазон</option>}
              </select>
            </label>
            <label className={label}>
              Качество
              <select className={field} value={depth} onChange={(e) => setDepth(+e.target.value as Depth)}>
                <option value={16}>16 бит</option>
                <option value={24}>24 бита</option>
                <option value={32}>32 бита float</option>
              </select>
            </label>
            <label className="flex items-center gap-2 text-[13px]">
              <input type="checkbox" className="accent-amber-400" checked={normalize} onChange={(e) => setNormalize(e.target.checked)} />
              Нормализовать до −0.3 дБ (без клиппинга)
            </label>
          </>
        ) : (
          <p className="text-xs leading-relaxed text-neutral-400">
            В FLM сохраняются дорожки и эффекты. Аудиоклипы экспортируются отдельно в WAV.
          </p>
        )}
        <Button className="h-10 w-full bg-amber-400 font-medium text-neutral-950 hover:bg-amber-300" disabled={busy} onClick={() => void run()}>
          {busy ? "Рендер…" : format === "wav" ? "Скачать WAV" : "Скачать FLM"}
        </Button>
      </div>
    </Modal>
  );
}

const KEYS = [
  ["Пробел", "играть / стоп"], ["R", "запись"], ["Home / Enter", "в начало"], ["S", "разрезать по курсору"],
  ["C / V", "ножницы / выделение"], ["Ctrl+X / C / V", "вырезать / копировать / вставить"], ["Ctrl+D", "дублировать"],
  ["Delete", "удалить"], ["Ctrl+A", "выделить всё"], ["Ctrl+Z / Ctrl+Y", "отменить / повторить"], ["L / M", "петля / метроном"],
  ["← →", "сдвинуть курсор на шаг сетки"], ["Ctrl + колесо", "масштаб"], ["Alt при перетаскивании", "без привязки к сетке"],
  ["Тянуть по линейке", "выделить диапазон"], ["Двойной клик по ползунку", "сброс"], ["Ctrl+S", "сохранить проект"],
];

export default function Dialogs() {
  const { modal } = useUi();
  if (modal === "mic") return <MicDialog />;
  if (modal === "export") return <ExportDialog />;
  if (modal === "help")
    return (
      <Modal title="Горячие клавиши" onClose={close}>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
          {KEYS.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="font-medium text-neutral-200">{k}</dt>
              <dd className="text-neutral-400">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-[11px] text-neutral-600">DSP эффектов основан на Honeydew (daijro, GPL-3.0).</p>
      </Modal>
    );
  return null;
}
