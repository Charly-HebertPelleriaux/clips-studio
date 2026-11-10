"use client";

import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { clamp, freeBounds, MIN_CLIP_SECONDS, type Clip } from "@/lib/edit-plan";
import { formatTime } from "@/lib/time";

interface Props {
  duration: number;
  time: number;
  clips: Clip[];
  draft: Clip | null;
  activeId: string | null;
  onSeek: (time: number) => void;
  onSelect: (id: string) => void;
  /** Clic sur le brouillon (zone en pointillés) : le sélectionner pour le régler. */
  onSelectDraft?: () => void;
  /** Extrait déplacé ou redimensionné à la souris (id null = nouvel extrait en cours de réglage). */
  onEdit: (id: string | null, patch: Partial<Clip>) => void;
  /** Moments forts proposés par l'IA, signalés par un trait en haut de la piste. */
  suggestions?: { start: number; end: number }[];
}

type DragMode = "move" | "start" | "end";
interface Drag {
  id: string | null;
  mode: DragMode;
  originX: number;
  clip: Clip;
  bounds: { min: number; max: number };
  moved: boolean;
}

/** Largeur (px) des poignées de redimensionnement, aux deux bords d'un extrait. */
const HANDLE_PX = 8;
const round = (t: number) => Math.round(t * 100) / 100;

/**
 * Timeline : clic ou glisser pour se déplacer, flèches du clavier (Maj = 5 s).
 * Extraits en orange : glisser le milieu pour déplacer, un bord pour changer le début ou la fin.
 * Nouvel extrait en pointillés, manipulable de la même façon. Jamais de chevauchement :
 * un extrait s'arrête contre ses voisins.
 */
export default function Timeline({
  duration,
  time,
  clips,
  draft,
  activeId,
  onSeek,
  onSelect,
  onSelectDraft,
  onEdit,
  suggestions = [],
}: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const seeking = useRef(false);
  const drag = useRef<Drag | null>(null);
  const [dragging, setDragging] = useState<DragMode | null>(null);
  const pct = (t: number) => `${clamp(t / duration, 0, 1) * 100}%`;
  const active = activeId ? clips.find((c) => c.id === activeId) : draft;
  const keyframes = active?.framing.keyframes ?? [];

  const seekFromEvent = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect) return;
    onSeek(clamp((clientX - rect.left) / rect.width, 0, 1) * duration);
  };

  /** Début d'une manipulation : bord gauche, bord droit ou milieu de la barre. */
  const startDrag = (e: ReactPointerEvent<HTMLElement>, id: string | null, clip: Clip) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const bar = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - bar.left;
    const edge = Math.min(HANDLE_PX, bar.width / 3);
    const mode: DragMode = x <= edge ? "start" : x >= bar.width - edge ? "end" : "move";
    let bounds = freeBounds(clip, clips, duration);
    // Brouillon déjà posé sur un extrait (cas rare) : pas de bornes, l'erreur reste affichée.
    if (bounds.min > clip.start + 0.001 || bounds.max < clip.end - 0.001) bounds = { min: 0, max: duration };
    drag.current = { id, mode, originX: e.clientX, clip, bounds, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const moveDrag = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    const rect = trackRef.current?.getBoundingClientRect();
    if (!d || !rect) return;
    const dx = e.clientX - d.originX;
    if (!d.moved && Math.abs(dx) < 3) return; // simple clic : pas de déplacement
    if (!d.moved) {
      d.moved = true;
      setDragging(d.mode);
      if (d.id !== activeId) d.id ? onSelect(d.id) : undefined;
    }
    const delta = (dx / rect.width) * duration;
    const { clip, bounds } = d;
    if (d.mode === "move") {
      const length = clip.end - clip.start;
      const start = round(clamp(clip.start + delta, bounds.min, bounds.max - length));
      const shift = start - clip.start;
      const keyframes = clip.framing.keyframes?.map((k) => ({ ...k, t: round(k.t + shift) }));
      onEdit(d.id, {
        start,
        end: round(start + length),
        ...(keyframes ? { framing: { ...clip.framing, keyframes } } : {}),
      });
      onSeek(start);
    } else if (d.mode === "start") {
      const start = round(clamp(clip.start + delta, bounds.min, clip.end - MIN_CLIP_SECONDS));
      onEdit(d.id, { start });
      onSeek(start);
    } else {
      const end = round(clamp(clip.end + delta, clip.start + MIN_CLIP_SECONDS, bounds.max));
      onEdit(d.id, { end });
      onSeek(end);
    }
  };

  const endDrag = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    drag.current = null;
    setDragging(null);
    // Clic simple : sélection de l'extrait, ou du brouillon.
    if (d && !d.moved) {
      if (d.id) onSelect(d.id);
      else if (activeId !== null) onSelectDraft?.();
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  const barHandlers = (id: string | null, clip: Clip) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => startDrag(e, id, clip),
    onPointerMove: moveDrag,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
  });

  /** Poignées visibles au survol (et pendant la manipulation) aux deux bords d'une barre. */
  const handles = (
    <>
      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-2 cursor-ew-resize rounded-l-md bg-fg/0 transition-colors group-hover:bg-fg/25" />
      <span aria-hidden="true" className="absolute inset-y-0 right-0 w-2 cursor-ew-resize rounded-r-md bg-fg/0 transition-colors group-hover:bg-fg/25" />
    </>
  );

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
        title="Cliquez ou glissez pour vous déplacer. Flèches : 1 s, Maj + flèches : 5 s"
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
          const isActive = c.id === activeId;
          return (
            <button
              key={c.id}
              type="button"
              title={`Extrait ${i + 1} : glissez pour le déplacer, ou tirez un bord pour changer le début ou la fin`}
              {...barHandlers(c.id, c)}
              onClick={(e) => e.preventDefault()}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onSelect(c.id)}
              className={`group absolute top-2 bottom-3 touch-none overflow-hidden rounded-md border text-left text-[11px] font-bold transition-colors duration-150 ${
                dragging && isActive ? (dragging === "move" ? "cursor-grabbing" : "cursor-ew-resize") : "cursor-grab"
              } ${
                isActive
                  ? "z-10 border-fg/80 bg-accent text-on-accent shadow-[0_0_0_1px_rgb(0_0_0/0.4)]"
                  : "border-accent/60 bg-accent/25 text-accent hover:bg-accent/40"
              }`}
              style={{ left: pct(c.start), width: `max(6px, ${pct(c.end - c.start)})` }}
            >
              <span className="pointer-events-none px-1.5">{i + 1}</span>
              {handles}
            </button>
          );
        })}
        {/* Brouillon du prochain extrait : toujours visible, plus discret quand un extrait est sélectionné. */}
        {draft && (
          <div
            title={
              activeId === null
                ? "Nouvel extrait : glissez pour le déplacer, ou tirez un bord pour changer le début ou la fin"
                : "Prochain extrait : cliquez pour le régler, ou glissez pour le déplacer"
            }
            data-testid="timeline-draft"
            {...barHandlers(null, draft)}
            className={`group absolute top-2 bottom-3 touch-none rounded-md border-2 border-dashed ${
              activeId === null ? "border-fg/55 bg-fg/[0.07]" : "border-fg/25 bg-transparent hover:border-fg/45"
            } ${dragging && activeId === null ? (dragging === "move" ? "cursor-grabbing" : "cursor-ew-resize") : "cursor-grab"}`}
            style={{ left: pct(draft.start), width: `max(6px, ${pct(draft.end - draft.start)})` }}
          >
            {handles}
          </div>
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
