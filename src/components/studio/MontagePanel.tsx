"use client";

/**
 * Montage intelligent dans l'éditeur : la liste des scènes du clip (étape 1 : une scène à chaque
 * changement de l'image), chacune avec son cadrage (étape 2 : recalculé pour elle seule), la
 * raison du choix, et le choix à la main pour cette scène seulement. C'est le seul endroit où l'on
 * change le cadrage (la timeline montre les scènes, sans menu). Calcul fait sur l'ordinateur, sans coût.
 */
import { useEffect, useRef, useState } from "react";
import { button, fieldLabel } from "@/components/ui/button";
import { IconAlert, IconSparkle, IconSpinner } from "@/components/ui/icons";
import type { Clip, CompositionMode } from "@/lib/edit-plan";
import { perPercent } from "@/lib/async";
import { autoMontage } from "@/lib/montage/engine";
import { camOf, withSegmentMode } from "@/lib/montage/geometry";
import { KIND_LABELS, MODE_LABELS } from "@/lib/montage/labels";
import { formatTime } from "@/lib/time";
import { sourceToOutput } from "@/lib/tighten";
import type { VideoInfo } from "@/lib/video/probe";
import { useProject } from "@/state/project";
import { useTranscript } from "@/state/transcript";
import { t } from "@/i18n";

type Status = { kind: "idle" } | { kind: "running"; progress: number } | { kind: "error"; message: string };

export default function MontagePanel({
  clip,
  info,
  time,
  onChange,
  onSeek,
}: {
  clip: Clip;
  info: VideoInfo;
  time: number;
  onChange: (patch: Partial<Clip>) => void;
  onSeek: (time: number) => void;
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
      setStatus({ kind: "error", message: e instanceof Error && e.message ? e.message : t.studio.montageFailed });
    }
  };

  const c = clip.composition;
  const cam = c ? camOf(c) : null;
  const setMode = (i: number, mode: CompositionMode) => {
    if (c) onChange({ composition: withSegmentMode(c, i, mode, info.width, info.height) });
  };
  const running = status.kind === "running";
  // Pas encore de montage : le montage automatique de l'extrait est en cours (useAutoMontage).
  const pending = clip.composition === undefined && Boolean(state.source) && !running;

  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <p className={fieldLabel}>{t.studio.montage}</p>
        {c && (
          <span className="text-xs text-subtle">
            {KIND_LABELS[c.kind]} · {t.studio.scenes(c.segments.length)}
          </span>
        )}
      </div>

      {c ? (
        <ol aria-label={t.studio.montageShots} className="space-y-1.5">
          {c.segments.map((s, i) => {
            const here = time >= s.start && (time < s.end || i === c.segments.length - 1);
            return (
              <li
                key={`${s.start}-${i}`}
                className={`rounded-xl border px-2.5 py-1.5 transition-colors ${here ? "border-accent/60 bg-accent/[0.06]" : "border-line"}`}
              >
                <div className="flex items-center gap-2">
                  {/* Temps du clip (comme la timeline : 0:00 = début du clip, passages retirés exclus). */}
                  <button
                    type="button"
                    onClick={() => onSeek(s.start)}
                    title={t.studio.goToShot}
                    className="w-[6.5rem] shrink-0 text-left text-xs tabular-nums text-muted hover:text-fg"
                  >
                    {c.segments.length > 1 && <span className="block text-[11px] font-semibold text-fg">{t.studio.sceneN(i + 1)}</span>}
                    {formatTime(sourceToOutput(clip, s.start), false)} – {formatTime(sourceToOutput(clip, s.end), false)}
                  </button>
                  <select
                    value={s.mode}
                    onChange={(e) => setMode(i, e.target.value as CompositionMode)}
                    aria-label={t.studio.shotComposition(i + 1)}
                    className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-raised/60 px-2 text-[13px] text-fg outline-none focus:border-accent"
                  >
                    {(Object.keys(MODE_LABELS) as CompositionMode[]).map((m) => (
                      <option key={m} value={m} disabled={m === "split" && !cam} title={MODE_LABELS[m].hint}>
                        {MODE_LABELS[m].label}
                        {m === "split" && !cam ? t.studio.noWebcam : ""}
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
          {t.studio.montageIntro}
        </p>
      )}

      {pending && (
        <p className="mt-2 flex items-center gap-2 text-xs text-muted" aria-live="polite">
          <IconSpinner className="h-3.5 w-3.5 text-accent" />
          {t.studio.montageRunning}
        </p>
      )}
      {running && (
        <p className="mt-2 flex items-center gap-2 text-xs tabular-nums text-muted" aria-live="polite">
          <IconSpinner className="h-3.5 w-3.5 text-accent" />
          {t.studio.imageAnalysis(Math.round((status.kind === "running" ? status.progress : 0) * 100))}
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
          {c ? t.studio.recompute : t.studio.autoEdit}
        </button>
        {/* « Recadrage simple » (composition: null) masqué depuis le 12 novembre 2026 : tous les
            clips sont montés automatiquement en 9:16 (voir FramingPanel). */}
      </div>
    </div>
  );
}
