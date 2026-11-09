"use client";

import { useState } from "react";
import { button } from "@/components/ui/button";
import { IconAlert, IconCheck, IconPlayFill, IconPlus, IconSparkle, IconSpinner } from "@/components/ui/icons";
import Segmented from "@/components/ui/Segmented";
import type { Moment, MomentLengthKey } from "@/lib/ai/moments";
import { formatTime } from "@/lib/time";
import SignInPrompt from "@/components/auth/SignInPrompt";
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
 * Moments forts proposés par l'IA : note sur 100, raison du choix, accroche.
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
    <p className="text-[13px] text-subtle">
      Cette vidéo n&apos;a pas de son : l&apos;IA a besoin des paroles pour trouver les moments forts.
    </p>
  ) : (
    <div className="animate-fade-in">
      <p className="text-[13px] leading-snug text-muted">
        L&apos;IA lit la transcription de la vidéo et propose les passages les plus prometteurs, avec une note, la
        raison du choix et une accroche.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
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
      <p className="mt-2 text-xs text-subtle">
        {offer &&
          (offer.momentsPerAnalysis === 1
            ? "Offre Gratuite : le meilleur moment de la vidéo (3 avec Premium). "
            : `Offre ${offer.planName} : jusqu'à ${offer.momentsPerAnalysis} moments par analyse. `)}
        Seul le son est envoyé pour la transcription, puis le texte est analysé. La vidéo ne quitte pas votre
        ordinateur.
      </p>
    </div>
  );

  const signedIn = account === "signed-in";
  let body;
  if (!signedIn) {
    body = (
      <SignInPrompt
        text="L'IA propose les passages les plus prometteurs de la vidéo : réservé aux comptes (gratuits)."
        reason="Connectez-vous (gratuit) pour trouver les meilleurs moments de vos vidéos."
      />
    );
  } else if (analysis.status === "running") {
    body = (
      <div className="flex flex-wrap items-center gap-3 text-[13px] text-muted" aria-live="polite">
        <IconSpinner className="h-4 w-4 text-accent" />
        {analysis.step === "transcription" ? "Transcription de la vidéo…" : "Recherche des meilleurs moments…"}
        <button type="button" onClick={cancelAnalysis} className={button("ghost", "sm")}>
          Annuler
        </button>
      </div>
    );
  } else if (analysis.status === "done" && !choosing) {
    body =
      analysis.moments.length === 0 ? (
        <p className="text-[13px] text-muted">
          Aucun passage assez fort n&apos;a été trouvé.{" "}
          <button type="button" onClick={() => setChoosing(true)} className="font-semibold text-fg underline underline-offset-4">
            Essayer une autre durée
          </button>
        </p>
      ) : (
        <ol className="grid gap-2 sm:grid-cols-2">
          {analysis.moments.map((m) => {
            const added = isAdded(m);
            const conflict = conflictOf(m);
            return (
              <li key={`${m.start}-${m.end}`} className="flex flex-col rounded-xl border border-line bg-raised/30 p-3 animate-fade-in">
                <div className="flex items-start gap-2.5">
                  <span
                    title="Potentiel estimé sur 100"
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
                {m.reason && <p className="mt-2 text-[13px] leading-snug text-muted">{m.reason}</p>}
                {m.hook && <p className="mt-1.5 text-[13px] leading-snug text-fg">« {m.hook} »</p>}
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
      );
  } else {
    body = (
      <>
        {launcher}
        {analysis.status === "error" && (
          <p role="alert" className="mt-3 flex items-start gap-2 text-[13px] text-danger">
            <IconAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {analysis.message}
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
