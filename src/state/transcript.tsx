"use client";

/**
 * Transcription et meilleurs moments de la vidéo ouverte, partagés par les pages
 * (ils continuent si l'on change de page) et gardés dans ce navigateur.
 * Au changement de vidéo : on regarde d'abord si ce travail a déjà été fait.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { aiConfigured } from "@/lib/ai/config";
import { analysisFocus, analysisRange, analysisSpeaker, cleanRange, focusPriority, rangeCovers, sameRange, type AnalysisRange } from "@/lib/ai/focus";
import type { TranscriptWord } from "@/lib/ai/transcript";
import { candidatePayload, findMoments, momentCount, reactionPlan, type Moment, type VideoInsight } from "@/lib/ai/moments";
import { rankWithVisual, validVisual, type VisualTrack } from "@/lib/ai/visual";
import { runVisualAnalysis, soundCandidates, VisualError, type VisualStatus } from "@/lib/ai/visual-analysis";
import { readPreferences } from "@/lib/preferences";
import { validReactions } from "@/lib/ai/reactions";
import { fitLength, soundMoments } from "@/lib/ai/sound-moments";
import { measureAudio, measureLoudness, transcribeFile, type TranscriptionProgress } from "@/lib/ai/transcribe";
import { soundFilesPresent } from "@/lib/audio/sound-classifier";
import { detectReactions, reactionFilesPresent } from "@/lib/video/reaction-detection";
import { buildCues, dropHallucinatedWords, hasSpeech, type Transcript } from "@/lib/ai/transcript";
import type { SubtitleCue } from "@/lib/edit-plan";
import { learnedWeights } from "@/lib/cloud-performances";
import { aiHintsKey, aiHintsOf, clipSecondsOf } from "@/lib/preferences";
import { useEditingPreferences } from "./useEditingPreferences";
import { loadTranscript, loadValue, pruneCache, saveTranscript, saveValue, transcriptKey } from "@/lib/storage/transcripts";
import { fitMoments } from "@/lib/journey";
import { remainingTime } from "@/lib/time";
import { analysisModels, type LevelModel } from "@/lib/ai/level";
import { analysisBlocker, OfferLimitError, remainingVisual, transcriptionBlocker, visualAllowed, visualTier, type Offer } from "@/lib/offer";
import { useAuth } from "./auth";
import { useProject } from "./project";
import { t } from "@/i18n";

export type TranscriptState =
  | { status: "idle" }
  | { status: "loading" }
  /** left : temps restant estimé de l'étape en cours (s), null tant qu'on ne le connaît pas. */
  | { status: "running"; progress: TranscriptionProgress; left?: number | null }
  | { status: "done"; transcript: Transcript; cues: SubtitleCue[] }
  /** offer : refus lié à l'offre (crédits, durée) ; l'écran propose alors « Voir les offres ». */
  | { status: "error"; message: string; offer: boolean };

export type AnalysisState =
  | { status: "idle" }
  | { status: "running"; step: "transcription" | "visual" | "analysis" }
  | {
      status: "done";
      moments: Moment[];
      createdAt: number;
      video?: VideoInsight | null;
      /** Sur quoi reposent les moments : la parole (IA) ou, sans parole exploitable, le son. */
      basis?: MomentBasis;
      /** Consigne demandée avant l'analyse (absente : aucune). */
      focus?: string;
      /** Consigne réellement prise en compte par l'IA (null : pas utilisée). */
      focusApplied?: string | null;
      /** Analyse visuelle (Pro, Ultra, avec l'accord de l'utilisateur) ; absente : pas demandée. */
      visual?: VisualStatus;
      /** Indications des Préférences › IA utilisées (aiHintsKey ; absente : aucune). */
      hints?: string;
      /** Partie de la vidéo analysée (absente : toute la vidéo). */
      range?: AnalysisRange;
    }
  | { status: "error"; message: string; offer: boolean };

export type MomentBasis = "speech" | "sound";

interface SavedMoments {
  moments: Moment[];
  /** Durée choisie par les anciennes versions (« short », « medium »…) : plus utilisée. */
  length?: string;
  createdAt: number;
  /** Ce que l'IA a compris de la vidéo (absent des analyses plus anciennes). */
  video?: VideoInsight | null;
  basis?: MomentBasis;
  /** Consigne demandée (nettoyée) : une autre consigne demande une nouvelle analyse. */
  focus?: string;
  /** Consigne réellement prise en compte par l'IA. */
  focusApplied?: string | null;
  /** Analyse visuelle : utilisée, impossible, ou quota du mois atteint (absent : pas demandée). */
  visual?: VisualStatus;
  /** Indications des Préférences › IA envoyées (aiHintsKey ; absente : aucune, analyse comme avant). */
  hints?: string;
  /** Partie de la vidéo analysée (absente : toute la vidéo) : une autre partie demande une nouvelle analyse. */
  range?: AnalysisRange;
}

/** Modèles de cette analyse : bouton « Réflexion », ramené selon l'offre et l'accord pour les images. */
function modelsFor(offer: Offer | null) {
  const p = readPreferences();
  return analysisModels(p.analysisLevel, offer, p.visualAnalysis);
}

/**
 * Analyse visuelle (« Analyse approfondie ») à faire pour cette analyse ? Comprise dans l'offre (Pro, Ultra)
 * ET accord de l'utilisateur (sans accord explicite, aucune image n'est envoyée). « quota » : plus
 * d'analyse visuelle ce mois-ci.
 */
function visualWanted(offer: Offer | null, vision: LevelModel | null): "yes" | "no" | "quota" {
  if (!offer || !vision || !visualAllowed(offer)) return "no";
  return remainingVisual(offer) > 0 ? "yes" : "quota";
}

/**
 * Moments sans l'IA du texte : d'après l'intensité du son et les sons reconnus (vidéo sans parole,
 * ou aucun passage retenu dans le texte). Gratuit et local.
 */
function localMoments(transcript: Transcript, duration: number, length: { min: number; max: number }): Moment[] {
  return soundMoments(transcript.loudness, duration, fitLength(length, duration), momentCount(duration), transcript.sounds);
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
  /** Détection des meilleurs moments (durée des clips : Préférences › IA, 15 à 45 s par défaut). */
  findBestMoments: () => void;
  /**
   * Les Préférences › IA (rythme, formats, ton) ont changé depuis l'analyse de cette vidéo : elle
   * n'est jamais relancée seule (une analyse compte dans le quota) ; Résultats propose de la relancer.
   */
  hintsChanged: boolean;
  cancelAnalysis: () => void;
}

const TranscriptContext = createContext<TranscriptContextValue | null>(null);

function done(transcript: Transcript): TranscriptState {
  return { status: "done", transcript, cues: buildCues(transcript.words) };
}

/** Transcription enregistrée avant le filtre des phrases inventées : nettoyée à la lecture. */
function cleaned(t: Transcript): Transcript {
  const words = dropHallucinatedWords(t.words);
  return words === t.words ? t : { ...t, words };
}

/** Mots de la partie analysée (toute la vidéo : tous). */
const wordsIn = (words: TranscriptWord[], range: AnalysisRange | null) =>
  range ? words.filter((w) => w.end > range.start && w.start < range.end) : words;
/** Passages choisis au son, gardés dans la partie analysée. */
const momentsIn = (moments: Moment[], range: AnalysisRange | null) =>
  range ? moments.filter((m) => m.start >= range.start - 1 && m.end <= range.end + 1) : moments;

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
  /** Consigne donnée à l'import de cette vidéo (vide : aucune). */
  const focus = analysisFocus(source?.file);
  /** Partie choisie à l'import (null : toute la vidéo ; undefined : vidéo rouverte, rien de choisi). */
  const imported = analysisRange(source?.file);
  const wanted = imported === undefined ? undefined : cleanRange(imported, source?.info.duration ?? 0);
  const rangeId = wanted === undefined ? "?" : wanted ? `${wanted.start}-${wanted.end}` : "";
  /** Partie de la vidéo transcrite et analysée pour la vidéo ouverte (null : toute la vidéo). */
  const rangeRef = useRef<AnalysisRange | null>(null);
  /** Vidéo dont les résultats enregistrés ont été cherchés. */
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const hasAudio = Boolean(source?.info.hasAudio);
  /**
   * Préférences de la vidéo (générales, puis ses propres réglages) : durée des clips (obligatoire,
   * Préférences › IA). Lues au moment de l'analyse (référence : pas de nouvelle analyse au changement).
   */
  const editing = useEditingPreferences();
  const editingRef = useRef(editing);
  editingRef.current = editing;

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
    const duration = source?.info.duration ?? 0;
    Promise.all([loadTranscript(key), loadValue<SavedMoments>(`${key}|moments`)]).then(([raw, stored]) => {
      if (cancelled) return;
      // Résultats déjà enregistrés : réutilisés pour une vidéo rouverte, ou importée avec la même
      // consigne (aucune = aucune). Sinon nouvelle analyse (la transcription, elle, est réutilisée).
      const saved =
        stored && (focus === undefined || (stored.focus ?? "") === focus) && (wanted === undefined || sameRange(stored.range, wanted)) ? stored : null;
      // Transcription gardée : reprise si elle couvre la partie demandée (une transcription de toute
      // la vidéo sert pour n'importe quelle partie, sans nouveau décompte).
      const usable = raw && (wanted === undefined || rangeCovers(raw.range, wanted)) ? raw : null;
      rangeRef.current = wanted !== undefined ? wanted : (saved?.range ?? usable?.range ?? null);
      const t = usable ? cleaned(usable) : null;
      if (t && usable && t !== usable) void saveTranscript(key, t);
      setState(t ? done(t) : { status: "idle" });
      if (saved?.moments.length) {
        // Analyses enregistrées (y compris avec une autre durée de clip) : passages ramenés à
        // 15–45 s et séparés, sans nouvel appel à l'IA.
        setAnalysis({ status: "done", ...saved, moments: fitMoments(saved.moments, duration, t?.words, clipSecondsOf(editingRef.current), focusPriority) });
      } else if (saved && t) {
        // Ancienne analyse sans aucun passage (vidéo sans parole, ou trop courte) : passages
        // choisis au son, sans nouvel appel à l'IA ; sinon l'analyse pourra être relancée.
        const length = clipSecondsOf(editingRef.current);
        const moments = fitMoments(momentsIn(localMoments(t, duration, length), rangeRef.current), duration, t.words, length);
        if (moments.length) {
          const fixed: SavedMoments = { moments, createdAt: Date.now(), video: null, basis: "sound" };
          void saveValue(`${key}|moments`, fixed);
          setAnalysis({ status: "done", ...fixed });
        }
      }
      setLoadedKey(key);
    });
    return () => {
      cancelled = true;
    };
    // La durée fait partie de la clé : on ne relit qu'au changement de vidéo (ou de consigne,
    // quand la même vidéo est réimportée avec une autre demande).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, focus, rangeId]);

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
    let stepName = "";
    let stepStart = 0;
    const range = rangeRef.current;
    // Seule la partie choisie est transcrite et décomptée.
    const videoSeconds = range ? range.end - range.start : source.info.duration;
    // Crédits du mois et durée maximale de l'offre : vérifiés avant d'extraire le son.
    const job = refreshOffer()
      .then((offer) => {
        const blocker = offer ? transcriptionBlocker(offer, videoSeconds) : null;
        if (blocker) throw new OfferLimitError(blocker);
      })
      .then(() => transcribeFile(source.file, {
      signal: ctrl.signal,
      range,
      onProgress: (progress) => {
        const mark = `${progress.step}:${Math.floor(progress.progress * 100)}:${"chunk" in progress ? progress.chunk : 0}`;
        if (ctrl.signal.aborted || mark === last) return;
        last = mark;
        if (progress.step !== stepName) {
          stepName = progress.step;
          stepStart = Date.now();
        }
        setState({ status: "running", progress, left: remainingTime((Date.now() - stepStart) / 1000, progress.progress) });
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
        lastError.current = { message: message(e, t.errors.transcriptionFailedShort), offer: e instanceof OfferLimitError };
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
    () => {
      if (!source || !key || analysisController.current) return;
      const ctrl = new AbortController();
      analysisController.current = ctrl;
      (async () => {
        setAnalysis({ status: "running", step: "transcription" });
        // Vidéos analysées ce mois-ci : vérifié AVANT la transcription (sinon des minutes d'IA
        // seraient dépensées pour une analyse que le serveur refuserait ensuite).
        const offer = await refreshOffer();
        if (ctrl.signal.aborted) return;
        const blocked = offer ? analysisBlocker(offer) : null;
        if (blocked) {
          setAnalysis({ status: "error", message: blocked, offer: true });
          return;
        }
        let transcript = await transcribe();
        if (ctrl.signal.aborted) return;
        if (!transcript) {
          setAnalysis({
            status: "error",
            message: t.errors.transcriptionThenAnalysis(lastError.current?.message ?? ""),
            offer: lastError.current?.offer ?? false,
          });
          return;
        }
        setAnalysis({ status: "running", step: "analysis" });
        // Transcription enregistrée avant la reconnaissance des sons (rires, applaudissements…) :
        // sons reconnus maintenant, une seule fois (dans le navigateur, gratuit), si c'est possible ici.
        // En cas d'échec, l'analyse continue comme avant.
        if (!transcript.sounds && (await soundFilesPresent())) {
          if (ctrl.signal.aborted) return;
          try {
            const measured = await measureAudio(source.file, { signal: ctrl.signal, range: transcript.range ?? null });
            if (ctrl.signal.aborted) return;
            if (measured.sounds || !transcript.loudness) {
              transcript = {
                ...transcript,
                loudness: transcript.loudness ?? measured.loudness,
                ...(measured.sounds ? { sounds: measured.sounds } : {}),
              };
              await saveTranscript(key, transcript);
              setState(done(transcript));
            }
          } catch (e) {
            if (ctrl.signal.aborted) return;
            console.warn("Reconnaissance des sons impossible pour cette vidéo :", e);
          }
        }
        const duration = source.info.duration;
        // Partie analysée : ses mots seulement ; nombre de clips et durée des clips selon sa longueur.
        const range = rangeRef.current;
        const span = range ? range.end - range.start : duration;
        const words = wordsIn(transcript.words, range);
        // Durée des clips choisie (Préférences › IA, obligatoire ; 15–45 s par défaut). Vidéo plus
        // courte que la durée demandée : clips aussi longs que la vidéo le permet.
        const length = clipSecondsOf(editingRef.current);
        const fitted = fitLength(length, span);
        // Réactions visibles (sourire, rire, surprise…) sur les passages candidats seulement :
        // une seule fois par vidéo (gardées avec la transcription), dans le navigateur, gratuit.
        // Une piste abîmée est refaite ; en cas d'échec ou sans les fichiers, l'analyse continue comme avant.
        if (transcript.reactions && !validReactions(transcript.reactions)) transcript = { ...transcript, reactions: undefined };
        if (!transcript.reactions && hasSpeech(words, span) && (await reactionFilesPresent())) {
          if (ctrl.signal.aborted) return;
          try {
            const plan = reactionPlan(words, fitted, span, transcript.loudness, transcript.sounds);
            if (plan.total > 0) {
              const reactions = await detectReactions(source.file, plan, { signal: ctrl.signal });
              if (ctrl.signal.aborted) return;
              transcript = { ...transcript, reactions };
              await saveTranscript(key, transcript);
              setState(done(transcript));
            }
          } catch (e) {
            if (ctrl.signal.aborted) return;
            console.warn("Repérage des réactions visibles impossible pour cette vidéo :", e);
          }
        }
        let moments: Moment[] = [];
        let video: VideoInsight | null = null;
        let basis: MomentBasis = "speech";
        let focusApplied: string | null = null;
        // Consigne lue au moment de l'analyse (elle accompagne le fichier importé).
        const focus = analysisFocus(source.file);
        // Indications des Préférences › IA (même appel ; vides : demande identique à avant).
        const hints = aiHintsOf(editingRef.current);
        const hintsKey = aiHintsKey(hints);

        // Analyse visuelle (Pro, Ultra, avec l'accord de l'utilisateur) : quelques images des
        // meilleurs passages candidats, une seule fois par analyse. Les passages déjà vus pour
        // cette vidéo sont réutilisés sans nouvel envoi. En cas d'échec : analyse comme avant.
        const models = modelsFor(offer);
        const wanted = visualWanted(offer, models.vision);
        const visionDeep = models.vision === "flash";
        // (« as » : ces deux valeurs sont modifiées par seeCandidates, que TypeScript ne suit pas.)
        let visual = undefined as VisualTrack | undefined;
        let visualStatus = (wanted === "quota" ? "quota" : undefined) as VisualStatus | undefined;
        // Lectures Flash gardées à part : passer à Flash refait l'analyse visuelle au lieu de relire Flash-Lite.
        const visualKey = `${key}|visual${visionDeep ? "|flash" : ""}`;
        const seeCandidates = async (candidates: { id: string; start: number; end: number; signals?: string }[]) => {
          if (wanted !== "yes" || !offer || visualStatus || candidates.length === 0) return;
          setAnalysis({ status: "running", step: "visual" });
          try {
            const stored = await loadValue<VisualTrack>(visualKey);
            const run = await runVisualAnalysis({
              file: source.file,
              candidates,
              words,
              duration,
              language: transcript.language,
              tier: visualTier(offer),
              deep: visionDeep,
              sounds: transcript.sounds,
              reactions: transcript.reactions,
              cached: validVisual(stored) ? stored : null,
              signal: ctrl.signal,
            });
            if (run.track) {
              visual = run.track;
              if (run.fresh) await saveValue(visualKey, run.track);
            }
            visualStatus = "used";
            if (run.fresh) void refreshOffer(); // compteur d'analyses visuelles à jour
          } catch (e) {
            if (ctrl.signal.aborted) return;
            console.warn("Analyse visuelle impossible pour cette vidéo :", e);
            visualStatus = e instanceof VisualError && (e.code === "quota" || e.code === "plan") ? "quota" : "failed";
          }
          setAnalysis({ status: "running", step: "analysis" });
        };
        // Sans parole exploitable (jeu sans commentaire, musique…), l'IA du texte n'a rien à lire :
        // pas d'appel (ni de crédit consommé), on passe directement à la sélection au son.
        if (hasSpeech(words, span)) {
          // Mêmes candidats que ceux que l'analyse éditoriale recevra (calcul identique, local).
          await seeCandidates(
            candidatePayload(words, fitted, momentCount(span, fitted), transcript.loudness, transcript.sounds, transcript.reactions),
          );
          if (ctrl.signal.aborted) return;
          // Préférences › IA « Noter selon vos résultats » : grille standard si l'étude n'a rien de prouvé.
          const weights = editingRef.current.learnFromResults ? await learnedWeights() : null;
          if (ctrl.signal.aborted) return;
          ({ moments, video, focus: focusApplied } = await findMoments(words, {
            duration: span,
            ...(range ? { offset: range.start } : {}),
            language: transcript.language,
            length: fitted,
            loudness: transcript.loudness,
            sounds: transcript.sounds,
            reactions: transcript.reactions,
            signal: ctrl.signal,
            focus,
            speaker: analysisSpeaker(source.file),
            deep: models.text === "flash",
            // Interrupteur « Analyse approfondie » (même accord que l'analyse visuelle) : relecture avec recherche web.
            review: wanted !== "no",
            ...(Object.keys(hints).length ? { hints } : {}),
            ...(visual ? { visual } : {}),
            ...(weights ? { weights } : {}),
          }));
          if (ctrl.signal.aborted) return;
        }
        if (moments.length === 0) {
          // Transcription enregistrée avant la mesure du volume : on le mesure maintenant (local, gratuit).
          let measured = transcript;
          if (!transcript.loudness) {
            const loudness = await measureLoudness(source.file, { signal: ctrl.signal, range: transcript.range ?? null });
            if (ctrl.signal.aborted) return;
            measured = { ...transcript, loudness };
            await saveTranscript(key, measured);
            setState(done(measured));
          }
          moments = momentsIn(localMoments(measured, duration, length), range);
          basis = "sound";
          // Vidéo sans parole (jeu sans commentaire, sport, live muet) : l'analyse visuelle examine
          // deux fois plus de passages choisis au son, puis garde les meilleurs (le son reste la base).
          if (wanted === "yes" && !visualStatus) {
            const count = momentCount(span);
            const wider = momentsIn(soundMoments(measured.loudness, duration, fitted, count * 2, measured.sounds), range);
            await seeCandidates(soundCandidates(wider));
            if (ctrl.signal.aborted) return;
            if (visual && wider.length) moments = rankWithVisual(wider, visual, count);
          }
        }
        // Durée imposée : chaque passage est ramené à la durée choisie (fin de phrase si possible).
        moments = fitMoments(moments, duration, transcript.words, length, focusPriority);
        const saved: SavedMoments = {
          moments,
          createdAt: Date.now(),
          video,
          basis,
          // Sans consigne, rien de plus n'est enregistré (comme avant).
          ...(focus ? { focus, focusApplied } : {}),
          ...(visualStatus ? { visual: visualStatus } : {}),
          ...(basis === "speech" && hintsKey ? { hints: hintsKey } : {}),
          ...(range ? { range } : {}),
        };
        await saveValue(`${key}|moments`, saved);
        setAnalysis({ status: "done", ...saved });
        if (basis === "speech") void refreshOffer(); // compteur de vidéos analysées à jour
      })()
        .catch((e) => {
          if (ctrl.signal.aborted) return;
          console.error(e);
          setAnalysis({ status: "error", message: message(e, t.errors.analysisFailedShort), offer: e instanceof OfferLimitError });
        })
        .finally(() => {
          if (analysisController.current === ctrl) analysisController.current = null;
        });
    },
    [source, key, transcribe, refreshOffer],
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

  // L'analyse continue d'une page à l'autre du site, mais pas si l'onglet est fermé ou rechargé.
  const analysing = analysis.status === "running";
  useEffect(() => {
    if (!analysing) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [analysing]);

  // Nettoyage du cache du navigateur (montages périmés, valeurs trop anciennes), une fois par
  // visite, quand la page est au repos : il ne retarde ni l'affichage ni l'analyse.
  useEffect(() => {
    const run = () => void pruneCache();
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(run, { timeout: 30_000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(run, 10_000);
    return () => window.clearTimeout(id);
  }, []);

  const ready = key !== null && loadedKey === key;
  const currentHints = aiHintsKey(aiHintsOf(editing));
  const hintsChanged = analysis.status === "done" && analysis.basis !== "sound" && (analysis.hints ?? "") !== currentHints;
  const value = useMemo(
    () => ({ state, analysis, available: aiConfigured, hasAudio, ready, start, cancel, findBestMoments, cancelAnalysis, hintsChanged }),
    [state, analysis, hasAudio, ready, start, cancel, findBestMoments, cancelAnalysis, hintsChanged],
  );
  return <TranscriptContext.Provider value={value}>{children}</TranscriptContext.Provider>;
}

export function useTranscript(): TranscriptContextValue {
  const ctx = useContext(TranscriptContext);
  if (!ctx) throw new Error("useTranscript doit être utilisé dans <TranscriptProvider>.");
  return ctx;
}
