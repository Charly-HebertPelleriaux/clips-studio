/**
 * Extraction du son d'une vidéo, en tranches, pour la transcription (phase 4).
 * Chaque tranche est remise dès qu'elle est prête (option `onChunk`) : la transcription peut
 * envoyer la première pendant que les suivantes sont extraites.
 *
 * Le son est extrait dans le navigateur, en mono et compressé (Opus, sinon AAC) :
 * environ 2 Mo par tranche de 10 minutes, très en dessous des 25 Mo acceptés par envoi
 * par le service de transcription. Deux secondes se chevauchent entre tranches pour ne
 * pas couper un mot ; la transcription retirera le doublon.
 *
 * Au passage, le volume sonore peut être mesuré et les sons reconnus (option `meter`) pour le
 * moteur éditorial.
 */
import type { SampleSink } from "./loudness";
import { t } from "../../i18n";
import { repairAacTrack } from "./aac-config";

export class AudioExtractError extends Error {}

export interface AudioChunkPlan {
  index: number;
  /** Instants dans la vidéo source, en secondes. */
  start: number;
  end: number;
}

export interface AudioChunk extends AudioChunkPlan {
  blob: Blob;
  mimeType: string;
  extension: "webm" | "m4a";
}

export const AUDIO_CHUNK_SECONDS = 600;
export const AUDIO_OVERLAP_SECONDS = 2;
/** Une dernière tranche plus courte que ceci est rattachée à la précédente. */
const MIN_LAST_CHUNK_SECONDS = 30;

/** Découpe une durée en tranches qui se chevauchent légèrement (logique pure, testée). */
export function planAudioChunks(
  duration: number,
  chunkSeconds = AUDIO_CHUNK_SECONDS,
  overlapSeconds = AUDIO_OVERLAP_SECONDS,
): AudioChunkPlan[] {
  if (!(duration > 0) || !(chunkSeconds > 0)) return [];
  const plans: AudioChunkPlan[] = [];
  for (let start = 0; start < duration; start += chunkSeconds) {
    const remaining = duration - start;
    if (plans.length > 0 && remaining < MIN_LAST_CHUNK_SECONDS) {
      plans[plans.length - 1].end = duration;
      break;
    }
    plans.push({ index: plans.length, start, end: Math.min(duration, start + chunkSeconds + overlapSeconds) });
  }
  return plans;
}

export interface ExtractAudioOptions {
  chunkSeconds?: number;
  overlapSeconds?: number;
  onProgress?: (progress: number) => void;
  signal?: AbortSignal;
  /**
   * Reçoit les échantillons pendant l'extraction : mesure du volume (lib/video/loudness.ts) et,
   * si disponible, reconnaissance des sons (lib/audio/sound-classifier.ts).
   */
  meter?: SampleSink;
  /** Appelé dès qu'une tranche est prête (avec la durée de la vidéo et le nombre de tranches). */
  onChunk?: (chunk: AudioChunk, info: { duration: number; count: number }) => void;
}

/** Extrait le son de `file` en tranches compressées, prêtes à être envoyées à la transcription. */
export async function extractAudioChunks(file: File, options: ExtractAudioOptions = {}): Promise<AudioChunk[]> {
  const { onProgress, signal, meter, onChunk } = options;
  const m = await import("mediabunny");

  const input = new m.Input({ formats: m.ALL_FORMATS, source: new m.BlobSource(file) });
  try {
    const audioTrack = await input.getPrimaryAudioTrack();
    if (!audioTrack) throw new AudioExtractError(t.errors.noAudio);
    repairAacTrack(audioTrack);
    const duration = await input.computeDuration();

    // Opus (léger, 16 kHz suffisent pour la voix) ; sinon AAC, que tous les navigateurs savent produire.
    const opus16 = await m.canEncodeAudio("opus", { numberOfChannels: 1, sampleRate: 16000 });
    const opus48 = opus16 || (await m.canEncodeAudio("opus", { numberOfChannels: 1, sampleRate: 48000 }));
    const useOpus = opus16 || opus48;
    if (!useOpus && !(await m.canEncodeAudio("aac"))) {
      const { registerAacEncoder } = await import("@mediabunny/aac-encoder");
      registerAacEncoder();
    }

    const plans = planAudioChunks(duration, options.chunkSeconds, options.overlapSeconds);
    const chunks: AudioChunk[] = [];

    for (const plan of plans) {
      if (signal?.aborted) throw new AudioExtractError(t.errors.extractCancelled);
      const output = new m.Output({
        format: useOpus ? new m.WebMOutputFormat() : new m.Mp4OutputFormat(),
        target: new m.BufferTarget(),
      });
      // Volume : les échantillons (déjà ramenés en mono) sont mesurés puis transmis tels quels à l'encodeur.
      // Selon les cas, leurs instants partent de 0 ou du début de la tranche : on le vérifie au premier.
      let offset: number | null = null;
      const measure = meter
        ? (sample: import("mediabunny").AudioSample) => {
            try {
              offset ??= Math.abs(sample.timestamp - plan.start) < Math.abs(sample.timestamp) ? 0 : plan.start;
              const opts = { planeIndex: 0, format: "f32-planar" as const };
              const data = new Float32Array(sample.allocationSize(opts) / 4);
              sample.copyTo(data, opts);
              meter.add(offset + sample.timestamp, data, sample.sampleRate);
            } catch {
              /* mesure impossible pour cet échantillon : sans conséquence sur la transcription */
            }
            return sample;
          }
        : undefined;
      const conversion = await m.Conversion.init({
        input,
        output,
        trim: { start: plan.start, end: plan.end },
        video: { discard: true },
        audio: useOpus
          ? { codec: "opus", numberOfChannels: 1, sampleRate: opus16 ? 16000 : 48000, bitrate: 24_000, process: measure }
          : { codec: "aac", numberOfChannels: 1, sampleRate: 44100, bitrate: 32_000, process: measure },
      });
      if (!conversion.isValid) {
        const reasons = conversion.discardedTracks.map((d) => d.reason).join(", ");
        throw new AudioExtractError(t.errors.extractBrowser(reasons));
      }
      const abort = () => void conversion.cancel();
      signal?.addEventListener("abort", abort, { once: true });
      conversion.onProgress = (p) => onProgress?.((plan.index + p) / plans.length);
      try {
        await conversion.execute();
      } catch (error) {
        if (signal?.aborted) throw new AudioExtractError(t.errors.extractCancelled);
        throw error;
      } finally {
        signal?.removeEventListener("abort", abort);
      }
      const buffer = output.target.buffer;
      if (!buffer) throw new AudioExtractError(t.errors.extractEmpty);
      const mimeType = useOpus ? "audio/webm" : "audio/mp4";
      const chunk: AudioChunk = { ...plan, blob: new Blob([buffer], { type: mimeType }), mimeType, extension: useOpus ? "webm" : "m4a" };
      chunks.push(chunk);
      onChunk?.(chunk, { duration, count: plans.length });
    }
    onProgress?.(1);
    return chunks;
  } finally {
    // Libère le lecteur et ses décodeurs (les tranches de son sont déjà en mémoire).
    input.dispose();
  }
}
