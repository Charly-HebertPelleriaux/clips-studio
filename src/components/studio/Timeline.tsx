"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { IconCheck, IconChevronDown } from "@/components/ui/icons";
import { clamp, type Clip, type CompositionMode } from "@/lib/edit-plan";
import { camOf } from "@/lib/montage/geometry";
import { MODE_LABELS, SCENE_LABELS } from "@/lib/montage/labels";
import { formatTime } from "@/lib/time";
import { activeCuts, outputDuration, outputToSource, sourceToOutput } from "@/lib/tighten";
import { t as ui } from "@/i18n";

interface Props {
  clip: Clip;
  /** Tête de lecture (secondes, dans la vidéo source). */
  time: number;
  onSeek: (time: number) => void;
  /** Changer en un clic le cadrage d'un plan (menu sur chaque plan de la timeline). */
  onModeChange?: (index: number, mode: CompositionMode) => void;
}

const MODE_ORDER: CompositionMode[] = ["split", "full", "square", "fit"];

/**
 * Timeline du clip ouvert, et seulement de lui (refonte du 12 novembre 2026 : le studio ne montre
 * plus le reste de la vidéo). Elle montre le clip tel qu'il sera exporté : les hésitations et
 * silences retirés n'y prennent pas de place, chaque coupe est marquée d'un trait.
 * Clic ou glisser pour se déplacer ; flèches du clavier (Maj : 5 s), Début / Fin.
 * Bandes : les plans du montage automatique, chacun avec son cadrage (cliquer sur son nom ouvre
 * un menu pour le changer en un clic) ; trait orange : changement de cadrage ; coupure nette
 * (espace) : changement de scène d'un live (webcam, écran seul, streamer en plein écran), chaque
 * scène étant un plan à part ; traits du bas : les sous-titres.
 * Clic (sans glisser) sur un plan : il est sélectionné (encadré) ; le panneau en dessous montre sa
 * période et sa scène, et permet de changer son cadrage, pour cette période seulement. Entrée :
 * sélectionne le plan sous la tête de lecture ; Échap : désélectionne.
 * Les temps affichés partent de 0 (début du clip).
 */
export default function Timeline({ clip, time, onSeek, onModeChange }: Props) {
  const [menu, setMenu] = useState<number | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const pressX = useRef<number | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  // Menu ouvert : un clic ailleurs ou Échap le ferme.
  useEffect(() => {
    if (menu === null) return;
    const close = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(null);
    };
    const esc = (e: globalThis.KeyboardEvent) => e.key === "Escape" && setMenu(null);
    document.addEventListener("pointerdown", close);
    window.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [menu]);
  // Autre clip, ou plans recalculés : la sélection n'a plus de sens.
  const segCount = clip.composition?.segments.length ?? 0;
  useEffect(() => setSelected(null), [clip.id, segCount]);
  useEffect(() => {
    if (selected === null || menu !== null) return;
    const esc = (e: globalThis.KeyboardEvent) => e.key === "Escape" && setSelected(null);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [selected, menu]);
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
    if (e.key === "Enter" && segments.length) {
      e.preventDefault();
      setSelected(segmentAt(time));
      return;
    }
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
  const segments = clip.composition?.segments ?? [];
  const segmentAt = (t: number) => {
    const k = segments.findIndex((s) => t >= s.start && t < s.end);
    return k >= 0 ? k : segments.length - 1;
  };
  const cues = clip.subtitles?.cues ?? [];
  // Coupes au milieu du clip (celles du début et de la fin raccourcissent simplement le clip).
  const cuts = activeCuts(clip).filter((c) => c.start > clip.start + 0.01 && c.end < clip.end - 0.01);
  const hasCam = Boolean(clip.composition && camOf(clip.composition));
  const changes = segments.filter((s, i) => i > 0 && s.mode !== segments[i - 1].mode).length;
  // Live : scènes repérées (chaque changement de scène coupe la timeline).
  const sceneCuts = segments.filter((s, i) => i > 0 && s.scene && s.scene !== segments[i - 1].scene).length;
  const showScenes = sceneCuts > 0;
  const chosen = selected !== null && selected < segments.length ? segments[selected] : null;
  const opened = menu !== null ? segments[menu] : null;
  const openedAt = opened ? clamp(out(opened.start) / length, 0, 1) : 0;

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
          e.currentTarget.setPointerCapture(e.pointerId);
          seeking.current = true;
          pressX.current = e.clientX;
          seekFromEvent(e.clientX);
        }}
        onPointerMove={(e) => seeking.current && seekFromEvent(e.clientX)}
        onPointerUp={(e) => {
          seeking.current = false;
          // Simple clic (sans glisser) : le plan cliqué est sélectionné.
          const rect = trackRef.current?.getBoundingClientRect();
          if (rect && segments.length && pressX.current !== null && Math.abs(e.clientX - pressX.current) < 4) {
            const o = clamp((e.clientX - rect.left) / rect.width, 0, 1) * length;
            setSelected(segmentAt(outputToSource(clip, o)));
          }
          pressX.current = null;
        }}
        onPointerCancel={() => {
          seeking.current = false;
          pressX.current = null;
        }}
        className="relative h-14 cursor-pointer touch-none select-none overflow-hidden rounded-xl bg-raised/60 outline-none ring-accent focus-visible:ring-2"
      >
        {/* Plans du montage automatique. */}
        {segments.map((s, i) => {
          const changed = i > 0 && s.mode !== segments[i - 1].mode;
          const newScene = i > 0 && Boolean(s.scene) && s.scene !== segments[i - 1].scene;
          const isSelected = selected === i;
          return (
            <span
              key={`${s.start}-${i}`}
              className={`absolute inset-y-0 flex flex-col items-start overflow-hidden px-1 pt-0.5 ${
                i === 0 ? "" : newScene ? "border-l-[3px] border-canvas" : changed ? "border-l border-accent" : "border-l border-canvas/60"
              } ${isSelected ? "bg-accent/[0.32] ring-2 ring-inset ring-accent" : i % 2 ? "bg-accent/[0.10]" : "bg-accent/[0.18]"}`}
              style={{ left: pct(s.start), width: `calc(${pct(s.end)} - ${pct(s.start)})` }}
              title={`${newScene ? `${ui.timeline.sceneChange(SCENE_LABELS[s.scene!].label)}\n` : ""}${changed ? `${ui.timeline.framingChange(MODE_LABELS[segments[i - 1].mode].label, MODE_LABELS[s.mode].label)}\n` : ""}${s.reason}`}
            >
              {onModeChange ? (
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={menu === i}
                  aria-label={ui.timeline.shotFraming(i + 1, MODE_LABELS[s.mode].label)}
                  // Ne déplace pas la tête de lecture.
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => {
                    setMenu(menu === i ? null : i);
                    setSelected(i);
                  }}
                  className={`flex min-w-0 max-w-full items-center gap-0.5 rounded-md px-1 py-0.5 text-[10px] font-semibold transition-colors hover:bg-canvas/50 hover:text-fg ${
                    menu === i ? "bg-canvas/60 text-fg" : changed ? "text-accent" : "text-muted"
                  }`}
                >
                  <span className="truncate">{MODE_LABELS[s.mode].label}</span>
                  <IconChevronDown className="h-3 w-3 shrink-0" />
                </button>
              ) : (
                <span className="truncate px-0.5 text-[10px] font-semibold text-muted">{MODE_LABELS[s.mode].label}</span>
              )}
              {showScenes && s.scene && (
                <span className="max-w-full truncate px-1 text-[9px] font-medium uppercase tracking-wide text-subtle">
                  {SCENE_LABELS[s.scene].short}
                </span>
              )}
            </span>
          );
        })}
        {/* Sous-titres. */}
        {cues.map((c, i) => (
          <span
            key={`${c.start}-${i}`}
            aria-hidden="true"
            className="absolute bottom-2 h-1.5 rounded-full bg-fg/35"
            style={{ left: pct(c.start), width: `max(2px, calc(${pct(c.end)} - ${pct(c.start)} - 2px))` }}
          />
        ))}
        {/* Coupes (hésitations, silences retirés). */}
        {cuts.map((c) => (
          <span
            key={c.start}
            aria-hidden="true"
            title={`${c.kind === "filler" ? ui.timeline.fillerRemoved : ui.timeline.silenceRemoved} (${(c.end - c.start).toFixed(1).replace(".", ui.units.decimal)} s)`}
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
      <div aria-hidden="true" className="relative mt-1.5 h-4 text-[11px] tabular-nums text-subtle">
        <span className="absolute left-0">0:00</span>
        {ticks.map((s) => (
          <span key={s} className="absolute -translate-x-1/2" style={{ left: `${(s / length) * 100}%` }}>
            {formatTime(s, false)}
          </span>
        ))}
        <span className="absolute right-0">{formatTime(length, false)}</span>
      </div>
      {segments.length > 0 && onModeChange && !chosen && (
        <p className="mt-1 text-[11px] text-subtle">
          {showScenes && ui.timeline.sceneCuts(sceneCuts)}
          {changes > 0 ? ui.timeline.framingChanges(changes) : ui.timeline.sameFraming} {ui.timeline.clickShot}
        </p>
      )}

      {/* Plan sélectionné : sa période, sa scène, et son cadrage modifiable pour cette période seulement. */}
      {chosen && selected !== null && onModeChange && (
        <div className="mt-2 rounded-xl border border-accent/40 bg-accent/[0.06] p-2.5" aria-live="polite">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-[12px] font-semibold text-fg">
                {ui.timeline.shotOf(selected + 1, segments.length)} ·{" "}
                <span className="tabular-nums">
                  {formatTime(out(chosen.start))} → {formatTime(out(chosen.end))}
                </span>{" "}
                <span className="font-normal text-subtle">({Math.max(0, out(chosen.end) - out(chosen.start)).toFixed(1).replace(".", ui.units.decimal)} s)</span>
              </p>
              {chosen.scene && (
                <p className="text-[11px] text-muted">
                  {ui.timeline.scene} <span className="font-medium text-fg">{SCENE_LABELS[chosen.scene].label}</span>
                </p>
              )}
              <p className="truncate text-[11px] text-subtle" title={chosen.reason}>
                {chosen.reason}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onSeek(chosen.start)}
              className="shrink-0 rounded-lg px-2 py-1 text-[11px] font-medium text-muted transition-colors hover:bg-raised hover:text-fg"
            >
              {ui.timeline.goToStart}
            </button>
            <button
              type="button"
              aria-label={ui.timeline.deselect}
              title={ui.timeline.deselectTitle}
              onClick={() => setSelected(null)}
              className="grid h-6 w-6 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-raised hover:text-fg"
            >
              ×
            </button>
          </div>
          <div role="radiogroup" aria-label={ui.timeline.framingOf(selected + 1)} className="mt-2 grid grid-cols-2 gap-1 sm:grid-cols-4">
            {MODE_ORDER.map((mode) => {
              const current = chosen.mode === mode;
              const unavailable = mode === "split" && !hasCam;
              return (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={current}
                  disabled={unavailable}
                  title={unavailable ? ui.timeline.noWebcamFound : MODE_LABELS[mode].hint}
                  onClick={() => !current && onModeChange(selected, mode)}
                  className={`rounded-lg border px-2 py-1.5 text-[12px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                    current ? "border-accent bg-accent text-on-accent" : "border-line bg-surface text-fg hover:bg-raised"
                  }`}
                >
                  {MODE_LABELS[mode].label}
                </button>
              );
            })}
          </div>
          <p className="mt-1.5 text-[11px] text-subtle">{ui.timeline.onlyThisPeriod}</p>
        </div>
      )}

      {/* Menu du cadrage d'un plan : sous la timeline, aligné sur le plan. */}
      {opened && onModeChange && menu !== null && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={ui.timeline.framingOf(menu + 1)}
          className="absolute top-[3.75rem] z-20 w-56 rounded-xl border border-line bg-surface p-1 shadow-[var(--shadow-pop)] animate-pop-in"
          style={openedAt > 0.6 ? { right: `${(1 - openedAt) * 100}%` } : { left: `${openedAt * 100}%` }}
        >
          {MODE_ORDER.map((mode) => {
            const current = opened.mode === mode;
            const unavailable = mode === "split" && !hasCam;
            return (
              <button
                key={mode}
                type="button"
                role="menuitemradio"
                aria-checked={current}
                disabled={unavailable}
                onClick={() => {
                  if (!current) onModeChange(menu, mode);
                  setMenu(null);
                }}
                className="flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-raised disabled:cursor-not-allowed disabled:opacity-40"
              >
                <span className="mt-0.5 grid h-3.5 w-3.5 shrink-0 place-items-center text-accent">
                  {current && <IconCheck className="h-3.5 w-3.5" />}
                </span>
                <span className="min-w-0">
                  <span className="block text-[13px] font-semibold text-fg">{MODE_LABELS[mode].label}</span>
                  <span className="block text-[11px] leading-snug text-subtle">
                    {unavailable ? ui.timeline.noWebcamFound : MODE_LABELS[mode].hint}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
