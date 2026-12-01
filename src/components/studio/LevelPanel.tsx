"use client";

/**
 * Volume harmonisé du clip (lib/audio/level.ts) : un interrupteur, le gain appliqué (« +4,1 dB ») et,
 * seulement si c'est utile, pourquoi le volume reste un peu en dessous de la cible. Le calcul se fait
 * tout seul (pendant l'écoute des silences) ; l'aperçu du studio fait entendre le résultat.
 */
import { memo } from "react";
import { fieldLabel } from "@/components/ui/button";
import Switch from "@/components/ui/Switch";
import { levelEnabled, needsLevel, planGain, TARGET_LUFS } from "@/lib/audio/level";
import { activeVoice, levelAfterVoice } from "@/lib/audio/voice";
import type { Clip } from "@/lib/edit-plan";
import { t } from "@/i18n";

const decibels = (db: number) => `${db > 0 ? "+" : db < 0 ? "−" : "±"}${Math.abs(db).toFixed(1).replace(".", t.units.decimal)} dB`;

function LevelPanel({ clip, onChange }: { clip: Clip; onChange: (patch: Partial<Clip>) => void }) {
  const enabled = levelEnabled(clip);
  const pending = enabled && needsLevel(clip);
  const raw = enabled && !pending ? clip.level?.measure : undefined;
  // Voix améliorée : le gain se règle sur le son débruité (le même calcul qu'à l'export).
  const voice = activeVoice(clip);
  const measure = raw && voice ? levelAfterVoice(raw, voice.report) : raw;
  const plan = measure ? planGain(measure) : null;

  const toggle = (on: boolean) => onChange({ level: { ...clip.level, enabled: on } });

  // Seulement ce qui sert : la mesure en cours, le gain appliqué, ou pourquoi il est retenu.
  const status = pending
    ? t.studio.levelMeasuring
    : !measure || !plan
      ? null
      : measure.lufs === null
        ? t.studio.levelUnreadable
        : plan.limitedBy === "quiet"
          ? t.studio.levelQuiet
          : plan.limitedBy === "noise"
            ? t.studio.levelNoise
            : plan.limitedBy === "peaks"
              ? t.studio.levelPeaks
              : null;
  const gain = plan && measure?.lufs !== null && plan.limitedBy !== "quiet" ? decibels(plan.gain) : null;

  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className={fieldLabel}>
          {t.studio.level}
          {gain && (
            <span className="ml-2 text-caption font-normal tabular-nums text-subtle" title={t.studio.levelGainTitle(String(TARGET_LUFS))}>
              {gain}
            </span>
          )}
        </p>
        <p className="mt-0.5 text-caption leading-snug text-subtle" aria-live="polite">
          {status}
        </p>
      </div>
      <Switch checked={enabled} onChange={toggle} label={t.studio.levelLabel} />
    </div>
  );
}

/** Mémorisé : ne dépend pas de la position de lecture (le studio se redessine à chaque image). */
export default memo(LevelPanel);
