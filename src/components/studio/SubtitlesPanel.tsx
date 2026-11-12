"use client";

import { useEffect, useState } from "react";
import { button, fieldLabel } from "@/components/ui/button";
import ProgressBar from "@/components/ui/ProgressBar";
import { IconAlert } from "@/components/ui/icons";
import Segmented from "@/components/ui/Segmented";
import { cuesInRange } from "@/lib/ai/transcript";
import type { Clip, Subtitles } from "@/lib/edit-plan";
import SignInPrompt from "@/components/auth/SignInPrompt";
import OffersLink from "@/components/ui/OffersLink";
import { KARAOKE_LOCKED, karaokeAllowed } from "@/lib/offer";
import { useAuth } from "@/state/auth";
import { useTranscript } from "@/state/transcript";
import SubtitleTextEditor from "./SubtitleTextEditor";

type Choice = "none" | Subtitles["style"];

/**
 * Sous-titres du clip : transcription de la vidéo (une seule fois par vidéo), choix du style,
 * position (glissée dans l'aperçu, comme l'accroche). Seul le son est envoyé au service de
 * transcription.
 */
export default function SubtitlesPanel({
  clip,
  time,
  onChange,
  onSeek,
}: {
  clip: Clip;
  time: number;
  onChange: (patch: Partial<Clip>) => void;
  onSeek: (time: number) => void;
}) {
  const { state, available, hasAudio, start, cancel } = useTranscript();
  const { status: account, offer } = useAuth();
  const [requested, setRequested] = useState(false);
  /** Karaoké : offre Premium (ou compte développeur) uniquement. */
  const karaoke = karaokeAllowed(offer);
  const [lockedHint, setLockedHint] = useState(false);

  // Transcription demandée depuis cet extrait : on y active les sous-titres dès qu'elle est prête.
  useEffect(() => {
    if (!requested || state.status !== "done") return;
    setRequested(false);
    if (!clip.subtitles) {
      onChange({ subtitles: { style: "classic", cues: cuesInRange(state.cues, clip.start, clip.end) } });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requested, state.status]);

  const choose = (choice: Choice) => {
    if (state.status !== "done") return;
    if (choice === "karaoke" && !karaoke) {
      setLockedHint(true);
      return;
    }
    setLockedHint(false);
    // Changer de style garde la position choisie à la souris et le texte corrigé à la main.
    const current = clip.subtitles;
    onChange({
      subtitles:
        choice === "none"
          ? undefined
          : current
            ? { ...current, style: choice }
            : { style: choice, cues: cuesInRange(state.cues, clip.start, clip.end) },
    });
  };

  let body;
  if (!available) {
    body = <p className="text-[13px] text-subtle">Sous-titres indisponibles.</p>;
  } else if (account !== "signed-in") {
    body = (
      <SignInPrompt
        text="Compte requis."
        reason="Connectez-vous pour les sous-titres."
      />
    );
  } else if (!hasAudio) {
    body = <p className="text-[13px] text-subtle">Vidéo sans son.</p>;
  } else if (state.status === "loading") {
    body = <p className="text-[13px] text-subtle">Chargement…</p>;
  } else if (state.status === "running") {
    const p = state.progress;
    const pct = Math.round((p.step === "audio" ? p.progress * 0.3 : 0.3 + p.progress * 0.7) * 100);
    const label =
      p.step === "audio"
        ? "Extraction du son…"
        : p.chunks > 1
          ? `Transcription, partie ${p.chunk} sur ${p.chunks}…`
          : "Transcription…";
    body = (
      <div aria-live="polite">
        <div className="flex items-center justify-between gap-3 text-[13px] text-muted">
          <span>{label}</span>
          <span className="tabular-nums text-subtle">{pct} %</span>
        </div>
        <ProgressBar className="mt-1.5" value={pct / 100} />
        <button type="button" onClick={cancel} className={button("ghost", "sm", "mt-2 -ml-3")}>
          Annuler
        </button>
      </div>
    );
  } else if (state.status === "done") {
    body = (
      <>
        <Segmented<Choice>
          label="Style des sous-titres"
          options={[
            { value: "none", label: "Aucun" },
            { value: "classic", label: "Classique" },
            { value: "karaoke", label: karaoke ? "Karaoké" : "Karaoké · Premium" },
          ]}
          value={clip.subtitles?.style ?? "none"}
          onChange={choose}
        />
        {!karaoke && lockedHint && (
          <p role="status" className="mt-2 text-xs text-muted">
            {KARAOKE_LOCKED} <OffersLink />
          </p>
        )}
        {clip.subtitles && (
          <SubtitleTextEditor
            cues={clip.subtitles.cues}
            original={cuesInRange(state.cues, clip.start, clip.end)}
            clipStart={clip.start}
            time={time}
            onChange={(cues) => clip.subtitles && onChange({ subtitles: { ...clip.subtitles, cues } })}
            onSeek={onSeek}
          />
        )}
        {clip.subtitles && (
          <p className="mt-2 text-xs leading-snug text-subtle">
            {clip.subtitles.place ? (
              <>
                Déplacés à la souris.{" "}
                <button
                  type="button"
                  onClick={() => clip.subtitles && onChange({ subtitles: { style: clip.subtitles.style, cues: clip.subtitles.cues } })}
                  className="rounded font-semibold text-muted underline-offset-2 transition-colors hover:text-fg hover:underline"
                >
                  Replacer automatiquement
                </button>
              </>
            ) : (
              "Glissez-les dans l'aperçu pour les déplacer, avec des repères d'alignement (mettez en pause pendant qu'un sous-titre est affiché)."
            )}
          </p>
        )}
      </>
    );
  } else {
    body = (
      <>
        {state.status === "error" && (
          <p role="alert" className="mt-2 flex items-start gap-2 text-[13px] text-danger">
            <IconAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              {state.message}
              {state.offer && (
                <>
                  {" "}
                  <OffersLink />
                </>
              )}
            </span>
          </p>
        )}
        <button
          type="button"
          onClick={() => {
            setRequested(true);
            start();
          }}
          className={button("secondary", "sm", state.status === "error" ? "mt-2.5" : "")}
        >
          {state.status === "error" ? "Réessayer" : "Générer les sous-titres"}
        </button>
      </>
    );
  }

  return (
    <div>
      <p className={`mb-2 ${fieldLabel}`}>Sous-titres</p>
      {body}
    </div>
  );
}
