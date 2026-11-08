"use client";

/**
 * Transcription de la vidéo ouverte, partagée par les pages (elle continue si l'on change de page).
 * Au changement de vidéo : on regarde d'abord si ce navigateur l'a déjà transcrite.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { aiConfigured } from "@/lib/ai/config";
import { transcribeFile, TranscriptionError, type TranscriptionProgress } from "@/lib/ai/transcribe";
import { buildCues, type Transcript } from "@/lib/ai/transcript";
import type { SubtitleCue } from "@/lib/edit-plan";
import { loadTranscript, saveTranscript, transcriptKey } from "@/lib/storage/transcripts";
import { useProject } from "./project";

export type TranscriptState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "running"; progress: TranscriptionProgress }
  | { status: "done"; transcript: Transcript; cues: SubtitleCue[] }
  | { status: "error"; message: string };

interface TranscriptContextValue {
  state: TranscriptState;
  /** Le service de transcription est-il configuré ? */
  available: boolean;
  start: () => void;
  cancel: () => void;
}

const TranscriptContext = createContext<TranscriptContextValue | null>(null);

function done(transcript: Transcript): TranscriptState {
  return { status: "done", transcript, cues: buildCues(transcript.words) };
}

export function TranscriptProvider({ children }: { children: ReactNode }) {
  const { state: project } = useProject();
  const source = project.source;
  const [state, setState] = useState<TranscriptState>({ status: "idle" });
  const controller = useRef<AbortController | null>(null);
  const key = source ? transcriptKey(source.file, source.info.duration) : null;

  // Nouvelle vidéo : on arrête la transcription en cours et on cherche une transcription déjà faite.
  useEffect(() => {
    controller.current?.abort();
    controller.current = null;
    if (!key) {
      setState({ status: "idle" });
      return;
    }
    let cancelled = false;
    setState({ status: "loading" });
    loadTranscript(key).then((t) => {
      if (!cancelled) setState(t ? done(t) : { status: "idle" });
    });
    return () => {
      cancelled = true;
    };
  }, [key]);

  const start = useCallback(() => {
    if (!source || !key || controller.current) return;
    const ctrl = new AbortController();
    controller.current = ctrl;
    setState({ status: "running", progress: { step: "audio", progress: 0 } });
    // La progression arrive des dizaines de fois par seconde : on ne redessine qu'à chaque pour-cent,
    // sinon l'affichage ralentit l'extraction du son.
    let last = "";
    transcribeFile(source.file, {
      signal: ctrl.signal,
      onProgress: (progress) => {
        const mark = `${progress.step}:${Math.floor(progress.progress * 100)}:${"chunk" in progress ? progress.chunk : 0}`;
        if (ctrl.signal.aborted || mark === last) return;
        last = mark;
        setState({ status: "running", progress });
      },
    })
      .then(async (transcript) => {
        if (ctrl.signal.aborted) return;
        await saveTranscript(key, transcript);
        setState(done(transcript));
      })
      .catch((e) => {
        if (ctrl.signal.aborted) return;
        console.error(e);
        setState({
          status: "error",
          message: e instanceof TranscriptionError || e instanceof Error ? e.message : "La transcription a échoué.",
        });
      })
      .finally(() => {
        if (controller.current === ctrl) controller.current = null;
      });
  }, [source, key]);

  const cancel = useCallback(() => {
    controller.current?.abort();
    controller.current = null;
    setState({ status: "idle" });
  }, []);

  useEffect(() => () => controller.current?.abort(), []);

  const value = useMemo(() => ({ state, available: aiConfigured, start, cancel }), [state, start, cancel]);
  return <TranscriptContext.Provider value={value}>{children}</TranscriptContext.Provider>;
}

export function useTranscript(): TranscriptContextValue {
  const ctx = useContext(TranscriptContext);
  if (!ctx) throw new Error("useTranscript doit être utilisé dans <TranscriptProvider>.");
  return ctx;
}
