"use client";

import { useEffect, useState } from "react";
import { button, fieldLabel } from "@/components/ui/button";
import ProgressBar from "@/components/ui/ProgressBar";
import { IconAlert } from "@/components/ui/icons";
import Segmented from "@/components/ui/Segmented";
import { cuesInRange } from "@/lib/ai/transcript";
import { KARAOKE_DEFAULT_COLOR, validHexColor, type Clip, type Subtitles } from "@/lib/edit-plan";
import SignInPrompt from "@/components/auth/SignInPrompt";
import OffersLink from "@/components/ui/OffersLink";
import { karaokeAllowed, karaokeLockedMessage } from "@/lib/offer";
import { useAuth } from "@/state/auth";
import { usePreferences } from "@/state/preferences";
import { useTranscript } from "@/state/transcript";
import SubtitleTextEditor from "./SubtitleTextEditor";
import KaraokeColorPicker from "@/components/ui/KaraokeColorPicker";
import { t } from "@/i18n";

type Choice = "none" | Subtitles["style"];

/**
 * Sous-titres du clip : transcription de la vidéo (une seule fois par vidéo), choix du style
 * (aucun, classique, karaoké avec sa couleur, viral), position (glissée dans l'aperçu, comme l'accroche). Seul le son est envoyé au service de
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
  const { preferences, setPreference } = usePreferences();
  const [requested, setRequested] = useState(false);
  /** Karaoké et viral : toutes les offres (il faut un compte). */
  const animated = karaokeAllowed(offer);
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
    if ((choice === "karaoke" || choice === "viral") && !animated) {
      setLockedHint(true);
      return;
    }
    setLockedHint(false);
    // Changer de style garde la position choisie à la souris, le texte corrigé à la main et la
    // couleur du karaoké.
    const current = clip.subtitles;
    const highlight = validHexColor(preferences.karaokeColor);
    onChange({
      subtitles:
        choice === "none"
          ? undefined
          : current
            ? { ...current, style: choice }
            : {
                style: choice,
                cues: cuesInRange(state.cues, clip.start, clip.end),
                ...(highlight && highlight !== KARAOKE_DEFAULT_COLOR ? { highlight } : {}),
              },
    });
  };

  /** Couleur du mot prononcé : pour ce clip, et retenue pour les prochains. */
  const chooseColor = (value: string) => {
    const color = validHexColor(value);
    if (!color || !clip.subtitles) return;
    onChange({ subtitles: { ...clip.subtitles, highlight: color } });
    setPreference("karaokeColor", color);
  };
  const highlight = validHexColor(clip.subtitles?.highlight) ?? KARAOKE_DEFAULT_COLOR;

  let body;
  if (!available) {
    body = <p className="text-[13px] text-subtle">{t.subtitles.unavailable}</p>;
  } else if (account !== "signed-in") {
    body = (
      <SignInPrompt
        text={t.moments.accountRequired}
        reason={t.subtitles.signIn}
      />
    );
  } else if (!hasAudio) {
    body = <p className="text-[13px] text-subtle">{t.moments.noAudio}</p>;
  } else if (state.status === "loading") {
    body = <p className="text-[13px] text-subtle">{t.common.loading}</p>;
  } else if (state.status === "running") {
    const p = state.progress;
    const pct = Math.round((p.step === "audio" ? p.progress * 0.3 : 0.3 + p.progress * 0.7) * 100);
    const label =
      p.step === "audio"
        ? t.subtitles.extracting
        : p.chunks > 1
          ? t.subtitles.part(p.chunk, p.chunks)
          : t.moments.transcribing;
    body = (
      <div aria-live="polite">
        <div className="flex items-center justify-between gap-3 text-[13px] text-muted">
          <span>{label}</span>
          <span className="tabular-nums text-subtle">{pct} %</span>
        </div>
        <ProgressBar className="mt-1.5" value={pct / 100} />
        <button type="button" onClick={cancel} className={button("ghost", "sm", "mt-2 -ml-3")}>
          {t.common.cancel}
        </button>
      </div>
    );
  } else if (state.status === "done") {
    body = (
      <>
        <Segmented<Choice>
          label={t.subtitles.style}
          columns={2}
          options={(["none", "classic", "karaoke", "viral"] as const).map((value) => ({
            value,
            label: t.subtitles[value],
            hint: (value === "karaoke" || value === "viral") && !animated ? t.subtitles.premium : t.subtitles.hints[value],
          }))}
          value={clip.subtitles?.style ?? "none"}
          onChange={choose}
        />
        {!animated && lockedHint && (
          <p role="status" className="mt-2 text-xs text-muted">
            {karaokeLockedMessage()} <OffersLink />
          </p>
        )}
        {clip.subtitles?.style === "karaoke" && (
          <div className="mt-3">
            <p id="karaoke-color" className="mb-1.5 text-xs font-medium text-muted">
              {t.subtitles.highlight}
            </p>
            <KaraokeColorPicker value={highlight} onChange={chooseColor} labelledBy="karaoke-color" />
          </div>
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
        {clip.subtitles?.place && (
          <button
            type="button"
            onClick={() => {
              if (!clip.subtitles) return;
              const { place: _place, ...rest } = clip.subtitles;
              void _place;
              onChange({ subtitles: rest });
            }}
            className="mt-2 rounded text-xs font-semibold text-muted underline-offset-2 transition-colors hover:text-fg hover:underline"
          >
            {t.studio.replaceAuto}
          </button>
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
          {state.status === "error" ? t.results.retry : t.subtitles.generate}
        </button>
      </>
    );
  }

  return (
    <div>
      <p className={`mb-2 ${fieldLabel}`}>{t.subtitles.title}</p>
      {body}
    </div>
  );
}
