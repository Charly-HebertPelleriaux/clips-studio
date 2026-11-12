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
 *
 * Hésitations et silences retirés (lib/tighten.ts) : les images et le son des passages retirés
 * sont écartés et tout ce qui suit est avancé d'autant ; un fondu de 8 ms adoucit chaque coupe
 * du son (pas de « clic »).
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
import { activeCuts, displayClip, removedBefore } from "../tighten";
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

    // Passages retirés (hésitations, silences) ; les mots retirés disparaissent aussi des sous-titres.
    const cuts = activeCuts(clip);
    const shown = displayClip(clip);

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
          process: withCuts(
            m,
            clip.start,
            cuts,
            await createFrameRenderer(shown, srcWidth, srcHeight, size.width, size.height),
          ),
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
      audio: cuts.length
        ? { codec: "aac", bitrate: m.QUALITY_HIGH, forceTranscode: true, process: cutAudio(m, clip.start, cuts) }
        : { codec: "aac", bitrate: m.QUALITY_HIGH },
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

// ---------- Hésitations et silences retirés ----------

type Mediabunny = typeof import("mediabunny");
type Cuts = ReturnType<typeof activeCuts>;

/**
 * Instants fournis par Mediabunny : à partir du début de l'extrait (cas habituel) ou de la source.
 * Déduit de la première valeur, comme pour le rendu des images.
 */
function originOf(clipStart: number) {
  let offset: number | null = null;
  return (timestamp: number) => (offset ??= Math.abs(timestamp - clipStart) < Math.abs(timestamp) ? 0 : clipStart);
}

/** Images : celles des passages retirés sont écartées, les suivantes avancées d'autant. */
function withCuts(
  m: Mediabunny,
  clipStart: number,
  cuts: Cuts,
  render: (sample: FrameSample) => HTMLCanvasElement,
): (sample: import("mediabunny").VideoSample) => HTMLCanvasElement | import("mediabunny").VideoSample | null {
  if (!cuts.length) return render;
  const origin = originOf(clipStart);
  return (sample) => {
    const offset = origin(sample.timestamp);
    const mid = sample.timestamp + offset + sample.duration / 2;
    if (cuts.some((c) => mid >= c.start && mid < c.end)) return null;
    const canvas = render(sample);
    const shift = removedBefore(cuts, sample.timestamp + offset);
    return new m.VideoSample(canvas, { timestamp: sample.timestamp - shift, duration: sample.duration });
  };
}

/** Fondu à chaque coupe du son, en secondes. */
const AUDIO_FADE = 0.008;

/**
 * Son : les morceaux des passages retirés sont écartés (un échantillon à cheval sur une coupe est
 * découpé), les suivants avancés d'autant ; fondu très court de part et d'autre de chaque coupe.
 */
function cutAudio(m: Mediabunny, clipStart: number, cuts: Cuts) {
  const origin = originOf(clipStart);
  /** Gain à l'instant `t` : 0 au bord d'une coupe, 1 à partir de AUDIO_FADE. */
  const gainAt = (t: number) => {
    let d = Infinity;
    for (const c of cuts) d = Math.min(d, t <= c.start ? c.start - t : t >= c.end ? t - c.end : 0);
    return Math.min(1, d / AUDIO_FADE);
  };
  return (sample: import("mediabunny").AudioSample) => {
    const offset = origin(sample.timestamp);
    const t0 = sample.timestamp + offset;
    const t1 = t0 + sample.duration;
    // Morceaux gardés de [t0, t1].
    const pieces: [number, number][] = [];
    let at = t0;
    for (const c of cuts) {
      if (c.end <= at || c.start >= t1) continue;
      if (c.start > at) pieces.push([at, c.start]);
      at = Math.max(at, c.end);
    }
    if (at < t1) pieces.push([at, t1]);
    if (!pieces.length) return null;
    const near = cuts.some((c) => [c.start, c.end].some((b) => b > t0 - AUDIO_FADE && b < t1 + AUDIO_FADE));
    if (!near) {
      const out = sample.clone();
      out.setTimestamp(sample.timestamp - removedBefore(cuts, t0));
      return out;
    }
    const rate = sample.sampleRate;
    const channels = sample.numberOfChannels;
    const frames = sample.numberOfFrames;
    const planes = Array.from({ length: channels }, (_, plane) => {
      const data = new Float32Array(frames);
      sample.copyTo(data, { planeIndex: plane, format: "f32-planar" });
      return data;
    });
    const out: import("mediabunny").AudioSample[] = [];
    for (const [a, b] of pieces) {
      const f0 = Math.max(0, Math.round((a - t0) * rate));
      const f1 = Math.min(frames, Math.round((b - t0) * rate));
      const n = f1 - f0;
      if (n <= 0) continue;
      const data = new Float32Array(n * channels);
      for (let i = 0; i < n; i++) {
        const g = gainAt(t0 + (f0 + i) / rate);
        for (let c = 0; c < channels; c++) data[c * n + i] = planes[c][f0 + i] * g;
      }
      out.push(
        new m.AudioSample({
          data,
          format: "f32-planar",
          numberOfChannels: channels,
          sampleRate: rate,
          timestamp: a - offset - removedBefore(cuts, a),
        }),
      );
    }
    return out.length ? out : null;
  };
}
