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
  /** Moments forts proposés par l'IA, signalés par un trait en haut de la piste. */
  suggestions?: { start: number; end: number }[];
}

/**
 * Timeline : clic ou glisser pour se déplacer, flèches du clavier (Maj = 5 s),
 * extraits affichés en orange, nouvel extrait en pointillés.
 */
export default function Timeline({ duration, time, clips, draft, activeId, onSeek, onSelect, suggestions = [] }: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const seeking = useRef(false);
  const pct = (t: number) => `${clamp(t / duration, 0, 1) * 100}%`;
  const active = activeId ? clips.find((c) => c.id === activeId) : draft;
  const keyframes = active?.framing.keyframes ?? [];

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
        aria-valuetext={formatTime(time, false)}
        tabIndex={0}
        className="relative h-14 cursor-pointer rounded-xl border border-line bg-raised/50"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          seeking.current = true;
          seekFromEvent(e.clientX);
        }}
        onPointerMove={(e) => seeking.current && seekFromEvent(e.clientX)}
        onPointerUp={() => (seeking.current = false)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
          e.preventDefault();
          const step = (e.shiftKey ? 5 : 1) * (e.key === "ArrowLeft" ? -1 : 1);
          onSeek(clamp(time + step, 0, duration));
        }}
      >
        {/* Graduations : 10 intervalles réguliers. */}
        <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 flex h-2 justify-between px-px">
          {Array.from({ length: 11 }, (_, i) => (
            <span key={i} className="w-px bg-line-strong" />
          ))}
        </span>

        {clips.map((c, i) => {
          const active = c.id === activeId;
          return (
            <button
              key={c.id}
              type="button"
              title={`Extrait ${i + 1}`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => onSelect(c.id)}
              className={`absolute top-2 bottom-3 overflow-hidden rounded-md border text-left text-[11px] font-bold transition-colors duration-150 ${
                active
                  ? "z-10 border-fg/80 bg-accent text-on-accent shadow-[0_0_0_1px_rgb(0_0_0/0.4)]"
                  : "border-accent/60 bg-accent/25 text-accent hover:bg-accent/40"
              }`}
              style={{ left: pct(c.start), width: `max(6px, ${pct(c.end - c.start)})` }}
            >
              <span className="px-1.5">{i + 1}</span>
            </button>
          );
        })}
        {draft && activeId === null && (
          <div
            className="pointer-events-none absolute top-2 bottom-3 rounded-md border-2 border-dashed border-fg/55 bg-fg/[0.07]"
            style={{ left: pct(draft.start), width: pct(draft.end - draft.start) }}
          />
        )}
        {/* Moments forts proposés par l'IA. */}
        {suggestions.map((m) => (
          <span
            key={`${m.start}-${m.end}`}
            aria-hidden="true"
            className="pointer-events-none absolute top-[3px] h-[3px] rounded-full bg-accent/60"
            style={{ left: pct(m.start), width: pct(m.end - m.start) }}
          />
        ))}
        {/* Points de cadrage de l'extrait actif. */}
        {keyframes.map((k) => (
          <span
            key={k.t}
            aria-hidden="true"
            title="Point de cadrage"
            className="pointer-events-none absolute top-[3px] z-30 h-2 w-2 -translate-x-1/2 rotate-45 rounded-[2px] bg-fg shadow-[0_0_0_1.5px_var(--canvas)]"
            style={{ left: pct(k.t) }}
          />
        ))}
        <div className="pointer-events-none absolute -top-1 -bottom-1 z-20 w-0.5 -translate-x-1/2 bg-fg" style={{ left: pct(time) }}>
          <span className="absolute -top-1 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rounded-full bg-fg shadow-[0_0_0_2px_var(--canvas)]" />
        </div>
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] tabular-nums text-subtle">
        <span>{formatTime(0, false)}</span>
        <span>{formatTime(duration / 2, false)}</span>
        <span>{formatTime(duration, false)}</span>
      </div>
    </div>
  );
}
