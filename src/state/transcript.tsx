"use client";

/**
 * Transcription et meilleurs moments de la vidéo ouverte, partagés par les pages
 * (ils continuent si l'on change de page) et gardés dans ce navigateur.
 * Au changement de vidéo : on regarde d'abord si ce travail a déjà été fait.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { aiConfigured } from "@/lib/ai/config";
import { findMoments, MOMENT_LENGTHS, type Moment, type MomentLengthKey, type VideoInsight } from "@/lib/ai/moments";
import { transcribeFile, type TranscriptionProgress } from "@/lib/ai/transcribe";
import { buildCues, type Transcript } from "@/lib/ai/transcript";
import type { SubtitleCue } from "@/lib/edit-plan";
import { loadTranscript, loadValue, saveTranscript, saveValue, transcriptKey } from "@/lib/storage/transcripts";
import { separateMoments } from "@/lib/journey";
import { OfferLimitError, transcriptionBlocker } from "@/lib/offer";
import { useAuth } from "./auth";
import { useProject } from "./project";

export type TranscriptState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "running"; progress: TranscriptionProgress }
  | { status: "done"; transcript: Transcript; cues: SubtitleCue[] }
  /** offer : refus lié à l'offre (crédits, durée) ; l'écran propose alors « Voir les offres ». */
  | { status: "error"; message: string; offer: boolean };

export type AnalysisState =
  | { status: "idle" }
  | { status: "running"; step: "transcription" | "analysis" }
  | { status: "done"; moments: Moment[]; length: MomentLengthKey; createdAt: number; video?: VideoInsight | null }
  | { status: "error"; message: string; offer: boolean };

interface SavedMoments {
  moments: Moment[];
  length: MomentLengthKey;
  createdAt: number;
  /** Ce que l'IA a compris de la vidéo (absent des analyses plus anciennes). */
  video?: VideoInsight | null;
}

interface TranscriptContextValue {
  state: TranscriptState;
  analysis: AnalysisState;
  /** Les services d'IA sont-ils configurés ? */
  available: boolean;
  /** La vidéo ouverte a-t-elle du son ? Sans son : ni sous-titres, ni moments forts. */
  hasAudio: boolean;
  /** Les résultats déjà enregistrés pour cette vidéo ont été cherchés (évite de relancer une analyse). */
  ready: boolean;
  start: () => void;
  cancel: () => void;
  findBestMoments: (length: MomentLengthKey) => void;
  cancelAnalysis: () => void;
}

const TranscriptContext = createContext<TranscriptContextValue | null>(null);

function done(transcript: Transcript): TranscriptState {
  return { status: "done", transcript, cues: buildCues(transcript.words) };
}

const message = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

export function TranscriptProvider({ children }: { children: ReactNode }) {
  const { state: project } = useProject();
  const { refreshOffer } = useAuth();
  const source = project.source;
  const [state, setState] = useState<TranscriptState>({ status: "idle" });
  const [analysis, setAnalysis] = useState<AnalysisState>({ status: "idle" });
  const stateRef = useRef(state);
  stateRef.current = state;
  const controller = useRef<AbortController | null>(null);
  /** Transcription en cours, partagée entre « sous-titres » et « meilleurs moments ». */
  const running = useRef<Promise<Transcript | null> | null>(null);
  const analysisController = useRef<AbortController | null>(null);
  /** Raison du dernier échec de transcription, reprise par l'analyse des moments forts. */
  const lastError = useRef<{ message: string; offer: boolean } | null>(null);
  const key = source ? transcriptKey(source.file, source.info.duration) : null;
  /** Vidéo dont les résultats enregistrés ont été cherchés. */
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const hasAudio = Boolean(source?.info.hasAudio);

  // Nouvelle vidéo : on arrête le travail en cours et on cherche ce qui a déjà été fait.
  useEffect(() => {
    controller.current?.abort();
    analysisController.current?.abort();
    controller.current = null;
    analysisController.current = null;
    running.current = null;
    setAnalysis({ status: "idle" });
    setLoadedKey(null);
    if (!key) {
      setState({ status: "idle" });
      return;
    }
    let cancelled = false;
    setState({ status: "loading" });
    Promise.all([loadTranscript(key), loadValue<SavedMoments>(`${key}|moments`)]).then(([t, saved]) => {
      if (cancelled) return;
      setState(t ? done(t) : { status: "idle" });
      // Analyses enregistrées avant le correctif : passages qui se chevauchent séparés.
      if (saved) {
        const min = (MOMENT_LENGTHS[saved.length] ?? MOMENT_LENGTHS.medium).min * 0.6;
        setAnalysis({ status: "done", ...saved, moments: separateMoments(saved.moments, min) });
      }
      setLoadedKey(key);
    });
    return () => {
      cancelled = true;
    };
  }, [key]);

  /** Lance la transcription (ou rejoint celle en cours) ; renvoie null si annulée ou en échec. */
  const transcribe = useCallback((): Promise<Transcript | null> => {
    const current = stateRef.current;
    if (current.status === "done") return Promise.resolve(current.transcript);
    if (running.current) return running.current;
    if (!source || !key) return Promise.resolve(null);

    const ctrl = new AbortController();
    controller.current = ctrl;
    lastError.current = null;
    setState({ status: "running", progress: { step: "audio", progress: 0 } });
    // La progression arrive des dizaines de fois par seconde : on ne redessine qu'à chaque pour-cent,
    // sinon l'affichage ralentit l'extraction du son.
    let last = "";
    const videoSeconds = source.info.duration;
    // Crédits du mois et durée maximale de l'offre : vérifiés avant d'extraire le son.
    const job = refreshOffer()
      .then((offer) => {
        const blocker = offer ? transcriptionBlocker(offer, videoSeconds) : null;
        if (blocker) throw new OfferLimitError(blocker);
      })
      .then(() => transcribeFile(source.file, {
      signal: ctrl.signal,
      onProgress: (progress) => {
        const mark = `${progress.step}:${Math.floor(progress.progress * 100)}:${"chunk" in progress ? progress.chunk : 0}`;
        if (ctrl.signal.aborted || mark === last) return;
        last = mark;
        setState({ status: "running", progress });
      },
    }))
      .then(async (transcript) => {
        if (ctrl.signal.aborted) return null;
        void refreshOffer(); // compteur de crédits à jour
        await saveTranscript(key, transcript);
        setState(done(transcript));
        return transcript;
      })
      .catch((e) => {
        if (ctrl.signal.aborted) return null;
        console.error(e);
        lastError.current = { message: message(e, "La transcription a échoué."), offer: e instanceof OfferLimitError };
        setState({ status: "error", ...lastError.current });
        return null;
      })
      .finally(() => {
        if (controller.current === ctrl) controller.current = null;
        running.current = null;
      });
    running.current = job;
    return job;
  }, [source, key, refreshOffer]);

  const start = useCallback(() => {
    void transcribe();
  }, [transcribe]);

  const cancel = useCallback(() => {
    controller.current?.abort();
    controller.current = null;
    running.current = null;
    setState({ status: "idle" });
  }, []);

  const findBestMoments = useCallback(
    (length: MomentLengthKey) => {
      if (!source || !key || analysisController.current) return;
      const ctrl = new AbortController();
      analysisController.current = ctrl;
      (async () => {
        setAnalysis({ status: "running", step: "transcription" });
        const transcript = await transcribe();
        if (ctrl.signal.aborted) return;
        if (!transcript) {
          setAnalysis({
            status: "error",
            message: `La transcription n'a pas abouti : impossible d'analyser la vidéo.${lastError.current ? ` ${lastError.current.message}` : ""}`,
            offer: lastError.current?.offer ?? false,
          });
          return;
        }
        setAnalysis({ status: "running", step: "analysis" });
        const { moments, video } = await findMoments(transcript.words, {
          duration: source.info.duration,
          language: transcript.language,
          length: MOMENT_LENGTHS[length],
          loudness: transcript.loudness,
          signal: ctrl.signal,
        });
        if (ctrl.signal.aborted) return;
        const saved: SavedMoments = { moments, length, createdAt: Date.now(), video };
        await saveValue(`${key}|moments`, saved);
        setAnalysis({ status: "done", ...saved });
      })()
        .catch((e) => {
          if (ctrl.signal.aborted) return;
          console.error(e);
          setAnalysis({ status: "error", message: message(e, "L'analyse a échoué."), offer: e instanceof OfferLimitError });
        })
        .finally(() => {
          if (analysisController.current === ctrl) analysisController.current = null;
        });
    },
    [source, key, transcribe],
  );

  const cancelAnalysis = useCallback(() => {
    analysisController.current?.abort();
    analysisController.current = null;
    setAnalysis({ status: "idle" });
  }, []);

  useEffect(
    () => () => {
      controller.current?.abort();
      analysisController.current?.abort();
    },
    [],
  );

  const ready = key !== null && loadedKey === key;
  const value = useMemo(
    () => ({ state, analysis, available: aiConfigured, hasAudio, ready, start, cancel, findBestMoments, cancelAnalysis }),
    [state, analysis, hasAudio, ready, start, cancel, findBestMoments, cancelAnalysis],
  );
  return <TranscriptContext.Provider value={value}>{children}</TranscriptContext.Provider>;
}

export function useTranscript(): TranscriptContextValue {
  const ctx = useContext(TranscriptContext);
  if (!ctx) throw new Error("useTranscript doit être utilisé dans <TranscriptProvider>.");
  return ctx;
}
