"use client";

/**
 * Préférences › Cadrage : les styles de cadrage du montage intelligent, avec un aperçu de chacun.
 * - Un clic sur une carte : style PRÉFÉRÉ (ou « Automatique » : l'IA choisit seule). Indication :
 *   favorisé quand il convient au plan, jamais imposé.
 * - Le petit bouton de la carte : EXCLURE le style (jamais utilisé) ou l'autoriser de nouveau.
 *   Fill et Fit ne peuvent pas être exclus tous les deux (il faut toujours un cadrage possible).
 * Trois états bien distincts : préféré (anneau orange, « Préféré »), autorisé, exclu (pâle, barré,
 * « Exclu »). Règles et lien avec le moteur : lib/montage/framing.ts, lib/montage/decide.ts.
 */
import { useState } from "react";
import { IconCheck, IconClose } from "@/components/ui/icons";
import { Group, Note } from "@/components/ui/SettingRow";
import { onRadioGroupKeyDown, radioTabIndex } from "@/components/ui/radio-group";
import { t } from "@/i18n";
import { canExclude, FRAMING_STYLES, type FramingDefault, type FramingStyle } from "@/lib/montage/framing";
import { useEditingScope } from "./scope";

export default function FramingSettings() {
  const s = useEditingScope();
  const f = t.prefs.framing;
  const excluded = s.get("framingExcluded");
  const preferred = s.get("framingPreferred");
  const changed = s.video && (s.changed("framingExcluded") || s.changed("framingPreferred"));

  const toggleExcluded = (style: FramingStyle) => {
    const on = excluded.includes(style);
    if (!on && !canExclude(style, excluded)) return;
    const next = on ? excluded.filter((x) => x !== style) : [...excluded, style];
    s.set("framingExcluded", next);
    // Un style exclu ne peut pas rester préféré.
    if (!on && preferred === style) s.set("framingPreferred", "auto");
  };

  const options: FramingDefault[] = ["auto", ...FRAMING_STYLES];
  /** Carte survolée ou au focus : sa description s'affiche sous la rangée (sinon celle du style préféré). */
  const [shown, setShown] = useState<FramingDefault | null>(null);
  const described = shown ?? preferred;
  const describedStyle = described === "auto" ? null : described;

  return (
    <Group id="prefs-framing" title={f.title}>
      <div className="py-4">
        <p className="max-w-xl text-[13px] leading-relaxed text-muted">{f.intro}</p>
        <div
          role="radiogroup"
          aria-label={f.title}
          onKeyDown={onRadioGroupKeyDown}
          onMouseLeave={() => setShown(null)}
          className="mt-4 grid grid-cols-5 gap-2 @2xl:grid-cols-9"
        >
          {options.map((option, i) => {
            const style = option === "auto" ? null : option;
            const isExcluded = style !== null && excluded.includes(style);
            const isPreferred = preferred === option;
            const name = style ? f.styles[style].name : f.auto;
            const hint = style ? f.styles[style].hint : f.autoHint;
            const lockedLast = style !== null && !isExcluded && !canExclude(style, excluded);
            return (
              <div key={option} className="relative" onMouseEnter={() => setShown(option)} onFocus={() => setShown(option)} onBlur={() => setShown(null)}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={isPreferred}
                  tabIndex={radioTabIndex(isPreferred, i, true)}
                  disabled={isExcluded}
                  onClick={() => s.set("framingPreferred", option)}
                  title={style ? f.choose(name) : hint}
                  className={`group flex w-full flex-col rounded-xl border p-1 text-left transition-[border-color,background-color,opacity] ${
                    isPreferred
                      ? "border-accent bg-accent/[0.07]"
                      : isExcluded
                        ? "cursor-not-allowed border-dashed border-line-strong opacity-45"
                        : "border-line hover:border-line-strong"
                  }`}
                >
                  <span className="relative block overflow-hidden rounded-lg">
                    <StyleThumb style={style} />
                    {isExcluded && (
                      <span aria-hidden="true" className="absolute inset-0 grid place-items-center bg-canvas/40">
                        <span className="h-[2px] w-[140%] -rotate-[58deg] bg-fg/70" />
                      </span>
                    )}
                  </span>
                  <span className={`mt-1 line-clamp-2 block min-h-[2.4em] px-0.5 text-center text-[11px] font-semibold leading-tight ${isPreferred ? "text-accent" : isExcluded ? "text-muted line-through" : "text-fg"}`}>
                    {name}
                  </span>
                  <span className="sr-only">{isPreferred ? f.preferred : isExcluded ? f.excluded : ""} {hint}</span>
                </button>
                {style && (
                  <button
                    type="button"
                    aria-pressed={isExcluded}
                    disabled={lockedLast}
                    onClick={() => toggleExcluded(style)}
                    aria-label={isExcluded ? f.include(name) : f.exclude(name)}
                    title={lockedLast ? f.lastOne : isExcluded ? f.include(name) : f.exclude(name)}
                    className={`absolute right-1.5 top-1.5 grid h-5 w-5 place-items-center rounded-full border shadow-sm transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                      isExcluded
                        ? "border-fg/40 bg-fg text-canvas hover:bg-fg/85"
                        : "border-line-strong bg-surface/90 text-muted hover:border-danger/60 hover:text-danger"
                    }`}
                  >
                    {isExcluded ? <IconCheck className="h-2.5 w-2.5" /> : <IconClose className="h-2.5 w-2.5" />}
                  </button>
                )}
              </div>
            );
          })}
        </div>
        {/* Description de la carte survolée, sinon du style préféré, et son état. */}
        <p aria-live="polite" className="mt-3 min-h-[2.6em] text-[13px] leading-snug">
          <span className="font-semibold text-fg">{describedStyle ? f.styles[describedStyle].name : f.auto}</span>
          {describedStyle && excluded.includes(describedStyle) ? (
            <span className="ml-1.5 rounded bg-raised px-1.5 py-0.5 text-[11px] font-semibold text-muted">{f.excluded}</span>
          ) : described === preferred ? (
            <span className="ml-1.5 rounded bg-accent/15 px-1.5 py-0.5 text-[11px] font-semibold text-accent">{f.preferred}</span>
          ) : null}
          <span className="text-muted"> — {describedStyle ? f.styles[describedStyle].hint : f.autoHint}</span>
        </p>
        <p className="mt-2 text-[12px] text-subtle">
          {f.summary(excluded.length)} {preferred !== "auto" && f.preferredHint}
        </p>
        <p className="mt-1 text-[12px] text-subtle">{f.newClips}</p>
        {changed && (
          <Note tone="subtle">
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent" />
              {t.prefs.changed}
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => {
                  s.reset("framingExcluded");
                  s.reset("framingPreferred");
                }}
                className="font-semibold text-muted underline-offset-2 transition-colors hover:text-fg hover:underline"
              >
                {t.prefs.reset}
              </button>
            </span>
          </Note>
        )}
      </div>
    </Group>
  );
}

/**
 * Aperçu d'un style : un écran 9:16 et ce qu'il montre (silhouettes, écran, jeu). Couleurs du
 * thème (jetons), lisible en clair comme en sombre. « Automatique » : les styles qui défilent.
 */
function StyleThumb({ style }: { style: FramingStyle | null }) {
  const person = (x: number, y: number, s: number, tone: string) => (
    <g key={`${x}-${y}`} fill={tone}>
      <circle cx={x} cy={y} r={4.2 * s} />
      <path d={`M${x - 8 * s} ${y + 14 * s} Q${x - 8 * s} ${y + 5.5 * s} ${x} ${y + 5.5 * s} Q${x + 8 * s} ${y + 5.5 * s} ${x + 8 * s} ${y + 14 * s} Z`} />
    </g>
  );
  const A = "var(--color-accent)";
  const B = "var(--fg)";
  const C = "var(--muted)";
  const cell = (x: number, y: number, w: number, h: number, fill = "var(--raised)") => <rect x={x} y={y} width={w} height={h} fill={fill} />;
  const line = (x1: number, y1: number, x2: number, y2: number) => <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--canvas)" strokeWidth="1.2" />;
  let body;
  switch (style) {
    case "fill":
      body = (
        <>
          {cell(0, 0, 45, 72, "color-mix(in srgb, var(--color-accent) 16%, var(--raised))")}
          {person(22.5, 30, 1.7, A)}
        </>
      );
      break;
    case "fit":
      body = (
        <>
          {cell(0, 0, 45, 72, "color-mix(in srgb, var(--fg) 6%, var(--raised))")}
          {cell(0, 24, 45, 24, "color-mix(in srgb, var(--color-accent) 16%, var(--surface))")}
          {person(22.5, 33, 0.7, A)}
        </>
      );
      break;
    case "square":
      body = (
        <>
          {cell(0, 0, 45, 72, "color-mix(in srgb, var(--fg) 6%, var(--raised))")}
          {cell(0, 13.5, 45, 45, "color-mix(in srgb, var(--color-accent) 16%, var(--surface))")}
          {person(22.5, 30, 1.25, A)}
        </>
      );
      break;
    case "split":
      body = (
        <>
          {cell(0, 0, 45, 36, "color-mix(in srgb, var(--color-accent) 16%, var(--raised))")}
          {cell(0, 36, 45, 36, "color-mix(in srgb, var(--fg) 8%, var(--raised))")}
          {person(22.5, 15, 1, A)}
          {person(22.5, 51, 1, B)}
          {line(0, 36, 45, 36)}
        </>
      );
      break;
    case "three":
      body = (
        <>
          {cell(0, 0, 45, 36, "color-mix(in srgb, var(--color-accent) 16%, var(--raised))")}
          {cell(0, 36, 45, 36, "color-mix(in srgb, var(--fg) 8%, var(--raised))")}
          {person(22.5, 15, 1, A)}
          {person(11.25, 52, 0.7, B)}
          {person(33.75, 52, 0.7, C)}
          {line(0, 36, 45, 36)}
          {line(22.5, 36, 22.5, 72)}
        </>
      );
      break;
    case "four":
      body = (
        <>
          {cell(0, 0, 45, 72, "color-mix(in srgb, var(--fg) 8%, var(--raised))")}
          {cell(0, 0, 22.5, 36, "color-mix(in srgb, var(--color-accent) 16%, var(--raised))")}
          {person(11.25, 16, 0.7, A)}
          {person(33.75, 16, 0.7, B)}
          {person(11.25, 52, 0.7, C)}
          {person(33.75, 52, 0.7, B)}
          {line(0, 36, 45, 36)}
          {line(22.5, 0, 22.5, 72)}
        </>
      );
      break;
    case "screen":
      body = (
        <>
          {/* L'écran montré en haut, en grand ; la personne (webcam) en bas. */}
          {cell(0, 0, 45, 40, "var(--surface)")}
          <rect x="4" y="5" width="37" height="30" rx="2" fill="var(--raised)" stroke="var(--line-strong)" />
          <rect x="4" y="5" width="37" height="5" rx="2" fill="color-mix(in srgb, var(--fg) 14%, var(--raised))" />
          <rect x="8" y="14" width="16" height="2.5" rx="1" fill={C} />
          <rect x="8" y="19" width="24" height="2.5" rx="1" fill={C} opacity="0.7" />
          <rect x="8" y="24" width="13" height="8" rx="1.5" fill={A} opacity="0.55" />
          {cell(0, 40, 45, 32, "color-mix(in srgb, var(--color-accent) 16%, var(--raised))")}
          {person(22.5, 50, 1.05, A)}
          {line(0, 40, 45, 40)}
        </>
      );
      break;
    case "gameplay":
      body = (
        <>
          {/* Webcam en haut (un tiers), le jeu en grand en bas. */}
          {cell(0, 0, 45, 25, "color-mix(in srgb, var(--color-accent) 16%, var(--raised))")}
          {person(22.5, 9.5, 0.75, A)}
          {cell(0, 25, 45, 47, "color-mix(in srgb, #3ee07f 22%, var(--raised))")}
          <path d="M0 62 L10 48 L18 56 L28 42 L45 58 L45 72 L0 72 Z" fill="color-mix(in srgb, #3ee07f 45%, var(--raised))" />
          <rect x="17" y="48" width="7" height="9" rx="1" fill={B} opacity="0.8" />
          <circle cx="36" cy="34" r="3" fill="#ffd43b" opacity="0.8" />
          {line(0, 25, 45, 25)}
        </>
      );
      break;
    default:
      // Automatique : un aperçu de trois styles, en biais.
      body = (
        <>
          {cell(0, 0, 45, 72, "var(--raised)")}
          <g transform="translate(4 10) scale(0.42)">
            <rect width="45" height="72" rx="4" fill="color-mix(in srgb, var(--color-accent) 18%, var(--surface))" />
            {person(22.5, 30, 1.7, A)}
          </g>
          <g transform="translate(14 22) scale(0.42)">
            <rect width="45" height="72" rx="4" fill="var(--surface)" />
            {person(22.5, 15, 1, A)}
            {person(22.5, 51, 1, B)}
            <line x1="0" y1="36" x2="45" y2="36" stroke="var(--canvas)" strokeWidth="2" />
          </g>
          <g transform="translate(24 34) scale(0.42)">
            <rect width="45" height="72" rx="4" fill="var(--surface)" />
            {person(22.5, 12, 0.8, A)}
            <rect y="30" width="45" height="42" fill="color-mix(in srgb, #3ee07f 30%, var(--raised))" />
          </g>
        </>
      );
  }
  return (
    <svg viewBox="0 0 45 72" className="block aspect-[45/72] w-full" aria-hidden="true">
      <defs>
        <clipPath id="thumb-round">
          <rect width="45" height="72" rx="3" />
        </clipPath>
      </defs>
      <g clipPath="url(#thumb-round)">{body}</g>
    </svg>
  );
}
