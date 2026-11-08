/**
 * Transcription d'une vidéo : son extrait dans le navigateur, tranche par tranche,
 * puis envoyé à la fonction serveur « transcribe » (Groq Whisper).
 * Seul le son compressé quitte l'ordinateur ; la vidéo, jamais.
 */
import { extractAudioChunks } from "../video/extract-audio";
import { aiConfigured, functionHeaders, functionUrl } from "./config";
import { detectLanguage, mergeChunks, type ChunkResult, type Transcript } from "./transcript";

export class TranscriptionError extends Error {}

export type TranscriptionProgress =
  | { step: "audio"; progress: number }
  | { step: "transcription"; progress: number; chunk: number; chunks: number };

/** Attente maximale acceptée quand le service demande de patienter (quota par minute). */
const MAX_RETRY_WAIT_SECONDS = 25;

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new TranscriptionError("Transcription annulée."));
    });
  });

async function sendChunk(blob: Blob, name: string, signal?: AbortSignal, attempt = 0): Promise<Omit<ChunkResult, "start" | "end">> {
  const body = new FormData();
  body.append("file", blob, name);
  let res: Response;
  try {
    res = await fetch(functionUrl("transcribe"), { method: "POST", headers: functionHeaders(), body, signal });
  } catch {
    if (signal?.aborted) throw new TranscriptionError("Transcription annulée.");
    throw new TranscriptionError("Connexion impossible au service de transcription. Vérifiez votre connexion Internet.");
  }
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    retryAfter?: string | null;
    language?: string | null;
    words?: ChunkResult["words"];
    segments?: ChunkResult["segments"];
  };
  if (res.status === 429) {
    const seconds = Number(data.retryAfter ?? 20);
    if (attempt < 2 && seconds <= MAX_RETRY_WAIT_SECONDS) {
      await wait((seconds + 1) * 1000, signal);
      return sendChunk(blob, name, signal, attempt + 1);
    }
    throw new TranscriptionError(
      "Le quota gratuit de transcription est atteint pour le moment. Réessayez un peu plus tard.",
    );
  }
  if (!res.ok) throw new TranscriptionError(data.error ?? `La transcription a échoué (${res.status}).`);
  return { language: data.language ?? null, words: data.words ?? [], segments: data.segments ?? [] };
}

export async function transcribeFile(
  file: File,
  options: { onProgress?: (p: TranscriptionProgress) => void; signal?: AbortSignal } = {},
): Promise<Transcript> {
  const { onProgress, signal } = options;
  if (!aiConfigured) throw new TranscriptionError("Le service de transcription n'est pas configuré.");

  onProgress?.({ step: "audio", progress: 0 });
  const chunks = await extractAudioChunks(file, {
    signal,
    onProgress: (progress) => onProgress?.({ step: "audio", progress }),
  });

  const results: ChunkResult[] = [];
  for (const [i, chunk] of chunks.entries()) {
    onProgress?.({ step: "transcription", progress: i / chunks.length, chunk: i + 1, chunks: chunks.length });
    const r = await sendChunk(chunk.blob, `tranche-${i}.${chunk.extension}`, signal);
    results.push({ start: chunk.start, end: chunk.end, ...r });
  }
  onProgress?.({ step: "transcription", progress: 1, chunk: chunks.length, chunks: chunks.length });

  return {
    version: 1,
    language: detectLanguage(results),
    words: mergeChunks(results),
    model: "whisper-large-v3-turbo",
    createdAt: Date.now(),
  };
}
