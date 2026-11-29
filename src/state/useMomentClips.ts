"use client";

/**
 * Passer d'un moment proposé par l'IA à un extrait du montage, en un geste.
 * Utilisé par la page Résultats (exporter, modifier, tout exporter) et par le panneau
 * « Moments forts » du studio (exporter, sélectionner). Règles (pures, testées) dans lib/journey.ts.
 */
import { useCallback, useMemo } from "react";
import type { Moment } from "@/lib/ai/moments";
import { overlapError, validateClip, type Clip, type Composition, type Tighten } from "@/lib/edit-plan";
import { clipFromMoment, momentAction } from "@/lib/journey";
import { brollAllowed, karaokeAllowed } from "@/lib/offer";
import { useAuth } from "./auth";
import { useProject } from "./project";
import { useTranscript } from "./transcript";
import { hookSeconds } from "@/lib/preferences";
import { useEditingPreferences } from "./useEditingPreferences";

export function useMomentClips() {
  const { state, addClip, select } = useProject();
  const { state: transcript } = useTranscript();
  const { offer } = useAuth();
  /** Préférences de montage de la vidéo ouverte (générales + réglages propres à cette vidéo). */
  const preferences = useEditingPreferences();
  /**
   * Sous-titres des nouveaux clips : style choisi dans les Paramètres ; karaoké et viral pour
   * toutes les offres, avec un compte (sinon classiques). Couleur du karaoké : la dernière choisie.
   */
  const animated = karaokeAllowed(offer);
  const style = animated ? preferences.subtitleStyle : "classic";
  const subtitleLook = useMemo(() => ({ style, highlight: preferences.karaokeColor }), [style, preferences.karaokeColor]);
  const removeSilences = preferences.removeSilences;
  const normalizeAudio = preferences.normalizeAudio;
  /** Bruits parasites réduits (Préférences › Audio). */
  const voiceCleanup = preferences.voiceCleanup;
  /** Réglages de départ des silences et hésitations (Paramètres › Montage : intensité). */
  const tightenSettings = useMemo(() => ({ mode: preferences.tightenMode }), [preferences.tightenMode]);
  /** Accroche des nouveaux clips : affichée ou non, sa durée, et les émojis (Préférences › IA). */
  const hookPrefs = useMemo(
    () => ({ enabled: preferences.hookEnabled, duration: hookSeconds(preferences.hookDuration), emojis: preferences.hookEmojis }),
    [preferences.hookEnabled, preferences.hookDuration, preferences.hookEmojis],
  );
  /** B-Roll automatiques demandés pour les nouveaux clips (option choisie, offre Pro ou Ultra). */
  const broll = preferences.brollAuto && brollAllowed(offer);
  /** Qualité de l'image améliorée d'emblée (Préférences › Contenu › Image). */
  const enhanceAuto = preferences.enhanceAuto;
  const withEnhance = useCallback((c: Clip): Clip => (enhanceAuto ? { ...c, enhance: { enabled: true, choice: "auto" } } : c), [enhanceAuto]);
  const aspect = state.defaultAspect;
  const cues = transcript.status === "done" ? transcript.cues : null;
  /** Mots et volume de la vidéo : suppression des hésitations et des silences. */
  const speech = useMemo(
    () => (transcript.status === "done" ? { words: transcript.transcript.words, loudness: transcript.transcript.loudness } : null),
    [transcript],
  );

  /** Ce que le clic ferait : rouvrir un extrait existant, celui qui occupe le passage, ou en créer un. */
  const actionFor = useCallback((m: Moment) => momentAction(m, state.clips), [state.clips]);

  /**
   * Extrait correspondant au moment, tel qu'il sera exporté : l'extrait existant (avec les
   * réglages faits dans le montage), sinon l'extrait prérempli qui serait créé (accroche,
   * sous-titres du style choisi, format 9:16 par défaut).
   */
  const clipFor = useCallback(
    (m: Moment): Clip => {
      const action = momentAction(m, state.clips);
      if (action.kind !== "create") return state.clips.find((c) => c.id === action.clipId)!;
      return withEnhance(clipFromMoment(m, aspect, cues, subtitleLook, speech, removeSilences, tightenSettings, normalizeAudio, hookPrefs, voiceCleanup));
    },
    [state.clips, aspect, cues, subtitleLook, speech, removeSilences, tightenSettings, normalizeAudio, hookPrefs, voiceCleanup, withEnhance],
  );

  /**
   * Garantit qu'un extrait existe pour ce moment et renvoie son identifiant (null si le passage
   * ne peut pas devenir un extrait). `select` : l'ouvrir dans le montage.
   */
  const ensureClip = useCallback(
    (m: Moment, options: { select?: boolean; composition?: Composition | null; tighten?: Tighten | null } = {}): string | null => {
      const action = momentAction(m, state.clips);
      if (action.kind !== "create") {
        if (options.select) select(action.clipId);
        return action.clipId;
      }
      const clip = withEnhance(clipFromMoment(m, aspect, cues, subtitleLook, speech, removeSilences, tightenSettings, normalizeAudio, hookPrefs, voiceCleanup));
      if (options.composition) clip.composition = options.composition;
      // Silences et hésitations déjà calculés (page Résultats) : repris tels quels.
      if (options.tighten && clip.tighten) clip.tighten = { ...options.tighten, enabled: clip.tighten.enabled };
      // B-Roll : calculés ensuite par useAutoBroll (jamais si l'option n'a pas été activée).
      if (broll) clip.broll = { status: "pending", slots: [] };
      const duration = state.source?.info.duration ?? 0;
      if (validateClip(clip, duration).length > 0 || overlapError(clip, state.clips)) return null;
      addClip(clip, { select: options.select });
      return clip.id;
    },
    [state.clips, state.source, aspect, cues, subtitleLook, speech, removeSilences, tightenSettings, normalizeAudio, hookPrefs, voiceCleanup, withEnhance, broll, addClip, select],
  );

  /**
   * Ouvre le moment dans le montage : l'extrait existant est sélectionné, sinon un nouvel extrait
   * prérempli (bornes, accroche, sous-titres karaoké) est créé et sélectionné. Aucune nouvelle analyse.
   */
  const openMoment = useCallback((m: Moment) => void ensureClip(m, { select: true }), [ensureClip]);

  return { actionFor, clipFor, ensureClip, openMoment };
}
