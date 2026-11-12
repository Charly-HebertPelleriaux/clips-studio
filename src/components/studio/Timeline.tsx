"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { IconCheck, IconChevronDown } from "@/components/ui/icons";
import { clamp, type Clip, type CompositionMode } from "@/lib/edit-plan";
import { camOf } from "@/lib/montage/geometry";
import { MODE_LABELS } from "@/lib/montage/labels";
import { formatTime } from "@/lib/time";
import { activeCuts, outputDuration, outputToSource, sourceToOutput } from "@/lib/tighten";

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
 * un menu pour le changer en un clic) ; trait orange : changement de cadrage (changement de
 * scène) ; traits du bas : les sous-titres.
 * Les temps affichés partent de 0 (début du clip).
 */
export default function Timeline({ clip, time, onSeek, onModeChange }: Props) {
  const [menu, setMenu] = useState<number | null>(null);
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
  const segments = clip.composition?.segments ?? [];
  const cues = clip.subtitles?.cues ?? [];
  // Coupes au milieu du clip (celles du début et de la fin raccourcissent simplement le clip).
  const cuts = activeCuts(clip).filter((c) => c.start > clip.start + 0.01 && c.end < clip.end - 0.01);
  const hasCam = Boolean(clip.composition && camOf(clip.composition));
  const changes = segments.filter((s, i) => i > 0 && s.mode !== segments[i - 1].mode).length;
  const opened = menu !== null ? segments[menu] : null;
  const openedAt = opened ? clamp(out(opened.start) / length, 0, 1) : 0;

  return (
    <div className="relative">
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label="Position dans le clip"
        aria-valuemin={0}
        aria-valuemax={Math.round(length)}
        aria-valuenow={Math.round(at)}
        aria-valuetext={`${formatTime(at)} sur ${formatTime(length)}`}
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
        {segments.map((s, i) => {
          const changed = i > 0 && s.mode !== segments[i - 1].mode;
          return (
            <span
              key={`${s.start}-${i}`}
              className={`absolute inset-y-0 flex items-start overflow-hidden border-l px-1 pt-0.5 first:border-l-0 ${
                changed ? "border-accent" : "border-canvas/60"
              } ${i % 2 ? "bg-accent/[0.10]" : "bg-accent/[0.18]"}`}
              style={{ left: pct(s.start), width: `calc(${pct(s.end)} - ${pct(s.start)})` }}
              title={`${changed ? `Changement de cadrage : ${MODE_LABELS[segments[i - 1].mode].label} → ${MODE_LABELS[s.mode].label}\n` : ""}${s.reason}`}
            >
              {onModeChange ? (
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={menu === i}
                  aria-label={`Cadrage du plan ${i + 1} : ${MODE_LABELS[s.mode].label}. Changer`}
                  // Ne déplace pas la tête de lecture.
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => setMenu(menu === i ? null : i)}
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
            title={`${c.kind === "filler" ? "Hésitation retirée" : "Silence retiré"} (${(c.end - c.start).toFixed(1).replace(".", ",")} s)`}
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
      {segments.length > 0 && onModeChange && (
        <p className="mt-1 text-[11px] text-subtle">
          {changes > 0
            ? `${changes} changement${changes > 1 ? "s" : ""} de cadrage (trait orange)`
            : "Cadrage identique sur tout le clip"}{" "}
          · cliquez sur le nom d&apos;un plan pour changer son cadrage
        </p>
      )}

      {/* Menu du cadrage d'un plan : sous la timeline, aligné sur le plan. */}
      {opened && onModeChange && menu !== null && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={`Cadrage du plan ${menu + 1}`}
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
                    {unavailable ? "Pas de webcam repérée" : MODE_LABELS[mode].hint}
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
