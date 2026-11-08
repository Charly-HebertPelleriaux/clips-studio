"use client";

import { useRef } from "react";
import { clamp, type Clip } from "@/lib/edit-plan";
import { formatTime } from "@/lib/time";

interface Props {
  duration: number;
  time: number;
  clips: Clip[];
  draft: Clip | null;
  activeId: string | null;
  onSeek: (time: number) => void;
  onSelect: (id: string) => void;
}

/** Timeline : clic ou glisser pour se déplacer, extraits affichés en couleur. */
export default function Timeline({ duration, time, clips, draft, activeId, onSeek, onSelect }: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const seeking = useRef(false);
  const pct = (t: number) => `${clamp(t / duration, 0, 1) * 100}%`;

  const seekFromEvent = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect) return;
    onSeek(clamp((clientX - rect.left) / rect.width, 0, 1) * duration);
  };

  return (
    <div className="select-none">
      <div
        ref={trackRef}
        role="slider"
        aria-label="Position dans la vidéo"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(time)}
        tabIndex={0}
        className="relative h-14 cursor-pointer rounded-xl bg-panel-2"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          seeking.current = true;
          seekFromEvent(e.clientX);
        }}
        onPointerMove={(e) => seeking.current && seekFromEvent(e.clientX)}
        onPointerUp={() => (seeking.current = false)}
      >
        {clips.map((c, i) => (
          <button
            key={c.id}
            type="button"
            title={`Extrait ${i + 1}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => onSelect(c.id)}
            className={`absolute top-2 bottom-2 rounded-md text-left text-[11px] font-bold transition ${
              c.id === activeId ? "bg-accent text-accent-ink ring-2 ring-white" : "bg-accent/45 hover:bg-accent/70"
            }`}
            style={{ left: pct(c.start), width: `calc(${pct(c.end - c.start)} + 2px)` }}
          >
            <span className="px-1.5">{i + 1}</span>
          </button>
        ))}
        {draft && activeId === null && (
          <div
            className="pointer-events-none absolute top-2 bottom-2 rounded-md border-2 border-dashed border-white/80 bg-white/10"
            style={{ left: pct(draft.start), width: pct(draft.end - draft.start) }}
          />
        )}
        <div
          className="pointer-events-none absolute -top-1 -bottom-1 w-0.5 bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.4)]"
          style={{ left: pct(time) }}
        />
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] tabular-nums text-dim">
        <span>{formatTime(0, false)}</span>
        <span>{formatTime(duration / 2, false)}</span>
        <span>{formatTime(duration, false)}</span>
      </div>
    </div>
  );
}
