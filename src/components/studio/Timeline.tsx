"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { iconButton } from "@/components/ui/button";
import { IconCamera, IconClose, IconFilm, IconKeyboard, IconMic } from "@/components/ui/icons";
import { adjustBrollSlot } from "@/lib/broll/plan";
import { clamp, type Clip } from "@/lib/edit-plan";
import { modesIn } from "@/lib/montage/geometry";
import { MODE_LABELS } from "@/lib/montage/labels";
import { normalize, scenesOf, shotIndexAt, structureFromSegments } from "@/lib/montage/structure";
import { formatShortcut, withShortcut } from "@/lib/shortcuts";
import { formatTime } from "@/lib/time";
import { activeCuts, outputDuration, outputToSource, sourceToOutput } from "@/lib/tighten";
import { loadThumbnails } from "@/lib/video/thumbnails";
import { useProject } from "@/state/project";
import { useTranscript } from "@/state/transcript";
import { usePreferences } from "@/state/preferences";
import { usePresence } from "@/state/usePresence";
import { useDismiss, useIsMac, useShortcuts } from "@/state/useShortcuts";
import { t as ui } from "@/i18n";
import type { ClipTab } from "./ClipEditor";
import { mid, unsure } from "./MontagePanel";

interface Props {
  clip: Clip;
  /** Tête de lecture (secondes, dans la vidéo source). */
  time: number;
  onSeek: (time: number) => void;
  /** Onglet ouvert à droite : la piste correspondante est éclairée. */
  tab: ClipTab;
  onTab: (tab: ClipTab) => void;
  /** B-Roll sélectionné ; Suppr le retire (Studio). */
  selectedBroll?: string | null;
  onSelectBroll?: (id: string | null) => void;
  /** Lecture / pause et temps, à gauche de la barre d'outils. */
  controls?: ReactNode;
}

const ZOOM_MAX = 8;
const ZOOM_STEP = 1.5;
/** Écart minimal entre deux temps de la règle (px). */
const LABEL_GAP = 64;
const STEPS = [1, 2, 5, 10, 15, 30, 60];
const stamp = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/**
 * Timeline du clip ouvert : règle, tête de lecture, une piste par élément (accroche, sous-titres,
 * B-Roll, plans, son), zoom. Le clip y est tel qu'exporté : les passages retirés n'y prennent pas
 * de place. Cliquer une piste y place la lecture et ouvre son onglet à droite.
 *
 * « Banc de montage » (refonte du 26 novembre 2026) : les pistes restent neutres, la couleur est
 * réservée au sens — la tête de lecture et le son déjà lu en orange, la piste ouverte éclairée.
 * Les libellés ne s'affichent que s'ils tiennent (plus de « J 0:0 » tronqué).
 * Suit le thème choisi (clair ou sombre), comme les autres panneaux du studio.
 */
export default function Timeline({ clip, time, onSeek, tab, onTab, selectedBroll = null, onSelectBroll, controls }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const seeking = useRef(false);
  const mac = useIsMac();
  const [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(600);
  const [keysOpen, setKeysOpen] = useState(false);
  const length = Math.max(outputDuration(clip), 0.001);
  const out = (t: number) => sourceToOutput(clip, t);
  const pct = (t: number) => `${clamp(out(t) / length, 0, 1) * 100}%`;
  const at = out(time);
  const seekOut = (o: number) => onSeek(outputToSource(clip, clamp(o, 0, length)));

  const zoomIn = () => setZoom((z) => Math.min(ZOOM_MAX, +(z * ZOOM_STEP).toFixed(2)));
  const zoomOut = () => setZoom((z) => Math.max(1, +(z / ZOOM_STEP).toFixed(2)));
  useShortcuts({
    zoomIn: () => (zoom < ZOOM_MAX ? zoomIn() : false),
    zoomOut: () => (zoom > 1 ? zoomOut() : false),
    showShortcuts: () => setKeysOpen((o) => !o),
  });
  const keysPresence = usePresence(keysOpen);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    // Ctrl/⌘ + molette (et pincement du pavé tactile) zoome la timeline plutôt que la page.
    // Écouteur natif : celui de React est passif, il ne peut pas bloquer le zoom du navigateur.
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      // Un cran de molette ≈ un pas de zoom ; le pincement, aux petits deltas, zoome en continu.
      const factor = ZOOM_STEP ** clamp(-e.deltaY / 100, -1, 1);
      setZoom((z) => clamp(+(z * factor).toFixed(2), 1, ZOOM_MAX));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      ro.disconnect();
      el.removeEventListener("wheel", onWheel);
    };
  }, []);

  // Zoomé : la tête de lecture reste visible (lecture, déplacement, changement de zoom).
  useEffect(() => {
    const sc = scrollRef.current;
    if (!sc || zoom === 1) return;
    const x = (at / length) * sc.scrollWidth;
    if (x < sc.scrollLeft + 16 || x > sc.scrollLeft + sc.clientWidth - 16) sc.scrollLeft = x - sc.clientWidth * 0.3;
  }, [at, length, zoom]);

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

  // Règle : un temps tous les `step` secondes, assez espacés pour rester lisibles.
  const perSecond = (width * zoom) / length;
  /** Largeur à l'écran (px) d'un passage du clip : décide si son libellé tient. */
  const px = (a: number, b: number) => (out(b) - out(a)) * perSecond;
  const step = STEPS.find((s) => s * perSecond >= LABEL_GAP) ?? 60;
  const minor = step / (step === 2 ? 4 : 5);
  const marks = Array.from({ length: Math.floor(length / minor) + 1 }, (_, i) => +(i * minor).toFixed(3));

  const composition = clip.composition ?? null;
  const structure = composition
    ? normalize(composition.structure ?? structureFromSegments(composition.segments), clip.start, clip.end)
    : null;
  const scenes = structure ? scenesOf(structure) : [];
  const shots = structure?.shots ?? [];
  const current = structure ? shotIndexAt(structure, time) : -1;
  const cues = clip.subtitles?.cues ?? [];
  const hookText = clip.hook?.text.trim() ?? "";
  const hookEnd = clamp(clip.hook?.duration ?? length, 0, length);
  const brolls = clip.broll?.status === "ready" ? clip.broll.slots.filter((s) => s.choice && s.end > clip.start && s.start < clip.end) : [];
  const allCuts = activeCuts(clip);
  // Coupes au milieu du clip (celles du début et de la fin raccourcissent simplement le clip).
  const cuts = allCuts.filter((c) => c.start > clip.start + 0.01 && c.end < clip.end - 0.01);

  // Son : volume mesuré pendant la transcription (tranches de 0,5 s), sans les passages retirés.
  const { state: transcript } = useTranscript();
  const loudness = transcript.status === "done" ? transcript.transcript.loudness : undefined;
  const bars = loudness
    ? loudness.db.flatMap((db, i) => {
        const s = i * loudness.step;
        if (s < clip.start || s >= clip.end || allCuts.some((c) => s >= c.start && s < c.end)) return [];
        return [{ s, h: clamp((db + 60) / 55, 0.08, 1) }];
      })
    : [];

  // Miniatures des plans (mêmes instants que le panneau : déjà en cache, lues une seule fois).
  const { state, updateActive } = useProject();
  const file = state.source?.file ?? null;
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

  // Glisser un B-Roll : le bloc le déplace, ses bords règlent début et fin.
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

  const on = (id: ClipTab) => tab === id && !selectedBroll;
  const rows: { id: ClipTab; h: string; icon: ReactNode; label: string; body: ReactNode }[] = [];

  if (hookText) {
    rows.push({
      id: "text",
      h: "h-6",
      icon: <span className="font-display text-[13px] font-bold">T</span>,
      label: ui.studio.textTab,
      body: (
        <span
          className={`absolute inset-y-0 left-0 flex items-center overflow-hidden rounded-[4px] border-l-2 border-accent px-2 text-[11px] font-semibold text-fg transition-colors ${
            on("text") ? "bg-accent/30" : "bg-accent/15"
          }`}
          style={{ width: `${(hookEnd / length) * 100}%` }}
        >
          <span className="truncate">{hookText}</span>
        </span>
      ),
    });
  }

  if (cues.length) {
    rows.push({
      id: "captions",
      h: "h-6",
      icon: <span className="text-[10px] font-bold tracking-tight">CC</span>,
      label: ui.studio.captionsTab,
      body: cues.map((c, i) => {
        const live = time >= c.start && time < c.end;
        return (
          <span
            key={`${c.start}-${i}`}
            title={c.text}
            className={`absolute inset-y-0 flex items-center overflow-hidden rounded-[3px] px-1.5 text-[10px] ${
              live ? "bg-fg/25 font-semibold text-fg" : "bg-fg/[0.07] text-muted"
            } ${live && on("captions") ? "ring-1 ring-inset ring-accent" : ""}`}
            style={{ left: pct(c.start), width: `max(2px, calc(${pct(c.end)} - ${pct(c.start)} - 2px))` }}
          >
            {px(c.start, c.end) >= 36 && <span className="overflow-hidden whitespace-nowrap">{c.text}</span>}
          </span>
        );
      }),
    });
  }

  if (brolls.length) {
    rows.push({
      id: "broll",
      h: "h-9",
      icon: <IconCamera className="h-3.5 w-3.5" />,
      label: ui.broll.title,
      body: brolls.map((s) => {
        const sel = s.id === selectedBroll;
        return (
          <button
            key={s.id}
            type="button"
            data-broll
            aria-pressed={sel}
            aria-label={ui.broll.select(s.query)}
            title={s.query}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.stopPropagation();
              const rect = trackRef.current!.getBoundingClientRect();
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
            className={`absolute inset-y-0 cursor-grab touch-none overflow-hidden rounded-[4px] bg-track-broll bg-repeat-x text-left outline-none active:cursor-grabbing focus-visible:ring-2 focus-visible:ring-accent ${
              sel ? "ring-2 ring-inset ring-accent" : ""
            }`}
            style={{
              left: pct(s.start),
              width: `max(6px, calc(${pct(s.end)} - ${pct(s.start)}))`,
              backgroundImage: `url(${s.choice!.thumb})`,
              backgroundSize: "auto 100%",
            }}
          >
            {px(s.start, s.end) >= 56 && (
              <span className="absolute bottom-0.5 left-1 max-w-[calc(100%-0.5rem)] truncate rounded-[3px] bg-black/65 px-1 text-[10px] font-medium leading-4 text-white">
                {s.query}
              </span>
            )}
            {(["head", "end"] as const).map((edge) => (
              <span
                key={edge}
                data-edge={edge}
                aria-hidden="true"
                className={`absolute inset-y-0 w-1.5 cursor-ew-resize ${edge === "head" ? "left-0" : "right-0"} ${sel ? "bg-accent" : "hover:bg-fg/60"}`}
              />
            ))}
          </button>
        );
      }),
    });
  }

  rows.push({
    id: "settings",
    h: "h-14",
    icon: <IconFilm className="h-3.5 w-3.5" />,
    label: ui.studio.settingsTab,
    body: (
      <>
        {/* Plans, comme une pellicule : un écart large sépare deux scènes, un fin deux plans. */}
        {shots.map((s, k) => {
          const scene = scenes.findIndex((sc) => k >= sc.first && k <= sc.last);
          const modes = composition ? modesIn(composition, s.start, s.end) : [];
          const name = modes.length === 1 ? MODE_LABELS[modes[0]].label : ui.splitter.mixedFraming;
          const thumb = thumbs.get(mid(s.start, s.end));
          const next = shots[k + 1];
          const w = px(s.start, s.end);
          const duration = formatTime(out(s.end) - out(s.start));
          return (
            <span
              key={`plan-${s.start}-${k}`}
              className="absolute inset-y-0"
              style={{
                left: pct(s.start),
                width: `calc(${pct(s.end)} - ${pct(s.start)})`,
                paddingLeft: k === 0 ? 0 : s.scene ? 3 : 1,
                paddingRight: !next ? 0 : next.scene ? 3 : 1,
              }}
              title={`${ui.timeline.sceneShort(scene + 1)} · ${ui.timeline.shotTitle(k + 1, name)} · ${duration}${unsure(s, k) ? ` · ${ui.splitter.unsureCut}` : ""}`}
            >
              <span
                className={`relative block h-full overflow-hidden rounded-[4px] bg-raised bg-repeat-x ${
                  k === current && on("settings") ? "ring-2 ring-inset ring-accent" : ""
                }`}
                style={{
                  // shortcut: une seule miniature par plan, répétée ; lire plusieurs images si un plan long doit défiler.
                  backgroundImage: thumb ? `url(${thumb})` : undefined,
                  backgroundSize: "auto 100%",
                }}
              >
                {w >= 64 && (
                  <span className="absolute bottom-1 left-1 flex max-w-[calc(100%-0.5rem)] items-center gap-1 rounded-[3px] bg-black/65 px-1 text-[10px] font-medium leading-4 text-white">
                    <span className="truncate">{name}</span>
                    {w >= 120 && <span className="shrink-0 tabular-nums text-white/70">{duration}</span>}
                  </span>
                )}
                {unsure(s, k) && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-warning ring-1 ring-black/50" />}
              </span>
            </span>
          );
        })}
        {!shots.length && <span className={`absolute inset-0 rounded-[4px] bg-raised ${on("settings") ? "ring-2 ring-inset ring-accent" : ""}`} />}
      </>
    ),
  });

  const slot = loudness ? (loudness.step / length) * 100 : 0;
  rows.push({
    id: "sound",
    h: "h-8",
    icon: <IconMic className="h-3.5 w-3.5" />,
    label: ui.studio.soundTab,
    body: (
      <span className="absolute inset-0 overflow-hidden rounded-[4px] bg-fg/[0.03]">
        {/* Onde : traits fins, déjà lu en orange (on voit où l'on en est sans chercher la tête de lecture). */}
        {bars.map((b) => (
          <span
            key={b.s}
            className={`absolute top-1/2 -translate-y-1/2 rounded-full ${b.s < time ? "bg-accent" : "bg-fg/30"}`}
            style={{ left: pct(b.s), width: `max(1px, min(3px, calc(${slot}% - 2px)))`, height: `${b.h * 84}%` }}
          />
        ))}
        {/* Passages retirés (silences, hésitations, prises ratées). */}
        {cuts.map((c) => (
          <span
            key={c.start}
            title={`${c.kind === "retake" ? ui.timeline.retakeRemoved : c.kind === "filler" ? ui.timeline.fillerRemoved : ui.timeline.silenceRemoved} (${(c.end - c.start).toFixed(1).replace(".", ui.units.decimal)} s)`}
            className="absolute inset-y-0 w-px -translate-x-1/2 bg-fg/40"
            style={{ left: pct(c.start) }}
          />
        ))}
      </span>
    ),
  });

  const playhead = `${clamp(at / length, 0, 1) * 100}%`;
  const toolButton =
    "grid h-7 min-w-7 place-items-center rounded-md px-1.5 text-muted transition-colors hover:bg-raised hover:text-fg disabled:pointer-events-none disabled:opacity-35";
  const kbd = "rounded border border-line-strong bg-raised px-1.5 py-px font-sans text-[11px] font-semibold text-fg";
  const keyRows: [string[], string][] = [
    [[formatShortcut("playPause", mac)], ui.timeline.keyRows.play],
    [["←", "→"], ui.timeline.keyRows.seek],
    [[formatShortcut("seekStart", mac), formatShortcut("seekEnd", mac)], ui.timeline.keyRows.edges],
    [["+", "−"], ui.timeline.keyRows.zoom],
    [["1–5"], ui.timeline.keyRows.tabs],
    [[formatShortcut("deleteSelection", mac)], ui.timeline.keyRows.remove],
    [[formatShortcut("undo", mac), formatShortcut("redo", mac)], ui.timeline.keyRows.undo],
    [[formatShortcut("exportClip", mac)], ui.timeline.keyRows.export],
  ];

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface text-fg">
      <div className="flex items-center gap-3 border-b border-line px-3 py-2">
        <div className="flex min-w-0 items-center gap-3">{controls}</div>
        <div className="ml-auto flex items-center gap-0.5">
          <button
            type="button"
            onClick={zoomOut}
            disabled={zoom <= 1}
            aria-label={ui.timeline.zoomOut}
            title={withShortcut(ui.timeline.zoomOut, "zoomOut", mac)}
            aria-keyshortcuts="-"
            className={`${toolButton} text-base`}
          >
            −
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            disabled={zoom <= 1}
            title={ui.timeline.fit}
            aria-label={`${ui.timeline.zoom} ${Math.round(zoom * 100)} %, ${ui.timeline.fit}`}
            className={`${toolButton} w-12 text-[12px] font-semibold tabular-nums disabled:opacity-60`}
          >
            {Math.round(zoom * 100)} %
          </button>
          <button
            type="button"
            onClick={zoomIn}
            disabled={zoom >= ZOOM_MAX}
            aria-label={ui.timeline.zoomIn}
            title={withShortcut(ui.timeline.zoomIn, "zoomIn", mac)}
            aria-keyshortcuts="+"
            className={`${toolButton} text-base`}
          >
            +
          </button>
          <span aria-hidden="true" className="mx-1.5 h-4 w-px bg-line-strong" />
          <button
            type="button"
            onClick={() => setKeysOpen((o) => !o)}
            aria-haspopup="dialog"
            aria-label={ui.timeline.shortcuts}
            title={withShortcut(ui.timeline.shortcuts, "showShortcuts", mac)}
            aria-keyshortcuts="?"
            className={`${toolButton} ${keysOpen ? "bg-raised text-fg" : ""}`}
          >
            <IconKeyboard className="h-4 w-4" />
          </button>
        </div>
      </div>

      {keysPresence.mounted && (
        <KeysDialog leaving={keysPresence.leaving} onClose={() => setKeysOpen(false)}>
          <dl className="grid gap-x-6 gap-y-2 text-[12px] sm:grid-cols-2">
            {keyRows.map(([keys, label]) => (
              <div key={label} className="flex items-center gap-3">
                <dt className="flex w-28 shrink-0 flex-wrap gap-1">
                  {keys.map((k) => (
                    <kbd key={k} className={kbd}>
                      {k}
                    </kbd>
                  ))}
                </dt>
                <dd className="text-muted">{label}</dd>
              </div>
            ))}
          </dl>
        </KeysDialog>
      )}

      <div className="flex">
        {/* Têtes de pistes : ouvrent l'onglet de la piste ; celle ouverte porte un trait orange. */}
        <div className="w-10 shrink-0 border-r border-line">
          <div className="h-6 border-b border-line" />
          <div className="space-y-1 py-2">
            {rows.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => onTab(r.id)}
                aria-label={r.label}
                aria-pressed={tab === r.id}
                title={r.label}
                className={`relative grid w-full place-items-center transition-colors ${r.h} ${
                  tab === r.id ? "text-accent" : "text-subtle hover:text-fg"
                }`}
              >
                {tab === r.id && <span aria-hidden="true" className="absolute inset-y-1 left-0 w-0.5 rounded-r bg-accent" />}
                {r.icon}
              </button>
            ))}
          </div>
        </div>

        <div ref={scrollRef} className="min-w-0 flex-1 overflow-x-auto overscroll-x-contain">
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
              if (e.button !== 0 || (e.target as HTMLElement).closest("[data-broll]")) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              seeking.current = true;
              seekFromEvent(e.clientX);
              const row = (e.target as HTMLElement).closest<HTMLElement>("[data-row]")?.dataset.row as ClipTab | undefined;
              if (row && row !== "broll") onTab(row);
            }}
            onPointerMove={(e) => seeking.current && seekFromEvent(e.clientX)}
            onPointerUp={() => {
              seeking.current = false;
            }}
            onPointerCancel={() => {
              seeking.current = false;
            }}
            style={{ width: `${zoom * 100}%` }}
            className="relative cursor-pointer touch-pan-x select-none overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
          >
            {/* Règle. */}
            <div aria-hidden="true" className="relative h-6 touch-none border-b border-line">
              {marks.map((m) => {
                const major = Math.abs(m / step - Math.round(m / step)) < 1e-6;
                return (
                  <span key={m} className="absolute bottom-0" style={{ left: `${(m / length) * 100}%` }}>
                    <span className={`absolute bottom-0 w-px ${major ? "h-2 bg-fg/35" : "h-1 bg-fg/15"}`} />
                    {major && <span className="absolute bottom-2.5 left-1 text-[10px] tabular-nums leading-none text-subtle">{stamp(m)}</span>}
                  </span>
                );
              })}
            </div>

            <div className="space-y-1 px-1 py-2">
              {rows.map((r) => (
                // La piste ouverte est éclairée sur toute sa longueur.
                <div key={r.id} data-row={r.id} className={`relative rounded-[5px] ${r.h} ${tab === r.id ? "bg-fg/[0.04]" : ""}`}>
                  {r.body}
                </div>
              ))}
            </div>

            {/* Tête de lecture : le seul trait vif de la timeline. */}
            <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 z-10 w-0.5 -translate-x-1/2 bg-accent" style={{ left: playhead }}>
              <span className="absolute left-1/2 top-0 h-3 w-2.5 -translate-x-1/2 rounded-b-[3px] bg-accent" />
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Raccourcis dans une fenêtre, comme « Pourquoi cette note ? » : la page ne bouge pas. Échap, un clic à côté ou ✕ la ferment. */
function KeysDialog({ leaving, onClose, children }: { leaving: boolean; onClose: () => void; children: ReactNode }) {
  const { theme } = usePreferences();
  const close = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  useDismiss(!leaving, onClose, { modal: true });

  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    close.current?.focus({ preventScroll: true });
    // Seul élément focalisable de la fenêtre : Tab y reste.
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Tab") {
        e.preventDefault();
        close.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <div data-theme={theme} className={`fixed inset-0 z-50 grid place-items-center p-3 sm:p-4 ${leaving ? "pointer-events-none" : ""}`}>
      <button
        type="button"
        aria-label={ui.common.close}
        tabIndex={-1}
        onClick={onClose}
        className={`absolute inset-0 bg-black/60 backdrop-blur-[2px] ${leaving ? "animate-fade-out" : "animate-fade-in"}`}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`relative flex max-h-[min(85dvh,680px)] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-line bg-surface text-left text-fg shadow-[var(--shadow-pop)] ${
          leaving ? "animate-pop-out" : "animate-pop-in"
        }`}
      >
        <div className="flex items-center gap-3 border-b border-line px-5 py-4 pr-12">
          <IconKeyboard className="h-4 w-4 text-muted" />
          <h2 id={titleId} className="font-display text-base font-bold leading-snug tracking-tight">
            {ui.timeline.shortcuts}
          </h2>
          <button ref={close} type="button" aria-label={ui.common.close} onClick={onClose} className={iconButton("sm", "absolute right-3 top-3")}>
            <IconClose className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
