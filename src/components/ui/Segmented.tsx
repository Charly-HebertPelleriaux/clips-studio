"use client";

import { onRadioGroupKeyDown, radioTabIndex } from "./radio-group";

/**
 * Choix entre quelques options côte à côte (format, qualité…).
 * Accessible au clavier et aux lecteurs d'écran (groupe de boutons radio : flèches pour changer
 * d'option, un seul arrêt de Tab).
 */
export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
}

export default function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  disabled = false,
  columns,
}: {
  label: string;
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  /** Nombre de colonnes ; par défaut une par option. */
  columns?: number;
}) {
  const compact = options.every((o) => !o.hint);
  const anySelected = options.some((o) => o.value === value);
  // Sur plusieurs lignes, une pilule se déforme : arrondis concentriques (extérieur = intérieur + padding).
  const wraps = (columns ?? options.length) < options.length;
  return (
    <div
      role="radiogroup"
      aria-label={label}
      onKeyDown={onRadioGroupKeyDown}
      className={`grid ${
        compact ? `gap-1 border border-line bg-raised/50 p-1 ${wraps ? "rounded-card" : "rounded-full"}` : "gap-2"
      }`}
      style={{ gridTemplateColumns: `repeat(${columns ?? options.length}, minmax(0, 1fr))` }}
    >
      {options.map((o, i) => {
        const selected = o.value === value;
        const shape = compact
          ? `h-7 text-ui font-semibold ${wraps ? "rounded-field" : "rounded-full"} ${
              selected ? "bg-fg text-canvas shadow-sm" : "text-muted hover:bg-fg/5 hover:text-fg"
            }`
          : `rounded-field border px-2 py-2.5 ${
              selected
                ? "border-accent/70 bg-accent/10 text-fg"
                : "border-line text-muted hover:border-line-strong hover:text-fg"
            }`;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={radioTabIndex(selected, i, anySelected)}
            disabled={disabled}
            onClick={() => onChange(o.value)}
            className={`text-center transition-colors disabled:opacity-50 ${shape}`}
          >
            <span className={compact ? "" : "block font-display text-body font-semibold"}>{o.label}</span>
            {o.hint && (
              <span className={`mt-0.5 block text-micro leading-tight ${selected ? "text-muted" : "text-subtle"}`}>
                {o.hint}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
