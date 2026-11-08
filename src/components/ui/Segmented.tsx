"use client";

/**
 * Choix entre quelques options côte à côte (format, qualité…).
 * Accessible au clavier et aux lecteurs d'écran (groupe de boutons radio).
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
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={`grid ${compact ? "gap-1 rounded-full border border-line bg-raised/50 p-1" : "gap-2"}`}
      style={{ gridTemplateColumns: `repeat(${columns ?? options.length}, minmax(0, 1fr))` }}
    >
      {options.map((o) => {
        const selected = o.value === value;
        const shape = compact
          ? `h-7 rounded-full text-[13px] font-semibold ${
              selected ? "bg-fg text-canvas shadow-sm" : "text-muted hover:text-fg"
            }`
          : `rounded-xl border px-2 py-2.5 ${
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
            disabled={disabled}
            onClick={() => onChange(o.value)}
            className={`text-center transition-colors duration-150 disabled:opacity-50 ${shape}`}
          >
            <span className={compact ? "" : "block font-display text-sm font-bold"}>{o.label}</span>
            {o.hint && (
              <span className={`mt-0.5 block text-[11px] leading-tight ${selected ? "text-muted" : "text-subtle"}`}>
                {o.hint}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
