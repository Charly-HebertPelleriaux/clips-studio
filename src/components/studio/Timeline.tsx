"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { adjustBrollSlot } from "@/lib/broll/plan";
import { clamp, type Clip } from "@/lib/edit-plan";
import { modesIn } from "@/lib/montage/geometry";
import { MODE_LABELS } from "@/lib/montage/labels";
import { normalize, scenesOf, shotIndexAt, structureFromSegments } from "@/lib/montage/structure";
import { formatTime } from "@/lib/time";
import { activeCuts, outputDuration, outputToSource, sourceToOutput } from "@/lib/tighten";
import { loadThumbnails } from "@/lib/video/thumbnails";
import { useProject } from "@/state/project";
import { t as ui } from "@/i18n";
import { mid, unsure } from "./MontagePanel";

interface Props {
  clip: Clip;
  /** Tête de lecture (secondes, dans la vidéo source). */
  time: number;
  onSeek: (time: number) => void;
  /** B-Roll sélectionné (piste sous les plans) ; Suppr le retire (Studio). */
  selectedBroll?: string | null;
  onSelectBroll?: (id: string | null) => void;
}

/**
 * Timeline du clip ouvert, et seulement de lui (refonte du 12 novembre 2026 : le studio ne montre
 * plus le reste de la vidéo). Elle montre le clip tel qu'il sera exporté : les hésitations et
 * silences retirés n'y prennent pas de place, chaque coupe est marquée d'un trait.
 * Clic ou glisser pour se déplacer ; flèches du clavier (Maj : 5 s), Début / Fin.
 * Piste des plans (comme CapCut) : chaque plan est un bloc avec sa miniature et son cadrage ; un écart
 * large sépare les scènes. Cliquer un plan y place la tête de lecture : le panneau « Montage
 * intelligent » règle alors ce plan (plus de liste de scènes à côté, refonte du 25/11/2026).
 * Traits du bas : les sous-titres. Découpage et cadrage se corrigent dans ce panneau (pas ici :
 * un seul endroit pour le faire).
 * Les temps affichés partent de 0 (début du clip).
 */
export default function Timeline({ clip, time, onSeek, selectedBroll = null, onSelectBroll }: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const seeking = useRef(false);
  const length = Math.max(outputDuration(clip), 0.001);
  const out = (t: number) => sourceToOutput(clip, t);
  const pct = (t: number) => `${clamp(out(t) / length, 0, 1) * 100}%`;
  const at = out(time);
  const seekOut = (o: number) => onSeek(outputToSource(clip, clamp(o, 0, length)));

  const seekFromEvent = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect) return;
    seekOut(clamp((clientX - rect.left) / rect.width, 0, 1) * length);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 5 : 1;
    const next =
      e.key === "ArrowLeft" ? at - step : e.key === "ArrowRight" ? at + step : e.key === "Home" ? 0 : e.key === "End" ? length : null;
    if (next === null) return;
    e.preventDefault();
    // Les flèches de la page (raccourcis) ne doivent pas avancer une seconde fois.
    e.stopPropagation();
    seekOut(next);
  };

  // Repères de temps : 0, puis toutes les 5 s (10 s pour un long clip), et la fin.
  const every = length > 40 ? 10 : 5;
  const ticks = Array.from({ length: Math.floor(length / every) }, (_, i) => (i + 1) * every).filter((s) => length - s > every / 2);
  const composition = clip.composition ?? null;
  const structure = composition
    ? normalize(composition.structure ?? structureFromSegments(composition.segments), clip.start, clip.end)
    : null;
  const scenes = structure ? scenesOf(structure) : [];
  const shots = structure?.shots ?? [];
  const current = structure ? shotIndexAt(structure, time) : -1;
  const cues = clip.subtitles?.cues ?? [];
  const brolls = clip.broll?.status === "ready" ? clip.broll.slots.filter((s) => s.choice && s.end > clip.start && s.start < clip.end) : [];
  // Coupes au milieu du clip (celles du début et de la fin raccourcissent simplement le clip).
  const cuts = activeCuts(clip).filter((c) => c.start > clip.start + 0.01 && c.end < clip.end - 0.01);

  // Miniatures des plans (mêmes instants que le panneau : déjà en cache, lues une seule fois).
  const { state, updateActive } = useProject();
  const file = state.source?.file ?? null;

  // Glisser un B-Roll (comme CapCut) : le bloc le déplace, ses bords règlent début et fin.
  const drag = useRef<{ id: string; edge: string; x: number; width: number; start: number; end: number; moved: boolean } | null>(null);
  const dragBroll = (clientX: number) => {
    const d = drag.current;
    if (!d || !clip.broll) return;
    const dx = clientX - d.x;
    if (!d.moved && Math.abs(dx) < 3) return; // en deçà : un simple clic
    const shift = (t: number) => outputToSource(clip, clamp(out(t) + (dx / d.width) * length, 0, length));
    const change = d.edge === "head" ? { head: shift(d.start) } : d.edge === "end" ? { end: shift(d.end) } : { start: shift(d.start) };
    // Une seule étape à annuler par glisser : seule la première mise à jour entre dans l'historique.
    updateActive({ broll: adjustBrollSlot(clip.broll, clip, d.id, change) }, { history: !d.moved });
    d.moved = true;
  };
  const thumbKey = shots.map((s) => mid(s.start, s.end)).join();
  const [thumbs, setThumbs] = useState<Map<number, string>>(new Map());
  useEffect(() => {
    if (!file || !thumbKey) return;
    const ctrl = new AbortController();
    loadThumbnails(file, thumbKey.split(",").map(Number), ctrl.signal)
      .then((got) => !ctrl.signal.aborted && setThumbs(got))
      .catch(() => undefined);
    return () => ctrl.abort();
  }, [file, thumbKey]);

  return (
    <div className="relative">
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={ui.timeline.position}
        aria-valuemin={0}
        aria-valuemax={Math.round(length)}
        aria-valuenow={Math.round(at)}
        aria-valuetext={ui.timeline.valueText(formatTime(at), formatTime(length))}
        onKeyDown={onKeyDown}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          // Un clic sur la vidéo du clip quitte le B-Roll sélectionné (retour aux réglages du clip).
          onSelectBroll?.(null);
          e.currentTarget.setPointerCapture(e.pointerId);
          seeking.current = true;
          seekFromEvent(e.clientX);
        }}
        onPointerMove={(e) => seeking.current && seekFromEvent(e.clientX)}
        onPointerUp={() => {
          seeking.current = false;
        }}
        onPointerCancel={() => {
          seeking.current = false;
        }}
        className="relative h-16 cursor-pointer touch-none select-none overflow-hidden rounded-lg bg-raised/60 outline-none ring-accent focus-visible:ring-2"
      >
        {/* Plans (comme les clips d'une piste CapCut) : miniature, scène et cadrage. Un écart large
            sépare deux scènes, un fin deux plans. Le plan sous la tête de lecture est entouré : c'est
            celui que le panneau « Montage intelligent » règle. */}
        {shots.map((s, k) => {
          const scene = scenes.findIndex((sc) => k >= sc.first && k <= sc.last);
          const modes = composition ? modesIn(composition, s.start, s.end) : [];
          const name = modes.length === 1 ? MODE_LABELS[modes[0]].label : ui.splitter.mixedFraming;
          const thumb = thumbs.get(mid(s.start, s.end));
          const how = k === 0 ? "" : ` · ${ui.splitter.transitions[s.added ? "manual" : (s.transition ?? "cut")]}`;
          const next = shots[k + 1];
          return (
            <span
              key={`plan-${s.start}-${k}`}
              className="absolute inset-y-0"
              style={{
                left: pct(s.start),
                width: `calc(${pct(s.end)} - ${pct(s.start)})`,
                // Demi-écart de chaque côté : 2 px entre deux plans, 6 px entre deux scènes.
                paddingLeft: k === 0 ? 0 : s.scene ? 3 : 1,
                paddingRight: !next ? 0 : next.scene ? 3 : 1,
              }}
              title={`${ui.timeline.sceneShort(scene + 1)} · ${ui.timeline.shotTitle(k + 1, name)}${how}${unsure(s, k) ? ` · ${ui.splitter.unsureCut}` : ""}`}
            >
              <span
                className="relative block h-full overflow-hidden rounded-lg bg-accent/[0.14] bg-repeat-x"
                style={{
                  // shortcut: une seule miniature par plan, répétée ; lire plusieurs images si un plan long doit défiler.
                  backgroundImage: thumb ? `url(${thumb})` : undefined,
                  backgroundSize: "auto 100%",
                }}
              >
                <span className="absolute inset-0 flex flex-col items-start bg-gradient-to-b from-black/65 via-black/25 to-transparent px-1.5 pt-1 text-white">
                  {s.scene && scenes.length > 1 && (
                    <span className="max-w-full truncate text-[9px] font-medium uppercase tracking-wide opacity-80">{ui.timeline.sceneShort(scene + 1)}</span>
                  )}
                  <span className="max-w-full truncate text-[10px] font-semibold">{name}</span>
                </span>
                {unsure(s, k) && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-warning ring-1 ring-black/50" />}
                {/* Masqué quand un B-Roll est sélectionné : le panneau règle alors le B-Roll, pas ce plan. */}
                {k === current && !selectedBroll && <span className="pointer-events-none absolute inset-0 rounded-lg ring-2 ring-inset ring-accent" />}
              </span>
            </span>
          );
        })}
        {/* Sous-titres. */}
        {cues.map((c, i) => (
          <span
            key={`${c.start}-${i}`}
            aria-hidden="true"
            className="pointer-events-none absolute bottom-1.5 h-1 rounded-full bg-white/60"
            style={{ left: pct(c.start), width: `max(2px, calc(${pct(c.end)} - ${pct(c.start)} - 2px))` }}
          />
        ))}
        {/* Coupes (hésitations, silences, prises ratées retirés). */}
        {cuts.map((c) => (
          <span
            key={c.start}
            aria-hidden="true"
            title={`${c.kind === "retake" ? ui.timeline.retakeRemoved : c.kind === "filler" ? ui.timeline.fillerRemoved : ui.timeline.silenceRemoved} (${(c.end - c.start).toFixed(1).replace(".", ui.units.decimal)} s)`}
            className="absolute inset-y-1 w-px -translate-x-1/2 bg-fg/30"
            style={{ left: pct(c.start) }}
          />
        ))}
        {/* Tête de lecture. */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-fg"
          style={{ left: `${clamp(at / length, 0, 1) * 100}%` }}
        >
          <span className="absolute -top-0.5 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-fg" />
        </span>
      </div>
      {/* Piste des B-Roll, alignée sur celle des plans : un clic sélectionne (réglages à droite), Suppr retire,
          glisser le bloc le déplace, glisser un bord change sa durée. */}
      {brolls.length > 0 && (
        <div className="relative mt-1 h-9 rounded-lg bg-raised/40" onPointerDown={(e) => e.target === e.currentTarget && onSelectBroll?.(null)}>
          {brolls.map((s) => {
            const sel = s.id === selectedBroll;
            return (
              <button
                key={s.id}
                type="button"
                aria-pressed={sel}
                aria-label={ui.broll.select(s.query)}
                title={ui.broll.select(s.query)}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  const rect = e.currentTarget.parentElement!.getBoundingClientRect();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  const edge = (e.target as HTMLElement).dataset.edge ?? "move";
                  drag.current = { id: s.id, edge, x: e.clientX, width: rect.width, start: s.start, end: s.end, moved: false };
                  onSelectBroll?.(s.id);
                }}
                onPointerMove={(e) => dragBroll(e.clientX)}
                onPointerUp={() => {
                  if (drag.current && !drag.current.moved) onSeek(Math.max(s.start, clip.start));
                  drag.current = null;
                }}
                onPointerCancel={() => {
                  drag.current = null;
                }}
                onClick={(e) => {
                  // Clavier (Entrée / Espace) : la souris passe par onPointerDown / onPointerUp.
                  if (e.detail !== 0) return;
                  onSelectBroll?.(s.id);
                  onSeek(Math.max(s.start, clip.start));
                }}
                className={`absolute inset-y-0 cursor-grab touch-none overflow-hidden rounded-lg bg-warning/25 bg-repeat-x text-left outline-none transition-shadow active:cursor-grabbing focus-visible:ring-2 focus-visible:ring-accent ${
                  sel ? "ring-2 ring-inset ring-accent" : "ring-1 ring-inset ring-warning/50 hover:ring-warning"
                }`}
                style={{
                  left: pct(s.start),
                  width: `max(6px, calc(${pct(s.end)} - ${pct(s.start)}))`,
                  backgroundImage: `url(${s.choice!.thumb})`,
                  backgroundSize: "auto 100%",
                }}
              >
                <span className="absolute inset-0 bg-gradient-to-b from-black/60 to-transparent px-1.5 pt-0.5">
                  <span className="block truncate text-[10px] font-semibold text-white">{s.query}</span>
                </span>
                {/* Poignées de durée (bords gauche et droit). */}
                {(["head", "end"] as const).map((edge) => (
                  <span
                    key={edge}
                    data-edge={edge}
                    aria-hidden="true"
                    className={`absolute inset-y-0 w-2 cursor-ew-resize ${edge === "head" ? "left-0 rounded-l-lg" : "right-0 rounded-r-lg"} ${
                      sel ? "bg-accent" : "hover:bg-warning/70"
                    }`}
                  />
                ))}
              </button>
            );
          })}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-fg"
            style={{ left: `${clamp(at / length, 0, 1) * 100}%` }}
          />
        </div>
      )}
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
