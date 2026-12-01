"use client";

/**
 * Silences et hésitations du clip : calculés automatiquement d'après le son (lib/speech, moteur 3).
 * Un interrupteur les désactive (le clip garde toutes ses pauses) ou les réactive. « Réglages »
 * (replié par défaut) : intensité, hésitations, respirations, pauses expressives, prises ratées.
 * Changer un réglage relance le calcul (moins d'une seconde) ; en attendant, rien n'est retiré.
 *
 * Prises ratées (16 novembre 2026) : chacune est listée avec ce qui est retiré. Celles qui sont
 * certaines sont coupées (« Garder » les rétablit), les autres sont « à vérifier » (« Couper » les
 * retire). Toucher le texte fait écouter le passage (le raccord si la coupe est faite). Le choix
 * reste si les coupes sont recalculées.
 */
import { memo, useState } from "react";
import { fieldLabel } from "@/components/ui/button";
import Segmented from "@/components/ui/Segmented";
import Switch from "@/components/ui/Switch";
import type { Clip, TightenSettings } from "@/lib/edit-plan";
import { formatTime } from "@/lib/time";
import {
  activeCuts,
  chooseRetake,
  needsTightening,
  normalizeSettings,
  pendingTighten,
  retakeStates,
  sourceToOutput,
  tighteningPending,
  type RetakeState,
} from "@/lib/tighten";
import { usePreferences } from "@/state/preferences";
import { useTranscript } from "@/state/transcript";
import { t } from "@/i18n";

const seconds = (s: number) => t.studio.seconds(s.toFixed(1).replace(".", t.units.decimal));

/** Écouter : un peu avant la tentative (si elle est gardée) ou avant le raccord (si elle est coupée). */
const LISTEN_LEAD = 1.2;

function TightenPanel({
  clip,
  onChange,
  onListen,
}: {
  clip: Clip;
  onChange: (patch: Partial<Clip>) => void;
  onListen?: (time: number) => void;
}) {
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
  /** Nouveau réglage : les coupes sont recalculées d'après le son (les choix sur les prises ratées restent). */
  const change = (patch: Partial<TightenSettings>) =>
    onChange({ tighten: pendingTighten(enabled, { ...settings, ...patch }, tighten?.retakeChoices) });
  /** Couper ou garder une prise ratée : rien à recalculer, la coupe est déjà vérifiée. */
  const choose = (id: string, cut: boolean) => tighten && onChange({ tighten: chooseRetake(tighten, id, cut) });
  const retakes = available && enabled && !pending ? retakeStates(clip) : [];
  const retakesCut = retakes.filter((r) => r.applied).length;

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
              <span className="ml-2 text-caption font-normal tabular-nums text-subtle" title={t.studio.tightenLabel}>
                {gained}
              </span>
            )}
          </p>
          <p className="mt-0.5 text-caption leading-snug text-subtle" aria-live="polite">
            {status}
          </p>
        </div>
        <Switch checked={enabled} onChange={toggle} disabled={!available} label={t.studio.tightenLabel} />
      </div>
      {retakes.length > 0 && (
        <div className="mt-3">
          <p className="flex items-baseline justify-between gap-2 text-caption font-medium text-muted">
            {t.studio.retakes}
            <span className="font-normal tabular-nums text-subtle">{t.studio.retakesCount(retakesCut, retakes.length)}</span>
          </p>
          <ul className="mt-1.5 space-y-1.5">
            {retakes.map((r) => (
              <RetakeRow key={r.retake.id} clip={clip} state={r} onChoose={choose} onListen={onListen} />
            ))}
          </ul>
        </div>
      )}
      {available && enabled && (
        <div className="mt-2">
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            className="rounded text-caption font-semibold text-muted underline-offset-2 transition-colors hover:text-fg hover:underline"
          >
            {t.studio.tightenSettings} {open ? "▴" : "▾"}
          </button>
          {open && (
            <div className="mt-2.5 space-y-3">
              <div className="space-y-1.5">
                <p className="text-caption font-medium text-muted">{t.studio.tightenMode}</p>
                <Segmented
                  label={t.studio.tightenMode}
                  options={(["light", "balanced", "strong"] as const).map((v) => ({ value: v, label: t.studio.tightenModes[v].label }))}
                  value={settings.mode}
                  onChange={(v) => change({ mode: v })}
                />
              </div>
              <div className="space-y-1.5">
                <p className="text-caption font-medium text-muted">{t.studio.tightenHesitations}</p>
                <Segmented
                  label={t.studio.tightenHesitations}
                  options={(["keep", "clear", "all"] as const).map((v) => ({ value: v, label: t.studio.tightenHesitationLevels[v].label }))}
                  value={settings.hesitations}
                  onChange={(v) => change({ hesitations: v })}
                />
              </div>
              <div className="flex items-center justify-between gap-3">
                <p className="text-ui text-fg">{t.studio.tightenBreaths}</p>
                <Switch checked={settings.breaths} onChange={(on) => change({ breaths: on })} label={t.studio.tightenBreaths} />
              </div>
              <div className="flex items-center justify-between gap-3">
                <p className="text-ui text-fg">{t.studio.tightenExpressive}</p>
                <Switch checked={settings.expressive} onChange={(on) => change({ expressive: on })} label={t.studio.tightenExpressive} />
              </div>
              <div className="flex items-center justify-between gap-3">
                <p className="text-ui text-fg">{t.studio.tightenRetakes}</p>
                <Switch checked={settings.retakes !== false} onChange={(on) => change({ retakes: on })} label={t.studio.tightenRetakes} />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Une prise ratée : ce qui est retiré, où, et le bouton qui coupe ou rétablit. */
function RetakeRow({
  clip,
  state,
  onChoose,
  onListen,
}: {
  clip: Clip;
  state: RetakeState;
  onChoose: (id: string, cut: boolean) => void;
  onListen?: (time: number) => void;
}) {
  const { retake, applied, videoIssue } = state;
  const at = formatTime(sourceToOutput(clip, retake.cut.start), false);
  const status = applied ? t.studio.retakeCut : videoIssue ? t.studio.retakeVideo : t.studio.retakeToCheck;
  const listenAt = Math.max(clip.start, retake.cut.start - LISTEN_LEAD);
  return (
    <li className="flex items-center gap-2 rounded-field bg-raised/60 py-1.5 pl-2.5 pr-1.5">
      <button
        type="button"
        onClick={() => onListen?.(listenAt)}
        disabled={!onListen}
        title={applied ? t.studio.retakeListenJoin : t.studio.retakeListen}
        className="min-w-0 flex-1 rounded text-left"
      >
        <span className="block truncate text-micro text-subtle">
          <span className="tabular-nums">{at}</span> · {t.studio.retakeKinds[retake.kind]} ·{" "}
          <span className={applied ? "" : "text-fg/80"}>{status}</span>
        </span>
        <span className={`block truncate text-ui ${applied ? "text-subtle line-through decoration-fg/30" : "text-fg"}`}>
          « {retake.removed} »
        </span>
      </button>
      <button
        type="button"
        aria-pressed={applied}
        onClick={() => onChoose(retake.id, !applied)}
        title={applied ? t.studio.retakeKeepTitle : t.studio.retakeCutTitle}
        className="shrink-0 rounded-full border border-line-strong px-2.5 py-1 text-caption font-semibold text-muted transition-colors hover:border-fg/30 hover:text-fg"
      >
        {applied ? t.studio.retakeKeep : t.studio.retakeApply}
      </button>
    </li>
  );
}

/** Mémorisé : pendant la lecture, le studio se redessine à chaque image ; ce panneau, qui ne dépend pas de la position de lecture, n'est redessiné que si ses données changent. */
export default memo(TightenPanel);
