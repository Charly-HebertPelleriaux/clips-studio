/**
 * Images de l'analyse visuelle (offres Pro et Ultra), extraites DANS LE NAVIGATEUR : la vidéo ne
 * quitte jamais l'ordinateur. Seules ces quelques images, réduites (640 px au plus grand côté) et
 * compressées en JPEG (90 Ko au plus chacune), partent ensuite vers la fonction serveur « vision ».
 *
 * Aux instants prévus par `planVisualAnalysis` (lib/ai/visual.ts) seulement : 2 à 6 images par
 * passage candidat. Une image presque identique à la précédente du même passage (plan fixe,
 * image figée) n'est pas gardée : inutile de payer deux fois la même image.
 * Temps de travail borné (25 s) : au-delà, les passages restants ne sont pas examinés.
 */
import { VISUAL_IMAGE, VISUAL_SAMPLING, type VisualCandidatePlan } from "../ai/visual";
import { signatureDistance, signatureOf } from "../montage/scenes";
import { yieldToMain } from "../async";

const SIG_W = 160;
const SIG_H = 90;
const MAX_MS = 25_000;

export class VisualFramesError extends Error {}

export interface VisualFrame {
  t: number;
  /** JPEG en base64 (sans l'en-tête « data: »). */
  data: string;
  bytes: number;
}

export interface VisualFramesResult {
  candidates: (VisualCandidatePlan & { frames: VisualFrame[] })[];
  stats: {
    /** Images lues, gardées, écartées (presque identiques). */
    read: number;
    kept: number;
    duplicates: number;
    /** Octets envoyés (images). */
    bytes: number;
    ms: number;
    stopped?: "time";
  };
}

type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

async function toJpeg(canvas: AnyCanvas, quality: number): Promise<Blob> {
  if ("convertToBlob" in canvas) return canvas.convertToBlob({ type: "image/jpeg", quality });
  return new Promise((resolve, reject) =>
    (canvas as HTMLCanvasElement).toBlob((b) => (b ? resolve(b) : reject(new VisualFramesError("JPEG"))), "image/jpeg", quality),
  );
}

/** Octets → base64, par morceaux (une image entière en une fois dépasserait la pile d'appels). */
function base64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** JPEG le plus net qui tient dans `maxBytes` (qualité abaissée par paliers). */
async function encode(canvas: AnyCanvas): Promise<{ data: string; bytes: number } | null> {
  for (let q: number = VISUAL_IMAGE.quality; q >= VISUAL_IMAGE.minQuality - 1e-6; q -= 0.1) {
    const blob = await toJpeg(canvas, q);
    if (blob.size <= VISUAL_IMAGE.maxBytes || q - 0.1 < VISUAL_IMAGE.minQuality - 1e-6) {
      if (blob.size > VISUAL_IMAGE.maxBytes) return null;
      return { data: base64(new Uint8Array(await blob.arrayBuffer())), bytes: blob.size };
    }
  }
  return null;
}

/** Extrait, réduit et compresse les images prévues. */
export async function extractVisualFrames(
  file: File,
  candidates: VisualCandidatePlan[],
  options: { signal?: AbortSignal; onProgress?: (p: number) => void; maxMs?: number } = {},
): Promise<VisualFramesResult> {
  const { signal, onProgress } = options;
  const maxMs = options.maxMs ?? MAX_MS;
  const startedAt = performance.now();
  const stop = () => {
    if (signal?.aborted) throw new DOMException("Analyse annulée", "AbortError");
  };
  const m = await import("mediabunny");
  stop();
  const input = new m.Input({ formats: m.ALL_FORMATS, source: new m.BlobSource(file) });
  const stats: VisualFramesResult["stats"] = { read: 0, kept: 0, duplicates: 0, bytes: 0, ms: 0 };
  const out: VisualFramesResult["candidates"] = [];
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new VisualFramesError("Pas de piste vidéo");
    const [width, height] = await Promise.all([track.getDisplayWidth(), track.getDisplayHeight()]);
    const scale = Math.min(1, VISUAL_IMAGE.longSide / Math.max(width, height));
    const sink = new m.CanvasSink(track, {
      width: Math.max(2, Math.round(width * scale)),
      height: Math.max(2, Math.round(height * scale)),
      fit: "fill",
    });
    const small = document.createElement("canvas");
    small.width = SIG_W;
    small.height = SIG_H;
    const sctx = small.getContext("2d", { willReadFrequently: true });
    if (!sctx) throw new VisualFramesError("Canvas");
    const total = Math.max(1, candidates.reduce((n, c) => n + c.times.length, 0));
    let lastPause = performance.now();

    outer: for (const c of candidates) {
      const frames: VisualFrame[] = [];
      let prev: Float32Array | null = null;
      let k = 0;
      for await (const wrapped of sink.canvasesAtTimestamps(c.times)) {
        stop();
        const t = c.times[k++];
        stats.read++;
        onProgress?.(Math.min(1, stats.read / total));
        if (!wrapped) continue;
        const canvas = wrapped.canvas as AnyCanvas;
        sctx.drawImage(canvas, 0, 0, SIG_W, SIG_H);
        const sig = signatureOf(sctx.getImageData(0, 0, SIG_W, SIG_H).data, SIG_W, SIG_H);
        // Plan fixe ou image figée : la même image n'est envoyée (et payée) qu'une fois.
        if (prev && signatureDistance(prev, sig) < VISUAL_SAMPLING.duplicateDistance) {
          stats.duplicates++;
          continue;
        }
        prev = sig;
        const jpeg = await encode(canvas);
        if (!jpeg) continue;
        frames.push({ t, ...jpeg });
        stats.kept++;
        stats.bytes += jpeg.bytes;
        if (performance.now() - lastPause > 50) {
          await yieldToMain();
          lastPause = performance.now();
        }
        if (performance.now() - startedAt > maxMs) {
          stats.stopped = "time";
          if (frames.length) out.push({ ...c, times: frames.map((f) => f.t), frames });
          break outer;
        }
      }
      if (frames.length) out.push({ ...c, times: frames.map((f) => f.t), frames });
    }
  } finally {
    input.dispose();
  }
  stats.ms = Math.round(performance.now() - startedAt);
  onProgress?.(1);
  return { candidates: out, stats };
}
