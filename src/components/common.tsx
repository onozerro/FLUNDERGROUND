import { ReactNode, useEffect, useRef } from "react";
import { cn } from "../utils/cn";

const P: Record<string, ReactNode> = {
  play: <path d="M7 4.5v15l12-7.5z" fill="currentColor" />,
  stop: <rect x="6" y="6" width="12" height="12" rx="1" fill="currentColor" />,
  rec: <circle cx="12" cy="12" r="6.5" fill="currentColor" />,
  loop: <path d="M17 3l3 3-3 3M20 6H8a4 4 0 00-4 4v1M7 21l-3-3 3-3M4 18h12a4 4 0 004-4v-1" />,
  metro: <path d="M8 21h8l-2.5-17h-3zM12 14l6-8" />,
  mic: <path d="M12 3a3 3 0 00-3 3v5a3 3 0 006 0V6a3 3 0 00-3-3zM5.5 11a6.5 6.5 0 0013 0M12 17.5V21" />,
  phones: <path d="M4 14v-2a8 8 0 0116 0v2M4 14h3v6H5a1 1 0 01-1-1zM20 14h-3v6h2a1 1 0 001-1z" />,
  cursor: <path d="M6 3l12 9-5.5 1L16 20l-2.8 1.2-3.2-7-4 3.8z" />,
  scissors: <path d="M6 9a3 3 0 100-6 3 3 0 000 6zM6 21a3 3 0 100-6 3 3 0 000 6zM8.5 7.5L20 18M8.5 16.5L20 6" />,
  undo: <path d="M9 8L4 12l5 4M4 12h10a6 6 0 016 6" />,
  redo: <path d="M15 8l5 4-5 4M20 12H10a6 6 0 00-6 6" />,
  plus: <path d="M12 5v14M5 12h14" />,
  x: <path d="M6 6l12 12M18 6L6 18" />,
  up: <path d="M6 14l6-6 6 6" />,
  down: <path d="M6 10l6 6 6-6" />,
  power: <path d="M12 3v8M7 6.5a8 8 0 1010 0" />,
  sliders: <path d="M5 4v16M12 4v16M19 4v16M3 9h4M10 15h4M17 7h4" />,
};

export function Icon({ name, className }: { name: keyof typeof P; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("h-4 w-4 shrink-0", className)} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {P[name]}
    </svg>
  );
}

export function Button({ children, onClick, active, title, className, disabled }: { children: ReactNode; onClick?: () => void; active?: boolean; title?: string; className?: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      disabled={disabled}
      onClick={(e) => { e.currentTarget.blur(); onClick?.(); }}
      className={cn(
        "inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[13px] transition-colors disabled:opacity-30",
        active ? "bg-neutral-200 text-neutral-900" : "bg-neutral-800 text-neutral-200 hover:bg-neutral-700",
        className,
      )}
    >
      {children}
    </button>
  );
}

/** Range input; double click restores the default. */
export function Slider({ value, onChange, def, min = 0, max = 1, step = 0.001, title, className }: { value: number; onChange: (v: number) => void; def?: number; min?: number; max?: number; step?: number; title?: string; className?: string }) {
  return (
    <input
      type="range" title={title} aria-label={title} min={min} max={max} step={step} value={value}
      onChange={(e) => onChange(+e.target.value)}
      onDoubleClick={() => def !== undefined && onChange(def)}
      onPointerUp={(e) => e.currentTarget.blur()}
      className={cn("slider", className)}
    />
  );
}

export function Meter({ level, vertical }: { level: number; vertical?: boolean }) {
  const db = level > 0 ? 20 * Math.log10(level) : -90;
  const k = Math.max(0, Math.min(1, (db + 54) / 54));
  const color = db > -0.5 ? "bg-red-500" : db > -9 ? "bg-amber-400" : "bg-emerald-500";
  return (
    <div className={cn("overflow-hidden rounded-full bg-neutral-800", vertical ? "flex w-1.5 flex-col justify-end self-stretch" : "h-1.5 w-full")}>
      <div className={color} style={vertical ? { height: `${k * 100}%` } : { width: `${k * 100}%`, height: "100%" }} />
    </div>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-label={title} className="max-h-[90vh] w-full max-w-md overflow-auto rounded-lg border border-neutral-800 bg-neutral-900 p-5 outline-none">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold">{title}</h2>
          <Button title="Закрыть" onClick={onClose} className="h-7 w-7 px-0"><Icon name="x" /></Button>
        </div>
        {children}
      </div>
    </div>
  );
}
