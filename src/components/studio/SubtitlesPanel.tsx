"use client";

import { useEffect, useState } from "react";
import { button, fieldLabel } from "@/components/ui/button";
import { IconAlert } from "@/components/ui/icons";
import Segmented from "@/components/ui/Segmented";
import { cuesInRange } from "@/lib/ai/transcript";
import type { Clip, Subtitles } from "@/lib/edit-plan";
import { LANGUAGES } from "@/lib/languages";
import SignInPrompt from "@/components/auth/SignInPrompt";
import { useAuth } from "@/state/auth";
import { useTranscript } from "@/state/transcript";

type Choice = "none" | Subtitles["style"];

/**
 * Sous-titres de l'extrait : transcription de la vidéo (une seule fois par vidéo),
 * puis choix du style. Seul le son est envoyé au service de transcription.
 */
export default function SubtitlesPanel({ clip, onChange }: { clip: Clip; onChange: (patch: Partial<Clip>) => void }) {
  const { state, available, hasAudio, start, cancel } = useTranscript();
  const { status: account } = useAuth();
  const [requested, setRequested] = useState(false);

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
    onChange({
      subtitles: choice === "none" ? undefined : { style: choice, cues: cuesInRange(state.cues, clip.start, clip.end) },
    });
  };

  let body;
  if (!available) {
    body = <p className="text-[13px] text-subtle">Sous-titres indisponibles : le service de transcription n&apos;est pas configuré.</p>;
  } else if (account !== "signed-in") {
    body = (
      <SignInPrompt
        text="Sous-titres automatiques : réservés aux comptes (gratuits)."
        reason="Connectez-vous (gratuit) pour générer les sous-titres."
      />
    );
  } else if (!hasAudio) {
    body = <p className="text-[13px] text-subtle">Cette vidéo n&apos;a pas de son : pas de sous-titres possibles.</p>;
  } else if (state.status === "loading") {
    body = <p className="text-[13px] text-subtle">Recherche d&apos;une transcription déjà faite…</p>;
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
        <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-raised">
          <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${pct}%` }} />
        </div>
        <button type="button" onClick={cancel} className={button("ghost", "sm", "mt-2 -ml-3")}>
          Annuler
        </button>
      </div>
    );
  } else if (state.status === "done") {
    const lang = state.transcript.language ? LANGUAGES[state.transcript.language].label.toLowerCase() : "autre langue";
    body = (
      <>
        <Segmented<Choice>
          label="Style des sous-titres"
          options={[
            { value: "none", label: "Aucun" },
            { value: "classic", label: "Classique" },
            { value: "karaoke", label: "Karaoké" },
          ]}
          value={clip.subtitles?.style ?? "none"}
          onChange={choose}
        />
        <p className="mt-1.5 text-xs text-subtle">
          Langue détectée : {lang} · {state.transcript.words.length} mots transcrits
        </p>
      </>
    );
  } else {
    body = (
      <>
        <p className="text-[13px] leading-snug text-muted">
          Transcription automatique, en français ou en anglais. Seul le son est envoyé ; il n&apos;est pas conservé.
        </p>
        {state.status === "error" && (
          <p role="alert" className="mt-2 flex items-start gap-2 text-[13px] text-danger">
            <IconAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {state.message}
          </p>
        )}
        <button
          type="button"
          onClick={() => {
            setRequested(true);
            start();
          }}
          className={button("secondary", "sm", "mt-2.5")}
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
