"use client";

import { useEffect, useState } from "react";
import { t } from "@/i18n";
import { HOOK_SECONDS_DEFAULT, HOOK_SECONDS_MAX, HOOK_SECONDS_MIN, validHookSeconds } from "@/lib/preferences";
import Segmented from "./Segmented";

/** Durée d'affichage de l'accroche : tout le clip (null) ou un nombre de secondes choisi. */
export default function HookDurationField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | null;
  onChange: (seconds: number | null) => void;
}) {
  // Texte saisi : peut être vide ou incomplet le temps de la frappe ; seule une durée valide est retenue.
  const [draft, setDraft] = useState(value === null ? "" : String(value));
  useEffect(() => setDraft(value === null ? "" : String(value)), [value]);

  return (
    <div className="space-y-2">
      <Segmented<"full" | "custom">
        label={label}
        options={[
          { value: "full", label: t.studio.wholeClip },
          { value: "custom", label: t.studio.hookCustom },
        ]}
        value={value === null ? "full" : "custom"}
        onChange={(v) => onChange(v === "full" ? null : HOOK_SECONDS_DEFAULT)}
      />
      {value !== null && (
        <label className="flex items-center gap-2 text-ui text-muted">
          <input
            type="number"
            inputMode="decimal"
            min={HOOK_SECONDS_MIN}
            max={HOOK_SECONDS_MAX}
            step={0.5}
            value={draft}
            aria-label={`${label} (${t.studio.secondsUnit})`}
            onChange={(e) => {
              setDraft(e.target.value);
              const n = validHookSeconds(e.target.valueAsNumber);
              if (n !== null) onChange(n);
            }}
            onBlur={() => setDraft(String(value))}
            className="h-9 w-20 rounded-control border border-line-strong bg-canvas px-3 text-body tabular-nums text-fg focus:border-accent focus:outline-none"
          />
          {t.studio.secondsUnit}
        </label>
      )}
    </div>
  );
}
