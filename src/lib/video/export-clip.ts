/**
 * Moteur d'export : exécute un extrait du plan de montage dans le navigateur.
 *
 * Découpe (trim) → recadrage (crop) → redimensionnement → encodage H.264 + AAC → MP4.
 * Tout se passe sur la machine de l'utilisateur, grâce à WebCodecs (via Mediabunny).
 *
 * Deux chemins, même résultat visuel :
 * - rapide : recadrage fixe confié à Mediabunny (clip sans accroche, sous-titres ni cadrage animé) ;
 * - image par image : chaque image est recadrée et décorée sur un canevas (drawOverlays),
 *   ce qui permet l'accroche, les sous-titres, le cadrage qui bouge et le montage automatique
 *   (compositions 9:16 : plein écran, carré ou image entière sur fond flouté, écran partagé).
 */
import {
  ASPECT_RATIOS,
  framingAt,
  needsCompositing,
  validateClip,
  type Clip,
  type Resolution,
} from "../edit-plan";
import { createScratch, drawComposition } from "../montage/render";
import { computeCrop, outputSize } from "./crop";
import { drawOverlays, loadOverlayFont } from "./overlays";

export class ExportError extends Error {}

export interface ExportResult {
  blob: Blob;
  fileName: string;
  width: number;
  height: number;
  /** Problèmes non bloquants (ex. : son impossible à encoder). */
  warnings: string[];
  /** Chemin utilisé (utile pour les mesures). */
  mode: "fast" | "composited";
  /** Durée de l'export, en secondes. */
  seconds: number;
}

export interface ExportOptions {
  file: File;
  clip: Clip;
  clipNumber: number;
  resolution: Resolution;
  onProgress?: (progress: number) => void;
  signal?: AbortSignal;
  /** Forcer le rendu image par image (mesures et tests). */
  forceComposite?: boolean;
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
  const startedAt = performance.now();

  if (!isExportSupported()) {
    throw new ExportError(
      "Ce navigateur ne sait pas encoder de vidéo. Utilisez une version récente de Chrome ou Edge.",
    );
  }

  const m = await import("mediabunny");
  await ensureAacEncoder(m.canEncodeAudio);

  const input = new m.Input({ formats: m.ALL_FORMATS, source: new m.BlobSource(file) });
  try {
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

    // Montage automatique : sortie toujours en 9:16.
    const aspect = clip.composition?.segments.length ? "9:16" : clip.aspect;
    const crop = computeCrop(srcWidth, srcHeight, aspect, clip.framing.x, clip.framing.y);
    const size = outputSize(aspect, resolution);
    const composite = options.forceComposite || needsCompositing(clip);

    if (!(await m.canEncodeVideo("avc", { width: size.width, height: size.height }))) {
      throw new ExportError(
        `Ce navigateur ne sait pas encoder en H.264 à ${size.width} × ${size.height} (format MP4). Utilisez Chrome ou Edge à jour.`,
      );
    }

    const output = new m.Output({
      format: new m.Mp4OutputFormat(),
      target: new m.BufferTarget(),
    });

    const video = composite
      ? {
          codec: "avc" as const,
          bitrate: m.QUALITY_HIGH,
          forceTranscode: true,
          processedWidth: size.width,
          processedHeight: size.height,
          process: await createFrameRenderer(clip, srcWidth, srcHeight, size.width, size.height),
        }
      : {
          crop,
          width: size.width,
          height: size.height,
          fit: "cover" as const,
          codec: "avc" as const,
          bitrate: m.QUALITY_HIGH,
          forceTranscode: true,
        };

    const conversion = await m.Conversion.init({
      input,
      output,
      trim: { start: clip.start, end: clip.end },
      video,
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
    const ratio = ASPECT_RATIOS[aspect].label.replace(":", "x");
    return {
      blob: new Blob([buffer], { type: "video/mp4" }),
      fileName: `${base}_clip${clipNumber}_${ratio}_${resolution}.mp4`,
      width: size.width,
      height: size.height,
      warnings,
      mode: composite ? "composited" : "fast",
      seconds: (performance.now() - startedAt) / 1000,
    };
  } finally {
    // Libère le lecteur et ses décodeurs (le fichier produit est déjà en mémoire).
    input.dispose();
  }
}

/** Image telle que la fournit Mediabunny (VideoSample), réduite à ce dont on a besoin. */
interface FrameSample {
  timestamp: number;
  draw(ctx: CanvasRenderingContext2D, ...args: number[]): void;
}

/**
 * Prépare la fonction appelée pour chaque image : recadrage à la position du moment,
 * mise à la taille de sortie, puis accroche et sous-titres par-dessus.
 */
async function createFrameRenderer(clip: Clip, srcWidth: number, srcHeight: number, W: number, H: number) {
  const family = await loadOverlayFont();
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new ExportError("Le navigateur refuse de créer l'image de rendu.");
  ctx.imageSmoothingQuality = "high";

  // Les instants fournis peuvent partir de 0 (début de l'extrait) ou du début de la source :
  // on le déduit de la première image.
  const composition = clip.composition?.segments.length ? clip.composition : null;
  const scratch = composition ? createScratch(W, H) : null;

  let offset: number | null = null;

  return (sample: FrameSample) => {
    offset ??= Math.abs(sample.timestamp - clip.start) < Math.abs(sample.timestamp) ? 0 : clip.start;
    const t = sample.timestamp + offset;
    // Les vidéos de téléphone arrivent déjà remises à l'endroit par Mediabunny
    // (vérifié avec une vidéo tournée de 90°) : on recadre directement.
    if (composition) {
      drawComposition(
        ctx,
        W,
        H,
        (target, sx, sy, sw, sh, dx, dy, dw, dh) =>
          sample.draw(target as CanvasRenderingContext2D, sx, sy, sw, sh, dx, dy, dw, dh),
        srcWidth,
        srcHeight,
        composition,
        t,
        scratch,
      );
    } else {
      const pos = framingAt(clip.framing, t);
      const c = computeCrop(srcWidth, srcHeight, clip.aspect, pos.x, pos.y);
      sample.draw(ctx, c.left, c.top, c.width, c.height, 0, 0, W, H);
    }
    drawOverlays(ctx, W, H, clip, t, family);
    return canvas;
  };
}
