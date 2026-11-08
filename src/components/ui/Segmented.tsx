"use client";

/**
 * Choix entre quelques options côte à côte (format, langue, qualité…).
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
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="grid gap-2"
      style={{ gridTemplateColumns: `repeat(${columns ?? options.length}, minmax(0, 1fr))` }}
    >
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={disabled}
            onClick={() => onChange(o.value)}
            className={`rounded-xl border px-2 py-2.5 text-center transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50 ${
              selected
                ? "border-accent bg-accent/15 text-white"
                : "border-edge text-dim hover:border-dim hover:text-white"
            }`}
          >
            <span className="block font-display text-sm font-bold">{o.label}</span>
            {o.hint && <span className="block text-[10px] leading-tight">{o.hint}</span>}
          </button>
        );
      })}
    </div>
  );
}
