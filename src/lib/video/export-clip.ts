/**
 * Moteur d'export : exécute un extrait du plan de montage dans le navigateur.
 *
 * Découpe (trim) → recadrage (crop) → redimensionnement → encodage H.264 + AAC → MP4.
 * Tout se passe sur la machine de l'utilisateur, grâce à WebCodecs (via Mediabunny).
 */
import { ASPECT_RATIOS, validateClip, type Clip, type Resolution } from "../edit-plan";
import { computeCrop, outputSize } from "./crop";

export class ExportError extends Error {}

export interface ExportResult {
  blob: Blob;
  fileName: string;
  width: number;
  height: number;
  /** Problèmes non bloquants (ex. : son impossible à encoder). */
  warnings: string[];
}

export interface ExportOptions {
  file: File;
  clip: Clip;
  clipNumber: number;
  resolution: Resolution;
  onProgress?: (progress: number) => void;
  signal?: AbortSignal;
}

let aacSetup: Promise<void> | null = null;

/** Certains navigateurs n'ont pas d'encodeur AAC : on charge alors celui de Mediabunny. */
function ensureAacEncoder(canEncodeAudio: (codec: "aac") => Promise<boolean>) {
  aacSetup ??= (async () => {
    if (!(await canEncodeAudio("aac"))) {
      const { registerAacEncoder } = await import("@mediabunny/aac-encoder");
      registerAacEncoder();
    }
  })();
  return aacSetup;
}

export function isExportSupported(): boolean {
  return typeof window !== "undefined" && "VideoEncoder" in window && "VideoDecoder" in window;
}

export async function exportClip(options: ExportOptions): Promise<ExportResult> {
  const { file, clip, clipNumber, resolution, onProgress, signal } = options;

  if (!isExportSupported()) {
    throw new ExportError(
      "Ce navigateur ne sait pas encoder de vidéo. Utilisez une version récente de Chrome ou Edge.",
    );
  }

  const m = await import("mediabunny");
  await ensureAacEncoder(m.canEncodeAudio);

  const input = new m.Input({ formats: m.ALL_FORMATS, source: new m.BlobSource(file) });
  const videoTrack = await input.getPrimaryVideoTrack();
  if (!videoTrack) throw new ExportError("Aucune piste vidéo dans ce fichier.");

  const [srcWidth, srcHeight, duration, audioTrack] = await Promise.all([
    videoTrack.getDisplayWidth(),
    videoTrack.getDisplayHeight(),
    input.computeDuration(),
    input.getPrimaryAudioTrack(),
  ]);

  const problems = validateClip(clip, duration);
  if (problems.length > 0) throw new ExportError(problems.join(" "));

  const crop = computeCrop(srcWidth, srcHeight, clip.aspect, clip.framing.x, clip.framing.y);
  const size = outputSize(clip.aspect, resolution);

  if (!(await m.canEncodeVideo("avc", { width: size.width, height: size.height }))) {
    throw new ExportError(
      `Votre navigateur ne peut pas encoder en H.264 à ${size.width} × ${size.height}. Essayez le 720p, ou Chrome / Edge à jour.`,
    );
  }

  const output = new m.Output({
    format: new m.Mp4OutputFormat(),
    target: new m.BufferTarget(),
  });

  const conversion = await m.Conversion.init({
    input,
    output,
    trim: { start: clip.start, end: clip.end },
    video: {
      crop,
      width: size.width,
      height: size.height,
      fit: "cover",
      codec: "avc",
      bitrate: m.QUALITY_HIGH,
      forceTranscode: true,
    },
    audio: {
      codec: "aac",
      bitrate: m.QUALITY_HIGH,
    },
  });

  const warnings: string[] = [];
  for (const discarded of conversion.discardedTracks) {
    if (discarded.track.type === "audio" && audioTrack) {
      warnings.push(`Le son n'a pas pu être exporté (${discarded.reason}). Le clip est muet.`);
    }
  }
  if (!conversion.isValid) {
    const reasons = conversion.discardedTracks.map((d) => d.reason).join(", ");
    throw new ExportError(`Export impossible avec ce navigateur (${reasons}).`);
  }

  const abort = () => void conversion.cancel();
  signal?.addEventListener("abort", abort, { once: true });
  conversion.onProgress = (p) => onProgress?.(p);

  try {
    await conversion.execute();
  } catch (error) {
    if (signal?.aborted) throw new ExportError("Export annulé.");
    throw error;
  } finally {
    signal?.removeEventListener("abort", abort);
  }

  const buffer = output.target.buffer;
  if (!buffer) throw new ExportError("L'export n'a produit aucun fichier.");

  const base = file.name.replace(/\.[^.]+$/, "").replace(/[^\w-]+/g, "_").slice(0, 40) || "video";
  const ratio = ASPECT_RATIOS[clip.aspect].label.replace(":", "x");
  return {
    blob: new Blob([buffer], { type: "video/mp4" }),
    fileName: `${base}_clip${clipNumber}_${ratio}_${resolution}.mp4`,
    width: size.width,
    height: size.height,
    warnings,
  };
}
