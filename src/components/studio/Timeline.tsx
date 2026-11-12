"use client";

import { useRef, type KeyboardEvent } from "react";
import { clamp, type CompositionSegment, type SubtitleCue } from "@/lib/edit-plan";
import { MODE_LABELS } from "@/lib/montage/labels";
import { formatTime } from "@/lib/time";

interface Props {
  /** Bornes du clip dans la vidéo source (secondes). */
  start: number;
  end: number;
  /** Tête de lecture (secondes, dans la vidéo source). */
  time: number;
  onSeek: (time: number) => void;
  /** Plans du montage automatique, montrés comme des bandes. */
  segments?: CompositionSegment[];
  /** Sous-titres, montrés comme de petits traits. */
  cues?: SubtitleCue[];
}

/**
 * Timeline du clip ouvert, et seulement de lui (refonte du 12 novembre 2026 : le studio ne montre
 * plus le reste de la vidéo). Clic ou glisser pour se déplacer ; flèches du clavier (Maj : 5 s),
 * Début / Fin. Bandes : les plans du montage automatique ; traits : les sous-titres.
 * Les temps affichés partent de 0 (début du clip).
 */
export default function Timeline({ start, end, time, onSeek, segments = [], cues = [] }: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const seeking = useRef(false);
  const length = Math.max(end - start, 0.001);
  const pct = (t: number) => `${clamp((t - start) / length, 0, 1) * 100}%`;
  const at = clamp(time, start, end);

  const seekFromEvent = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect) return;
    onSeek(start + clamp((clientX - rect.left) / rect.width, 0, 1) * length);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 5 : 1;
    const next =
      e.key === "ArrowLeft" ? at - step : e.key === "ArrowRight" ? at + step : e.key === "Home" ? start : e.key === "End" ? end : null;
    if (next === null) return;
    e.preventDefault();
    // Les flèches de la page (raccourcis) ne doivent pas avancer une seconde fois.
    e.stopPropagation();
    onSeek(clamp(next, start, end));
  };

  // Repères de temps : 0, puis toutes les 5 s (10 s pour un long clip), et la fin.
  const every = length > 40 ? 10 : 5;
  const ticks = Array.from({ length: Math.floor(length / every) }, (_, i) => (i + 1) * every).filter((s) => length - s > every / 2);

  return (
    <div>
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label="Position dans le clip"
        aria-valuemin={0}
        aria-valuemax={Math.round(length)}
        aria-valuenow={Math.round(at - start)}
        aria-valuetext={`${formatTime(at - start)} sur ${formatTime(length)}`}
        onKeyDown={onKeyDown}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          seeking.current = true;
          seekFromEvent(e.clientX);
        }}
        onPointerMove={(e) => seeking.current && seekFromEvent(e.clientX)}
        onPointerUp={() => (seeking.current = false)}
        onPointerCancel={() => (seeking.current = false)}
        className="relative h-14 cursor-pointer touch-none select-none overflow-hidden rounded-xl bg-raised/60 outline-none ring-accent focus-visible:ring-2"
      >
        {/* Plans du montage automatique. */}
        {segments.map((s, i) => (
          <span
            key={`${s.start}-${i}`}
            className={`absolute inset-y-0 flex items-start overflow-hidden border-l border-canvas/60 px-1.5 pt-1 text-[10px] font-semibold text-muted first:border-l-0 ${
              i % 2 ? "bg-accent/[0.10]" : "bg-accent/[0.18]"
            }`}
            style={{ left: pct(s.start), width: `calc(${pct(s.end)} - ${pct(s.start)})` }}
            title={`${MODE_LABELS[s.mode].label} · ${formatTime(s.start - start, false)} – ${formatTime(s.end - start, false)}`}
          >
            <span className="truncate">{MODE_LABELS[s.mode].label}</span>
          </span>
        ))}
        {/* Sous-titres. */}
        {cues.map((c, i) => (
          <span
            key={`${c.start}-${i}`}
            aria-hidden="true"
            className="absolute bottom-2 h-1.5 rounded-full bg-fg/35"
            style={{ left: pct(c.start), width: `max(2px, calc(${pct(c.end)} - ${pct(c.start)} - 2px))` }}
          />
        ))}
        {/* Tête de lecture. */}
        <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-fg" style={{ left: pct(at) }}>
          <span className="absolute -top-0.5 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-fg" />
        </span>
      </div>
      <div aria-hidden="true" className="relative mt-1.5 h-4 text-[11px] tabular-nums text-subtle">
        <span className="absolute left-0">0:00</span>
        {ticks.map((s) => (
          <span key={s} className="absolute -translate-x-1/2" style={{ left: `${(s / length) * 100}%` }}>
            {formatTime(s, false)}
          </span>
        ))}
        <span className="absolute right-0">{formatTime(length, false)}</span>
      </div>
    </div>
  );
}
