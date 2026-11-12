/**
 * Transcription d'une vidéo : son extrait dans le navigateur, tranche par tranche,
 * puis envoyé à la fonction serveur « transcribe » (Groq Whisper).
 * Seul le son compressé quitte l'ordinateur ; la vidéo, jamais.
 */
import { abortableSleep } from "../async";
import { OFFER_LIMIT_CODES, OfferLimitError } from "../offer";
import { extractAudioChunks } from "../video/extract-audio";
import { LoudnessMeter, type Loudness } from "../video/loudness";
import { aiConfigured, functionHeaders, functionUrl, sessionExpiredMessage } from "./config";
import { detectLanguage, mergeChunks, type ChunkResult, type Transcript } from "./transcript";
import { t } from "../../i18n";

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
 * Mesure seulement le volume sonore (sans rien envoyer, sans crédit) : pour les transcriptions
 * enregistrées avant la mesure du volume, quand la vidéo n'a pas de parole et que les moments
 * forts doivent être choisis au son.
 */
export async function measureLoudness(
  file: File,
  options: { onProgress?: (p: number) => void; signal?: AbortSignal } = {},
): Promise<Loudness> {
  const meter = new LoudnessMeter();
  await extractAudioChunks(file, { signal: options.signal, meter, onProgress: options.onProgress });
  return meter.envelope();
}

export async function transcribeFile(
  file: File,
  options: { onProgress?: (p: TranscriptionProgress) => void; signal?: AbortSignal } = {},
): Promise<Transcript> {
  const { onProgress, signal } = options;
  if (!aiConfigured) throw new TranscriptionError(t.errors.transcriptionNotConfigured);

  onProgress?.({ step: "audio", progress: 0 });
  const meter = new LoudnessMeter();
  const chunks = await extractAudioChunks(file, {
    signal,
    meter,
    onProgress: (progress) => onProgress?.({ step: "audio", progress }),
  });

  const results: ChunkResult[] = [];
  for (const [i, chunk] of chunks.entries()) {
    onProgress?.({ step: "transcription", progress: i / chunks.length, chunk: i + 1, chunks: chunks.length });
    const id = `${file.name}|${file.size}|${file.lastModified}|${chunk.start}|${chunk.end}`;
    const meta = { videoSeconds: chunks[chunks.length - 1].end, chunkSeconds: chunk.end - chunk.start };
    const r = doneChunks.get(id) ?? (await sendChunk(chunk.blob, `tranche-${i}.${chunk.extension}`, meta, signal));
    doneChunks.set(id, r);
    results.push({ start: chunk.start, end: chunk.end, ...r });
  }
  for (const chunk of chunks) doneChunks.delete(`${file.name}|${file.size}|${file.lastModified}|${chunk.start}|${chunk.end}`);
  onProgress?.({ step: "transcription", progress: 1, chunk: chunks.length, chunks: chunks.length });

  return {
    version: 1,
    language: detectLanguage(results),
    words: mergeChunks(results),
    loudness: meter.envelope(),
    model: "whisper-large-v3-turbo",
    createdAt: Date.now(),
  };
}
