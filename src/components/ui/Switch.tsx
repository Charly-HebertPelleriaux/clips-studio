"use client";

/**
 * Interrupteur marche / arrêt (rôle « switch » pour les lecteurs d'écran) : pastille orange
 * quand c'est activé. Espace ou Entrée le basculent, comme un bouton.
 */
export default function Switch({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Nom lu par les lecteurs d'écran (le texte visible est à côté). */
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-40 ${
        checked ? "border-accent bg-accent" : "border-line-strong bg-raised hover:border-subtle"
      }`}
    >
      <span
        aria-hidden="true"
        className={`absolute left-0.5 h-[18px] w-[18px] rounded-full shadow-sm transition-transform duration-200 ease-[var(--ease-out-soft)] ${
          checked ? "translate-x-5 bg-white" : "translate-x-0 bg-fg/80"
        }`}
      />
    </button>
  );
}
