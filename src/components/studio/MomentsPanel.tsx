"use client";

import { useState } from "react";
import { button } from "@/components/ui/button";
import { IconAlert, IconCheck, IconPlayFill, IconPlus, IconSparkle, IconSpinner } from "@/components/ui/icons";
import Segmented from "@/components/ui/Segmented";
import type { Moment, MomentLengthKey, VideoInsight } from "@/lib/ai/moments";
import { CRITERIA, FORMATS } from "@/lib/ai/editorial";
import { formatTime } from "@/lib/time";
import SignInPrompt from "@/components/auth/SignInPrompt";
import OffersLink from "@/components/ui/OffersLink";
import { useAuth } from "@/state/auth";
import { useTranscript } from "@/state/transcript";

const LENGTH_OPTIONS: { value: MomentLengthKey; label: string }[] = [
  { value: "short", label: "15–30 s" },
  { value: "medium", label: "30–60 s" },
  { value: "long", label: "60–90 s" },
];

function scoreColor(score: number): string {
  if (score >= 80) return "bg-success/15 text-success";
  if (score >= 60) return "bg-warning/15 text-warning";
  return "bg-raised text-muted";
}

/**
 * Moments forts proposés par le moteur éditorial : note sur 100, format, public visé,
 * raison du choix, accroche citée mot pour mot, et le détail de la note (mesuré / estimé).
 * Un clic les ajoute à la liste des extraits (bornes, accroche et sous-titres compris).
 */
export default function MomentsPanel({
  onPreview,
  onAdd,
  isAdded,
  conflictOf,
}: {
  onPreview: (m: Moment) => void;
  onAdd: (m: Moment) => void;
  isAdded: (m: Moment) => boolean;
  /** Numéro de l'extrait que ce moment chevaucherait (ajout impossible), sinon null. */
  conflictOf: (m: Moment) => number | null;
}) {
  const { analysis, available, hasAudio, findBestMoments, cancelAnalysis } = useTranscript();
  const { status: account, offer } = useAuth();
  const [length, setLength] = useState<MomentLengthKey>("medium");
  const [choosing, setChoosing] = useState(false);

  if (!available) return null;

  const launcher = !hasAudio ? (
    <p className="text-[13px] text-subtle">Vidéo sans son.</p>
  ) : (
    <div className="animate-fade-in">
      <div className="flex flex-wrap items-center gap-3">
        <div className="w-60">
          <Segmented<MomentLengthKey> label="Durée des clips" options={LENGTH_OPTIONS} value={length} onChange={setLength} />
        </div>
        <button
          type="button"
          onClick={() => {
            setChoosing(false);
            findBestMoments(length);
          }}
          className={button("primary")}
        >
          <IconSparkle />
          Trouver les meilleurs moments
        </button>
      </div>
      {offer?.momentsPerAnalysis === 1 && (
        <p className="mt-2 text-xs text-subtle">
          1 moment proposé · 3 avec Premium. <OffersLink />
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
        <p className="text-[13px] text-muted">
          Aucun moment trouvé.{" "}
          <button type="button" onClick={() => setChoosing(true)} className="font-semibold text-fg underline underline-offset-4">
            Changer la durée
          </button>
        </p>
      ) : (
        <>
        {analysis.video && <VideoSummary video={analysis.video} />}
        <ol className="grid gap-2 sm:grid-cols-2">
          {analysis.moments.map((m) => {
            const added = isAdded(m);
            const conflict = conflictOf(m);
            return (
              <li key={`${m.start}-${m.end}`} className="flex flex-col rounded-xl border border-line bg-raised/30 p-3 animate-fade-in">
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
                {m.hook && <p className="mt-1.5 text-[13px] leading-snug text-fg">« {m.hook} »</p>}
                {m.editorial?.hookRejected && !m.hook && (
                  <p className="mt-1.5 text-xs text-subtle">Accroche proposée écartée : ce n&apos;était pas une citation exacte.</p>
                )}
                {m.editorial && <MomentDetails moment={m} />}
                <div className="mt-auto flex gap-1.5 pt-3">
                  <button type="button" onClick={() => onPreview(m)} className={button("secondary", "sm")}>
                    <IconPlayFill className="h-3 w-3" />
                    Aperçu
                  </button>
                  <button
                    type="button"
                    disabled={added || conflict !== null}
                    onClick={() => onAdd(m)}
                    title={
                      conflict !== null
                        ? `Ce passage chevauche l'extrait ${conflict} : modifiez ou supprimez cet extrait pour l'ajouter.`
                        : undefined
                    }
                    className={button(added || conflict !== null ? "ghost" : "primary", "sm")}
                  >
                    {added ? <IconCheck className="h-3.5 w-3.5" /> : conflict === null && <IconPlus className="h-3.5 w-3.5" />}
                    {added ? "Ajouté" : conflict !== null ? `Chevauche l'extrait ${conflict}` : "Ajouter"}
                  </button>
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

/** Détail de la note : public, grille, pénalités, mesures, construction. */
function MomentDetails({ moment }: { moment: Moment }) {
  const e = moment.editorial!;
  const a = e.audience;
  const row = "flex items-baseline justify-between gap-3";
  return (
    <details className="mt-2 text-xs text-muted">
      <summary className="cursor-pointer select-none font-semibold text-fg underline-offset-4 hover:underline">
        Pourquoi cette note
      </summary>
      <div className="mt-2 space-y-2.5 leading-snug">
        {(a.interests.length > 0 || a.connivance) && (
          <div>
            <p className="font-semibold text-fg">Public visé</p>
            {a.interests.length > 0 && <p>Intérêts : {a.interests.join(", ")}</p>}
            {a.prerequisites && <p>Prérequis : {a.prerequisites}</p>}
            {a.motivation && <p>Attente : {a.motivation}</p>}
            {a.connivance && <p>Connivence : {a.connivance}</p>}
          </div>
        )}
        <div>
          <p className="font-semibold text-fg">Note</p>
          <ul className="tabular-nums">
            {CRITERIA.map((c) => (
              <li key={c.id} className={row}>
                <span>
                  {c.label}
                  {c.source === "ia" && <span className="text-subtle"> · estimé</span>}
                </span>
                <span>
                  {Math.round((e.scores[c.id] / 10) * c.weight)}/{c.weight}
                </span>
              </li>
            ))}
            {e.penalties.map((p) => (
              <li key={p.label} className={`${row} text-warning`}>
                <span>
                  {p.label}
                  <span className="text-subtle"> · {p.source === "mesure" ? "mesuré" : "estimé"}</span>
                </span>
                <span>−{p.points}</span>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <p className="font-semibold text-fg">Mesuré</p>
          <p>{e.measured.join(" · ")}</p>
        </div>
        {e.progression && (
          <div>
            <p className="font-semibold text-fg">Progression</p>
            <p>{e.progression}</p>
          </div>
        )}
        {e.cuts.length > 0 && (
          <div>
            <p className="font-semibold text-fg">Coupes suggérées</p>
            <ul>
              {e.cuts.map((c) => (
                <li key={`${c.start}-${c.end}`} className="tabular-nums">
                  {formatTime(c.start, false)} – {formatTime(c.end, false)} · {c.reason}
                </li>
              ))}
            </ul>
            <p className="mt-0.5 text-subtle">À retirer à la main pour l&apos;instant.</p>
          </div>
        )}
      </div>
    </details>
  );
}
