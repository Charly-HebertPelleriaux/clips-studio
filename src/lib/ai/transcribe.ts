/**
 * Transcription d'une vidéo : son extrait dans le navigateur, tranche par tranche,
 * puis envoyé à la fonction serveur « transcribe » (Groq Whisper).
 * Seul le son compressé quitte l'appareil ; la vidéo, jamais.
 */
import { abortableSleep } from "../async";
import { OFFER_LIMIT_CODES, OfferLimitError } from "../offer";
import { extractAudioChunks, type AudioChunk } from "../video/extract-audio";
import { LoudnessMeter, teeSinks, type Loudness } from "../video/loudness";
import { createSoundCollector } from "../audio/sound-classifier";
import type { SoundTrack } from "../audio/sound-events";
import { aiConfigured, functionHeaders, functionUrl, sessionExpiredMessage } from "./config";
import { chunkPrompt, detectLanguage, mergeChunks, type ChunkResult, type Transcript } from "./transcript";
import { t } from "../../i18n";
import type { AnalysisRange } from "./focus";

export class TranscriptionError extends Error {}

export type TranscriptionProgress =
  | { step: "audio"; progress: number }
  | { step: "transcription"; progress: number; chunk: number; chunks: number };

/** Attente maximale acceptée quand le service demande de patienter (quota par minute). */
const MAX_RETRY_WAIT_SECONDS = 25;
/** Pannes passagères (connexion coupée, service surchargé) : nouvel essai après ces délais. */
const RETRY_DELAYS_MS = [2000, 5000];
const TRANSIENT_STATUS = new Set([500, 502, 503, 504]);

/**
 * Tranches déjà transcrites pendant cette visite : si la transcription échoue en route
 * (coupure Internet), la relancer ne renvoie pas les tranches déjà faites (quota économisé).
 */
const doneChunks = new Map<string, Omit<ChunkResult, "start" | "end">>();

const wait = (ms: number, signal?: AbortSignal) =>
  abortableSleep(ms, signal, () => new TranscriptionError(t.errors.transcriptionCancelled));

interface ChunkMeta {
  /** Durée de la vidéo et de la tranche : le serveur vérifie l'offre et les crédits restants. */
  videoSeconds: number;
  chunkSeconds: number;
  /** Fin de la tranche précédente (contexte pour Whisper) ; vide pour la première. */
  prompt?: string;
}

async function sendChunk(
  blob: Blob,
  name: string,
  meta: ChunkMeta,
  signal?: AbortSignal,
  attempt = 0,
): Promise<Omit<ChunkResult, "start" | "end">> {
  const body = new FormData();
  body.append("file", blob, name);
  body.append("videoSeconds", String(Math.round(meta.videoSeconds)));
  body.append("chunkSeconds", String(Math.round(meta.chunkSeconds)));
  if (meta.prompt) body.append("prompt", meta.prompt);
  let res: Response;
  try {
    res = await fetch(functionUrl("transcribe"), { method: "POST", headers: await functionHeaders(), body, signal });
  } catch {
    if (signal?.aborted) throw new TranscriptionError(t.errors.transcriptionCancelled);
    if (attempt < RETRY_DELAYS_MS.length) {
      await wait(RETRY_DELAYS_MS[attempt], signal);
      return sendChunk(blob, name, meta, signal, attempt + 1);
    }
    throw new TranscriptionError(
      t.errors.transcriptionOffline,
    );
  }
  if (TRANSIENT_STATUS.has(res.status) && attempt < RETRY_DELAYS_MS.length) {
    await wait(RETRY_DELAYS_MS[attempt], signal);
    return sendChunk(blob, name, meta, signal, attempt + 1);
  }
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    code?: string;
    retryAfter?: string | null;
    language?: string | null;
    words?: ChunkResult["words"];
    segments?: ChunkResult["segments"];
  };
  if (res.status === 401) throw new TranscriptionError(sessionExpiredMessage());
  // Offre : crédits du mois épuisés (402) ou vidéo trop longue (403) : message du serveur, sans nouvel essai.
  if ((res.status === 402 || res.status === 403) && data.code && data.error) {
    throw OFFER_LIMIT_CODES.has(data.code) ? new OfferLimitError(data.error) : new TranscriptionError(data.error);
  }
  if (res.status === 429 && data.code === "daily-limit" && data.error) throw new TranscriptionError(data.error);
  if (res.status === 429) {
    const seconds = Number(data.retryAfter ?? 20);
    if (attempt < 2 && seconds <= MAX_RETRY_WAIT_SECONDS) {
      await wait((seconds + 1) * 1000, signal);
      return sendChunk(blob, name, meta, signal, attempt + 1);
    }
    throw new TranscriptionError(
      t.errors.transcriptionQuota,
    );
  }
  if (TRANSIENT_STATUS.has(res.status)) {
    throw new TranscriptionError(
      t.errors.transcriptionDown,
    );
  }
  if (!res.ok) throw new TranscriptionError(data.error ?? t.errors.transcriptionFailed(res.status));
  return { language: data.language ?? null, words: data.words ?? [], segments: data.segments ?? [] };
}

/**
 * Mesure seulement le volume sonore et, si possible, reconnaît les sons (sans rien envoyer, sans
 * crédit) : pour les transcriptions enregistrées avant ces mesures. `sounds: false` : volume seul.
 */
export async function measureAudio(
  file: File,
  options: { onProgress?: (p: number) => void; signal?: AbortSignal; sounds?: boolean; range?: AnalysisRange | null } = {},
): Promise<{ loudness: Loudness; sounds: SoundTrack | null }> {
  const meter = new LoudnessMeter();
  const collector = options.sounds === false ? null : createSoundCollector();
  try {
    await extractAudioChunks(file, { signal: options.signal, meter: teeSinks(meter, collector), onProgress: options.onProgress, range: options.range });
  } catch (error) {
    collector?.cancel();
    throw error;
  }
  const sounds = collector ? await collector.finish() : null;
  return { loudness: meter.envelope(), sounds };
}

/** Volume sonore seul (voir measureAudio). */
export async function measureLoudness(
  file: File,
  options: { onProgress?: (p: number) => void; signal?: AbortSignal; range?: AnalysisRange | null } = {},
): Promise<Loudness> {
  return (await measureAudio(file, { ...options, sounds: false })).loudness;
}

export async function transcribeFile(
  file: File,
  options: {
    onProgress?: (p: TranscriptionProgress) => void;
    signal?: AbortSignal;
    /** Extraction du son (remplaçable dans les tests). */
    extract?: typeof extractAudioChunks;
    /** Partie de la vidéo à transcrire (absente : toute la vidéo) ; seules ses minutes sont décomptées. */
    range?: AnalysisRange | null;
  } = {},
): Promise<Transcript> {
  const { onProgress, signal } = options;
  const extract = options.extract ?? extractAudioChunks;
  if (!aiConfigured) throw new TranscriptionError(t.errors.transcriptionNotConfigured);

  onProgress?.({ step: "audio", progress: 0 });
  const meter = new LoudnessMeter();
  // Reconnaissance des sons pendant la même extraction (dans le navigateur, à côté de la page) ;
  // indisponible : la transcription continue exactement comme avant.
  const collector = createSoundCollector();
  const idOf = (c: AudioChunk) => `${file.name}|${file.size}|${file.lastModified}|${c.start}|${c.end}`;

  // Envoi à la file : chaque tranche part dès qu'elle est extraite, pendant que la suivante
  // s'extrait (avant : toutes les tranches étaient extraites, puis envoyées une par une).
  // Les envois restent un par un, dans l'ordre (mêmes limites de fréquence chez Groq).
  const results: ChunkResult[] = [];
  let sent = 0;
  let count = 0;
  let extracted = false;
  let failure: { error: unknown } | null = null;
  // Un envoi en échec arrête l'extraction (inutile d'extraire la suite).
  const stopExtraction = new AbortController();
  const onAbort = () => stopExtraction.abort();
  if (signal?.aborted) stopExtraction.abort();
  else signal?.addEventListener("abort", onAbort, { once: true });

  const report = () => {
    if (extracted && count > 0) {
      onProgress?.({ step: "transcription", progress: sent / count, chunk: Math.min(sent + 1, count), chunks: count });
    }
  };
  let queue: Promise<void> = Promise.resolve();
  const enqueue = (chunk: AudioChunk, info: { duration: number; count: number }) => {
    count = info.count;
    queue = queue.then(async () => {
      if (failure) return;
      try {
        const id = idOf(chunk);
        const prev = results[chunk.index - 1];
        const prompt = prev ? chunkPrompt(prev, chunk.start) : "";
        const meta = { videoSeconds: info.duration, chunkSeconds: chunk.end - chunk.start, prompt };
        const r = doneChunks.get(id) ?? (await sendChunk(chunk.blob, `tranche-${chunk.index}.${chunk.extension}`, meta, signal));
        doneChunks.set(id, r);
        results[chunk.index] = { start: chunk.start, end: chunk.end, ...r };
        sent++;
        report();
      } catch (error) {
        failure ??= { error };
        stopExtraction.abort();
      }
    });
  };

  let chunks: AudioChunk[];
  try {
    chunks = await extract(file, {
      signal: stopExtraction.signal,
      meter: teeSinks(meter, collector),
      onProgress: (progress) => onProgress?.({ step: "audio", progress }),
      onChunk: enqueue,
      range: options.range,
    });
  } catch (error) {
    // Extraction arrêtée par un envoi en échec : c'est l'erreur de l'envoi qui compte.
    failure ??= { error };
    collector?.cancel();
    await queue;
    throw failure.error;
  } finally {
    signal?.removeEventListener("abort", onAbort);
  }
  extracted = true;
  count = chunks.length;
  report();
  // Le classement des sons se termine pendant les derniers envois (il ne les retarde pas).
  const soundsDone = collector ? collector.finish().catch(() => null) : Promise.resolve(null);
  await queue;
  if (failure) {
    collector?.cancel();
    throw (failure as { error: unknown }).error;
  }
  const sounds = await soundsDone;
  for (const chunk of chunks) doneChunks.delete(idOf(chunk));
  onProgress?.({ step: "transcription", progress: 1, chunk: chunks.length, chunks: chunks.length });

  return {
    version: 1,
    language: detectLanguage(results),
    words: mergeChunks(results),
    loudness: meter.envelope(),
    ...(sounds ? { sounds } : {}),
    ...(options.range ? { range: options.range } : {}),
    model: "whisper-large-v3-turbo",
    createdAt: Date.now(),
  };
}
