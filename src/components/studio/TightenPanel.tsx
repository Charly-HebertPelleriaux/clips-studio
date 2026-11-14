"use client";

/**
 * Silences et hésitations du clip : calculés automatiquement d'après le son (lib/speech, moteur 2).
 * Un interrupteur les désactive (le clip garde toutes ses pauses) ou les réactive. « Réglages »
 * (replié par défaut) : intensité, hésitations, respirations, pauses expressives. Changer un réglage
 * relance le calcul (moins d'une seconde) ; en attendant, rien n'est retiré.
 */
import { memo, useState } from "react";
import { fieldLabel } from "@/components/ui/button";
import Segmented from "@/components/ui/Segmented";
import Switch from "@/components/ui/Switch";
import type { Clip, TightenSettings } from "@/lib/edit-plan";
import { activeCuts, needsTightening, normalizeSettings, pendingTighten, tighteningPending } from "@/lib/tighten";
import { usePreferences } from "@/state/preferences";
import { useTranscript } from "@/state/transcript";
import { t } from "@/i18n";

const seconds = (s: number) => t.studio.seconds(s.toFixed(1).replace(".", t.units.decimal));

function TightenPanel({ clip, onChange }: { clip: Clip; onChange: (patch: Partial<Clip>) => void }) {
  const { state } = useTranscript();
  const { preferences } = usePreferences();
  const [open, setOpen] = useState(false);
  const tighten = clip.tighten;
  const enabled = Boolean(tighten?.enabled);
  const words = state.status === "done" ? state.transcript.words : null;
  // Clip créé sans transcription : les coupes se calculent quand on active l'option.
  const available = Boolean(tighten) || Boolean(words?.length);
  const settings = normalizeSettings(tighten?.settings ?? { mode: preferences.tightenMode });
  const pending = Boolean(tighten) && (tighteningPending(clip) || needsTightening(clip));

  const toggle = (on: boolean) => {
    if (tighten) return onChange({ tighten: { ...tighten, enabled: on } });
    if (on && words?.length) onChange({ tighten: pendingTighten(true, settings) });
  };
  /** Nouveau réglage : les coupes sont recalculées d'après le son. */
  const change = (patch: Partial<TightenSettings>) => onChange({ tighten: pendingTighten(enabled, { ...settings, ...patch }) });

  const cuts = activeCuts({ ...clip, tighten: tighten ? { ...tighten, enabled: true } : undefined });
  const removed = cuts.reduce((s, c) => s + (c.end - c.start), 0);
  // Seulement ce qui sert : pourquoi l'interrupteur est grisé, le calcul en cours, ou le temps gagné.
  const status = !available ? t.studio.tightenNeedsTranscript : enabled && pending ? t.studio.tightenAnalysing : null;
  const gained = available && enabled && !pending && removed > 0 ? t.studio.tightenRemoved(seconds(removed)) : null;

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className={fieldLabel}>
            {t.studio.tighten}
            {gained && (
              <span className="ml-2 text-xs font-normal tabular-nums text-subtle" title={t.studio.tightenLabel}>
                {gained}
              </span>
            )}
          </p>
          <p className="mt-0.5 text-xs leading-snug text-subtle" aria-live="polite">
            {status}
          </p>
        </div>
        <Switch checked={enabled} onChange={toggle} disabled={!available} label={t.studio.tightenLabel} />
      </div>
      {available && enabled && (
        <div className="mt-2">
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            className="rounded text-xs font-semibold text-muted underline-offset-2 transition-colors hover:text-fg hover:underline"
          >
            {t.studio.tightenSettings} {open ? "▴" : "▾"}
          </button>
          {open && (
            <div className="mt-2.5 space-y-3">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted">{t.studio.tightenMode}</p>
                <Segmented
                  label={t.studio.tightenMode}
                  options={(["light", "balanced", "strong"] as const).map((v) => ({ value: v, label: t.studio.tightenModes[v].label }))}
                  value={settings.mode}
                  onChange={(v) => change({ mode: v })}
                />
              </div>
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted">{t.studio.tightenHesitations}</p>
                <Segmented
                  label={t.studio.tightenHesitations}
                  options={(["keep", "clear", "all"] as const).map((v) => ({ value: v, label: t.studio.tightenHesitationLevels[v].label }))}
                  value={settings.hesitations}
                  onChange={(v) => change({ hesitations: v })}
                />
              </div>
              <div className="flex items-center justify-between gap-3">
                <p className="text-[13px] text-fg">{t.studio.tightenBreaths}</p>
                <Switch checked={settings.breaths} onChange={(on) => change({ breaths: on })} label={t.studio.tightenBreaths} />
              </div>
              <div className="flex items-center justify-between gap-3">
                <p className="text-[13px] text-fg">{t.studio.tightenExpressive}</p>
                <Switch checked={settings.expressive} onChange={(on) => change({ expressive: on })} label={t.studio.tightenExpressive} />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Mémorisé : pendant la lecture, le studio se redessine à chaque image ; ce panneau, qui ne dépend pas de la position de lecture, n'est redessiné que si ses données changent. */
export default memo(TightenPanel);
