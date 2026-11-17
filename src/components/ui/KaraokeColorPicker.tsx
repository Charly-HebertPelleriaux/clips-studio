"use client";

/**
 * Couleur du mot prononcé (sous-titres karaoké) : huit pastilles et « Autre couleur » (sélecteur
 * du système). Utilisé dans le studio (clip ouvert) et dans Paramètres › Montage (nouveaux clips).
 */
import { onRadioGroupKeyDown, radioTabIndex } from "@/components/ui/radio-group";
import { t } from "@/i18n";
import { KARAOKE_DEFAULT_COLOR } from "@/lib/edit-plan";

export const KARAOKE_COLORS = [
  { value: KARAOKE_DEFAULT_COLOR, name: "orange" },
  { value: "#ffd43b", name: "yellow" },
  { value: "#3ee07f", name: "green" },
  { value: "#22d3ee", name: "cyan" },
  { value: "#3b82f6", name: "blue" },
  { value: "#a855f7", name: "violet" },
  { value: "#ff4fa3", name: "pink" },
  { value: "#ffffff", name: "white" },
] as const;

export default function KaraokeColorPicker({
  value,
  onChange,
  labelledBy,
  offset = "ring-offset-surface",
}: {
  value: string;
  onChange: (color: string) => void;
  /** id du libellé du groupe. */
  labelledBy: string;
  /** Couleur du fond sous les pastilles (anneau de sélection). */
  offset?: "ring-offset-surface" | "ring-offset-canvas";
}) {
  const known = KARAOKE_COLORS.some((c) => c.value === value);
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} onKeyDown={onRadioGroupKeyDown} className="flex flex-wrap items-center gap-1.5">
      {KARAOKE_COLORS.map((c, i) => {
        const selected = c.value === value;
        return (
          <button
            key={c.value}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={radioTabIndex(selected, i, known)}
            aria-label={t.subtitles.colors[c.name]}
            title={t.subtitles.colors[c.name]}
            onClick={() => onChange(c.value)}
            className={`h-6 w-6 rounded-full border border-black/20 transition-transform hover:scale-110 ${
              selected ? `ring-2 ring-fg ring-offset-2 ${offset}` : ""
            }`}
            style={{ backgroundColor: c.value }}
          />
        );
      })}
      <label
        title={t.subtitles.customColor}
        className={`relative h-6 w-6 cursor-pointer overflow-hidden rounded-full border border-black/20 transition-transform focus-within:ring-2 focus-within:ring-fg hover:scale-110 ${
          known ? "" : `ring-2 ring-fg ring-offset-2 ${offset}`
        }`}
        style={{
          background: known ? "conic-gradient(#ff4d4f, #ffd43b, #3ee07f, #22d3ee, #3b82f6, #a855f7, #ff4fa3, #ff4d4f)" : value,
        }}
      >
        <input
          type="color"
          aria-label={t.subtitles.customColor}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </label>
    </div>
  );
}
