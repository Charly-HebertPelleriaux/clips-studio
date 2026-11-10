"use client";

/**
 * Montage automatique dans l'éditeur : lancer le moteur, voir chaque plan (composition, durée,
 * raison du choix) et le modifier à la main. Calcul fait sur l'ordinateur, sans coût.
 */
import { useEffect, useRef, useState } from "react";
import { button, fieldLabel } from "@/components/ui/button";
import { IconAlert, IconSparkle, IconSpinner } from "@/components/ui/icons";
import type { Clip, CompositionMode } from "@/lib/edit-plan";
import { perPercent } from "@/lib/async";
import { autoMontage } from "@/lib/montage/engine";
import { camOf, retarget } from "@/lib/montage/geometry";
import { KIND_LABELS, MODE_LABELS } from "@/lib/montage/labels";
import { formatTime } from "@/lib/time";
import type { VideoInfo } from "@/lib/video/probe";
import { useProject } from "@/state/project";
import { useTranscript } from "@/state/transcript";

type Status = { kind: "idle" } | { kind: "running"; progress: number } | { kind: "error"; message: string };

export default function MontagePanel({
  clip,
  info,
  time,
  onChange,
  onSeek,
  disabled = false,
}: {
  clip: Clip;
  info: VideoInfo;
  time: number;
  onChange: (patch: Partial<Clip>) => void;
  onSeek: (time: number) => void;
  /** Aucun extrait sélectionné (brouillon) : le montage intelligent n'est pas utilisable. */
  disabled?: boolean;
}) {
  const { state } = useProject();
  const { state: transcript } = useTranscript();
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const controller = useRef<AbortController | null>(null);
  // Le résultat ne s'applique qu'à l'extrait pour lequel il a été calculé.
  const current = useRef(clip.id);
  current.current = clip.id;
  useEffect(() => () => controller.current?.abort(), []);

  const run = async (fresh: boolean) => {
    const source = state.source;
    if (!source) return;
    const id = clip.id;
    const ctrl = new AbortController();
    controller.current?.abort();
    controller.current = ctrl;
    setStatus({ kind: "running", progress: 0 });
    try {
      const done = transcript.status === "done" ? transcript.transcript : null;
      const r = await autoMontage(source.file, clip.start, clip.end, {
        loudness: done?.loudness,
        words: done?.words,
        fresh,
        signal: ctrl.signal,
        onProgress: perPercent((progress) => setStatus({ kind: "running", progress })),
      });
      if (ctrl.signal.aborted) return;
      if (current.current === id) onChange({ composition: r.composition, aspect: "9:16" });
      setStatus({ kind: "idle" });
    } catch (e) {
      if (ctrl.signal.aborted) return setStatus({ kind: "idle" });
      console.error(e);
      setStatus({ kind: "error", message: e instanceof Error && e.message ? e.message : "Le montage automatique a échoué." });
    }
  };

  const c = clip.composition;
  const cam = c ? camOf(c) : null;
  const setMode = (i: number, mode: CompositionMode) => {
    if (!c) return;
    const segments = c.segments.map((s, k) => (k === i ? retarget(s, mode, info.width, info.height, cam) : s));
    onChange({ composition: { ...c, segments, auto: false } });
  };
  const running = status.kind === "running";
  if (disabled) {
    return (
      <div aria-disabled="true">
        <p className={fieldLabel}>Montage intelligent</p>
        <p className="mt-2 text-[13px] leading-snug text-subtle" data-testid="montage-disabled">
          Sélectionnez un extrait (ou ajoutez celui-ci à la liste) pour utiliser le montage intelligent : il
          s&apos;applique alors automatiquement.
        </p>
      </div>
    );
  }
  // Pas encore de montage : le montage automatique de l'extrait est en cours (useAutoMontage).
  const pending = clip.composition === undefined && Boolean(state.source) && !running;

  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <p className={fieldLabel}>Montage intelligent</p>
        {c && (
          <span className="text-xs text-subtle">
            {KIND_LABELS[c.kind]} · {c.segments.length} plan{c.segments.length > 1 ? "s" : ""}
          </span>
        )}
      </div>

      {c ? (
        <ol aria-label="Plans du montage" className="space-y-1.5">
          {c.segments.map((s, i) => {
            const here = time >= s.start && time < s.end;
            return (
              <li
                key={`${s.start}-${i}`}
                className={`rounded-xl border px-2.5 py-1.5 transition-colors ${here ? "border-accent/60 bg-accent/[0.06]" : "border-line"}`}
              >
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onSeek(s.start)}
                    title="Aller au début de ce plan"
                    className="w-[5.5rem] shrink-0 text-left text-xs tabular-nums text-muted hover:text-fg"
                  >
                    {formatTime(s.start, false)} – {formatTime(s.end, false)}
                  </button>
                  <select
                    value={s.mode}
                    onChange={(e) => setMode(i, e.target.value as CompositionMode)}
                    aria-label={`Composition du plan ${i + 1}`}
                    className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-raised/60 px-2 text-[13px] text-fg outline-none focus:border-accent"
                  >
                    {(Object.keys(MODE_LABELS) as CompositionMode[]).map((m) => (
                      <option key={m} value={m} disabled={m === "split" && !cam} title={MODE_LABELS[m].hint}>
                        {MODE_LABELS[m].label}
                        {m === "split" && !cam ? " (pas de webcam)" : ""}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="mt-0.5 text-[11px] leading-snug text-subtle">{s.reason}</p>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="text-[13px] leading-snug text-subtle">
          Compositions qui s&apos;adaptent au contenu : plein écran, carré ou image entière sur fond flouté, webcam et
          écran partagés.
        </p>
      )}

      {pending && (
        <p className="mt-2 flex items-center gap-2 text-xs text-muted" aria-live="polite">
          <IconSpinner className="h-3.5 w-3.5 text-accent" />
          Montage automatique en cours…
        </p>
      )}
      {running && (
        <p className="mt-2 flex items-center gap-2 text-xs tabular-nums text-muted" aria-live="polite">
          <IconSpinner className="h-3.5 w-3.5 text-accent" />
          Analyse de l&apos;image… {Math.round((status.kind === "running" ? status.progress : 0) * 100)} %
        </p>
      )}
      {status.kind === "error" && (
        <p role="alert" className="mt-2 flex items-start gap-2 text-xs text-danger">
          <IconAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {status.message}
        </p>
      )}

      <div className="mt-2.5 flex flex-wrap gap-1.5">
        <button type="button" disabled={running} onClick={() => void run(Boolean(c))} className={button(c ? "secondary" : "primary", "sm")}>
          <IconSparkle className="h-3.5 w-3.5" />
          {c ? "Recalculer" : "Monter automatiquement"}
        </button>
        {c && (
          <button type="button" disabled={running} onClick={() => onChange({ composition: null })} className={button("ghost", "sm")}>
            Recadrage simple
          </button>
        )}
      </div>
    </div>
  );
}
