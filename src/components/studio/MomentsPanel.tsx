"use client";

import { useState } from "react";
import { button } from "@/components/ui/button";
import { IconAlert, IconCheck, IconDownload, IconPencil, IconSparkle, IconSpinner } from "@/components/ui/icons";
import ProgressBar from "@/components/ui/ProgressBar";
import { HOOK_ANGLES } from "@/lib/ai/hooks";
import type { Moment, VideoInsight } from "@/lib/ai/moments";
import { FORMATS } from "@/lib/ai/editorial";
import ScoreExplanation from "./ScoreExplanation";
import type { Transcript } from "@/lib/ai/transcript";
import { formatTime } from "@/lib/time";
import SignInPrompt from "@/components/auth/SignInPrompt";
import OffersLink from "@/components/ui/OffersLink";
import { useAuth } from "@/state/auth";
import type { ExportState } from "@/state/project";
import { useTranscript } from "@/state/transcript";

function scoreColor(score: number): string {
  if (score >= 80) return "bg-success/15 text-success";
  if (score >= 60) return "bg-warning/15 text-warning";
  return "bg-raised text-muted";
}

/**
 * Moments forts proposés par le moteur éditorial : note sur 100, format, public visé,
 * raison du choix, accroche, et le détail de la note (mesuré / estimé).
 * Pour chaque moment : « Exporter » (le clip tel quel, téléchargé) ou « Sélectionner » (l'ouvrir
 * dans le studio, monté, pour le modifier). Clips de 15 à 45 s, sans choix de durée.
 */
export default function MomentsPanel({
  onSelect,
  onExport,
  isCurrent,
  exportOf,
  exportDisabled,
}: {
  /** Ouvrir ce moment dans le studio. */
  onSelect: (m: Moment) => void;
  /** Exporter ce moment (clip créé s'il n'existe pas encore) et le télécharger. */
  onExport: (m: Moment) => void;
  /** Ce moment est-il le clip ouvert dans le studio ? */
  isCurrent: (m: Moment) => boolean;
  /** Export du clip de ce moment (s'il existe). */
  exportOf: (m: Moment) => ExportState | undefined;
  /** Un export est déjà en cours (un seul à la fois). */
  exportDisabled: boolean;
}) {
  const { state: transcriptState, analysis, available, hasAudio, findBestMoments, cancelAnalysis } = useTranscript();
  const transcript = transcriptState.status === "done" ? transcriptState.transcript : null;
  const { status: account, offer } = useAuth();
  const [choosing, setChoosing] = useState(false);

  if (!available) return null;

  const launcher = !hasAudio ? (
    <p className="text-[13px] text-subtle">Vidéo sans son.</p>
  ) : (
    <div className="animate-fade-in">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => {
            setChoosing(false);
            findBestMoments();
          }}
          className={button("primary")}
        >
          <IconSparkle />
          Trouver les meilleurs moments
        </button>
      </div>
      {offer && offer.plan !== "premium" && (
        <p className="mt-2 text-xs text-subtle">
          Jusqu&apos;à {offer.momentsPerAnalysis} moments par analyse · 10 avec Premium. <OffersLink />
        </p>
      )}
    </div>
  );

  const signedIn = account === "signed-in";
  let body;
  if (!signedIn) {
    body = (
      <SignInPrompt
        text="Compte requis."
        reason="Connectez-vous pour les moments forts."
      />
    );
  } else if (analysis.status === "running") {
    body = (
      <div className="flex flex-wrap items-center gap-3 text-[13px] text-muted" aria-live="polite">
        <IconSpinner className="h-4 w-4 text-accent" />
        {analysis.step === "transcription" ? "Transcription…" : "Analyse…"}
        <button type="button" onClick={cancelAnalysis} className={button("ghost", "sm")}>
          Annuler
        </button>
      </div>
    );
  } else if (analysis.status === "done" && !choosing) {
    body =
      analysis.moments.length === 0 ? (
        <p className="text-[13px] text-muted">Aucun moment assez fort trouvé dans cette vidéo.</p>
      ) : (
        <>
        {analysis.video && <VideoSummary video={analysis.video} />}
        {analysis.basis === "sound" && (
          <p className="mb-2 text-[12px] text-subtle">
            Aucune parole détectée : passages choisis d&apos;après l&apos;intensité du son.
          </p>
        )}
        <ol className="grid gap-2 sm:grid-cols-2">
          {analysis.moments.map((m) => {
            const current = isCurrent(m);
            const ex = exportOf(m);
            return (
              <li
                key={`${m.start}-${m.end}`}
                aria-current={current ? "true" : undefined}
                className={`flex flex-col rounded-xl border p-3 animate-fade-in ${current ? "border-accent/60 bg-accent/[0.05]" : "border-line bg-raised/30"}`}
              >
                <div className="flex items-start gap-2.5">
                  <span
                    title="Note sur 100 : une estimation argumentée, pas une prédiction de viralité"
                    className={`grid h-7 min-w-9 shrink-0 place-items-center rounded-lg px-1.5 text-[13px] font-bold tabular-nums ${scoreColor(m.score)}`}
                  >
                    {m.score}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold leading-snug text-fg">{m.title || "Moment proposé"}</p>
                    <p className="text-xs tabular-nums text-subtle">
                      {formatTime(m.start, false)} – {formatTime(m.end, false)} · {Math.round(m.end - m.start)} s
                    </p>
                  </div>
                </div>
                {m.editorial && <MomentTags moment={m} />}
                {m.reason && <p className="mt-2 text-[13px] leading-snug text-muted">{m.reason}</p>}
                {m.hook &&
                  (m.hooks?.length ? (
                    <p className="mt-1.5 text-[13px] leading-snug text-fg">
                      <span className="mr-1.5 rounded bg-raised px-1 py-px text-[11px] font-semibold text-muted">
                        Accroche{m.hookAngle ? ` · ${HOOK_ANGLES[m.hookAngle]}` : ""}
                      </span>
                      {m.hook}
                    </p>
                  ) : (
                    <p className="mt-1.5 text-[13px] leading-snug text-fg">« {m.hook} »</p>
                  ))}
                {m.editorial?.hookRejected && !m.hook && (
                  <p className="mt-1.5 text-xs text-subtle">
                    Accroche proposée écartée : {m.editorial.hookIssues?.[0] ?? "ce n'était pas une citation exacte"}.
                  </p>
                )}
                <MomentDetails moment={m} transcript={transcript} />
                <div className="mt-auto pt-3">
                  {ex?.status === "running" && (
                    <div className="mb-2 flex items-center gap-2" aria-live="polite">
                      <ProgressBar className="flex-1" value={ex.progress} />
                      <span className="text-[11px] tabular-nums text-muted">{Math.round(ex.progress * 100)} %</span>
                    </div>
                  )}
                  {ex?.status === "error" && (
                    <p role="alert" className="mb-2 line-clamp-2 text-[11px] text-danger" title={ex.message}>
                      {ex.message}
                    </p>
                  )}
                  <div className="flex gap-1.5">
                    {ex?.status === "done" ? (
                      <a href={ex.url} download={ex.fileName} className={button("inverse", "sm")}>
                        <IconDownload className="h-3.5 w-3.5" />
                        Télécharger
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onExport(m)}
                        disabled={exportDisabled}
                        className={button("primary", "sm")}
                      >
                        {ex?.status === "running" ? <IconSpinner className="h-3.5 w-3.5" /> : <IconDownload className="h-3.5 w-3.5" />}
                        {ex?.status === "running" ? "Export…" : "Exporter"}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={current}
                      onClick={() => onSelect(m)}
                      className={button(current ? "ghost" : "secondary", "sm")}
                    >
                      {current ? <IconCheck className="h-3.5 w-3.5" /> : <IconPencil className="h-3.5 w-3.5" />}
                      {current ? "Sélectionné" : "Sélectionner"}
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
        </>
      );
  } else {
    body = (
      <>
        {launcher}
        {analysis.status === "error" && (
          <p role="alert" className="mt-3 flex items-start gap-2 text-[13px] text-danger">
            <IconAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              {analysis.message}
              {analysis.offer && (
                <>
                  {" "}
                  <OffersLink />
                </>
              )}
            </span>
          </p>
        )}
      </>
    );
  }

  return (
    <section className="rounded-2xl border border-line bg-surface p-4" aria-labelledby="moments-title">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id="moments-title" className="flex items-center gap-2 font-display text-base font-bold tracking-tight">
          <IconSparkle className="h-4 w-4 text-accent" />
          Moments forts
          {signedIn && analysis.status === "done" && !choosing && (
            <span className="font-medium text-subtle">{analysis.moments.length}</span>
          )}
        </h2>
        {signedIn && analysis.status === "done" && !choosing && (
          <button type="button" onClick={() => setChoosing(true)} className={button("ghost", "sm")}>
            Nouvelle analyse
          </button>
        )}
        {signedIn && choosing && (
          <button type="button" onClick={() => setChoosing(false)} className={button("ghost", "sm")}>
            Revenir aux résultats
          </button>
        )}
      </div>
      {body}
    </section>
  );
}

/** Ce que l'IA a compris de la vidéo, au-dessus des moments. */
function VideoSummary({ video }: { video: VideoInsight }) {
  return (
    <div className="mb-3 text-[13px] leading-snug text-muted">
      <p>
        <span className="font-semibold text-fg">{video.topic}</span>
        {video.summary && <> · {video.summary}</>}
      </p>
      {video.recentTopics.length > 0 && (
        <p className="mt-1 text-xs text-subtle">Actualité évoquée (non vérifiée) : {video.recentTopics.join(", ")}</p>
      )}
    </div>
  );
}

const CONFIDENCE_STYLE = { faible: "text-warning", moyenne: "text-muted", élevée: "text-success" } as const;

/** Format retenu (ou hybride) et confiance. */
function MomentTags({ moment }: { moment: Moment }) {
  const e = moment.editorial!;
  const shown = e.hybrid ? e.formats.slice(0, 2) : e.formats.slice(0, 1);
  return (
    <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
      {shown.length > 0 && (
        <span
          className="rounded-full border border-line px-2 py-0.5 font-semibold text-fg"
          title={shown.map((f) => FORMATS[f.id].hint).join(" + ")}
        >
          {shown.map((f) => FORMATS[f.id].label).join(" + ")}
        </span>
      )}
      <span className={CONFIDENCE_STYLE[e.confidence]}>Confiance {e.confidence}</span>
    </p>
  );
}

/** « Pourquoi cette note ? » sur chaque moment, quelle que soit l'analyse. */
function MomentDetails({ moment, transcript }: { moment: Moment; transcript: Transcript | null }) {
  return (
    <details className="mt-2 text-xs text-muted">
      <summary className="cursor-pointer select-none font-semibold text-fg underline-offset-4 hover:underline">
        Pourquoi cette note ?
      </summary>
      <div className="mt-2">
        <ScoreExplanation moment={moment} transcript={transcript} />
      </div>
    </details>
  );
}
