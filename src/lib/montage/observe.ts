/**
 * Lecture de l'extrait pour le montage automatique, en UN seul passage de décodage :
 * à chaque image analysée (3 par seconde), visages (MediaPipe, dans le navigateur),
 * mouvement par zone et différence avec l'image précédente (changements de plan) ; sur tout
 * l'extrait, contours stables (bords d'une webcam incrustée).
 * Rien n'est envoyé : la vidéo ne quitte pas l'ordinateur.
 */
import type { FaceBox } from "../ai/faces";
import { FaceDetectionError, loadDetector } from "../video/face-detection";
import { GRID_COLS, GRID_ROWS, type EdgeMap, type Observation } from "./analyze";

export const OBSERVE_FPS = 3;
/** Taille des images données au repérage des visages. */
const FACE_SIZE = 640;
/** Image réduite pour le mouvement et les détails : 8 × 8 pixels par case de la grille. */
const CELL = 8;
const MOTION_W = GRID_COLS * CELL;
const MOTION_H = GRID_ROWS * CELL;
/** Largeur de l'image des contours stables (bords de webcam : précision d'environ 0,6 %). */
const EDGE_W = 160;

export interface ObserveResult {
  observations: Observation[];
  /** Contours stables de l'extrait (null si aucune image lue). */
  edges: EdgeMap | null;
  /** Dimensions affichées de la vidéo (rotation comprise). */
  width: number;
  height: number;
  seconds: number;
}

/** Luminance de chaque pixel de l'image réduite (0 à 1). */
function luminance(data: Uint8ClampedArray): Float32Array {
  const out = new Float32Array(data.length / 4);
  for (let i = 0; i < out.length; i++) out[i] = (0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]) / 255;
  return out;
}

/** Mouvement par case et différence moyenne entre deux images réduites. */
export function motionBetween(prev: Float32Array | null, cur: Float32Array): { motion: number[]; diff: number } {
  const motion = new Array(GRID_COLS * GRID_ROWS).fill(0);
  if (!prev) return { motion, diff: 0 };
  let total = 0;
  for (let y = 0; y < MOTION_H; y++)
    for (let x = 0; x < MOTION_W; x++) {
      const i = y * MOTION_W + x;
      const d = Math.abs(cur[i] - prev[i]);
      total += d;
      motion[Math.floor(y / CELL) * GRID_COLS + Math.floor(x / CELL)] += d / (CELL * CELL);
    }
  return { motion, diff: total / (MOTION_W * MOTION_H) };
}

/** Détails par case : écart de luminance entre pixels voisins (contours, textes, objets). */
export function detailOf(cur: Float32Array): number[] {
  const detail = new Array(GRID_COLS * GRID_ROWS).fill(0);
  for (let y = 0; y < MOTION_H - 1; y++)
    for (let x = 0; x < MOTION_W - 1; x++) {
      const i = y * MOTION_W + x;
      const g = Math.abs(cur[i + 1] - cur[i]) + Math.abs(cur[i + MOTION_W] - cur[i]);
      detail[Math.floor(y / CELL) * GRID_COLS + Math.floor(x / CELL)] += g / (CELL * CELL);
    }
  return detail;
}

/**
 * Cumul des contours stables sur tout l'extrait, deux indices complémentaires :
 * - contours moyens, signe compris : un bord fixe garde le même signe d'une image à l'autre et
 *   s'additionne ; un contour qui bouge change de place et de signe, et s'annule ;
 * - frontière entre ce qui bouge et ce qui reste immobile (écart type de chaque pixel dans le
 *   temps) : le jeu scintille, le fond d'une webcam ne bouge pas, même sans liseré.
 */
export class EdgeAccumulator {
  private readonly sum: Float32Array;
  private readonly sumSq: Float32Array;
  private readonly sgx: Float32Array;
  private readonly sgy: Float32Array;
  private frames = 0;
  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.sum = new Float32Array(w * h);
    this.sumSq = new Float32Array(w * h);
    this.sgx = new Float32Array(w * h);
    this.sgy = new Float32Array(w * h);
  }
  add(lum: Float32Array) {
    const { w, h } = this;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const v = lum[i];
        this.sum[i] += v;
        this.sumSq[i] += v * v;
        if (x < w - 1) this.sgx[i] += lum[i + 1] - v;
        if (y < h - 1) this.sgy[i] += lum[i + w] - v;
      }
    this.frames++;
  }
  result(): EdgeMap | null {
    const n = this.frames;
    if (!n) return null;
    const { w, h } = this;
    const std = this.sum.map((s, i) => Math.sqrt(Math.max(0, this.sumSq[i] / n - (s / n) ** 2)));
    const gx = new Float32Array(w * h);
    const gy = new Float32Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (x < w - 1) gx[i] = Math.abs(this.sgx[i]) / n + Math.abs(std[i + 1] - std[i]);
        if (y < h - 1) gy[i] = Math.abs(this.sgy[i]) / n + Math.abs(std[i + w] - std[i]);
      }
    return { w, h, gx, gy };
  }
}

export async function observeClip(
  file: File,
  start: number,
  end: number,
  options: { signal?: AbortSignal; onProgress?: (p: number) => void } = {},
): Promise<ObserveResult> {
  const { signal, onProgress } = options;
  const startedAt = performance.now();
  const stop = () => {
    if (signal?.aborted) throw new DOMException("Analyse annulée", "AbortError");
  };
  const [detector, m] = await Promise.all([loadDetector(), import("mediabunny")]);
  stop();

  const input = new m.Input({ formats: m.ALL_FORMATS, source: new m.BlobSource(file) });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new FaceDetectionError("Aucune piste vidéo dans ce fichier.");
    const [width, height] = await Promise.all([track.getDisplayWidth(), track.getDisplayHeight()]);
    const scale = Math.min(1, FACE_SIZE / Math.max(width, height));
    const sink = new m.CanvasSink(track, {
      width: Math.max(2, Math.round(width * scale)),
      height: Math.max(2, Math.round(height * scale)),
      fit: "fill",
    });
    const small = document.createElement("canvas");
    small.width = MOTION_W;
    small.height = MOTION_H;
    const sctx = small.getContext("2d", { willReadFrequently: true });
    const edgeH = Math.max(8, Math.round((EDGE_W * height) / width));
    const big = document.createElement("canvas");
    big.width = EDGE_W;
    big.height = edgeH;
    const bctx = big.getContext("2d", { willReadFrequently: true });
    if (!sctx || !bctx) throw new FaceDetectionError("Le navigateur refuse de créer l'image d'analyse.");
    const edges = new EdgeAccumulator(EDGE_W, edgeH);

    const times: number[] = [];
    for (let t = start; t < end; t += 1 / OBSERVE_FPS) times.push(t);
    if (!times.length) times.push(start);

    const observations: Observation[] = [];
    let previous: Float32Array | null = null;
    let lastPause = performance.now();
    for await (const wrapped of sink.canvasesAtTimestamps(times)) {
      stop();
      const t = times[observations.length];
      if (!wrapped) {
        observations.push({ t, faces: [], motion: new Array(GRID_COLS * GRID_ROWS).fill(0), diff: 0 });
        continue;
      }
      const { canvas } = wrapped;
      const faces: FaceBox[] = [];
      for (const d of detector.detect(canvas).detections) {
        const b = d.boundingBox;
        if (!b) continue;
        faces.push({
          cx: (b.originX + b.width / 2) / canvas.width,
          cy: (b.originY + b.height / 2) / canvas.height,
          w: b.width / canvas.width,
          h: b.height / canvas.height,
          score: d.categories[0]?.score ?? 0,
        });
      }
      sctx.drawImage(canvas as CanvasImageSource, 0, 0, MOTION_W, MOTION_H);
      const lum = luminance(sctx.getImageData(0, 0, MOTION_W, MOTION_H).data);
      const { motion, diff } = motionBetween(previous, lum);
      previous = lum;
      observations.push({ t, faces, motion, diff, detail: detailOf(lum) });
      bctx.drawImage(canvas as CanvasImageSource, 0, 0, EDGE_W, edgeH);
      edges.add(luminance(bctx.getImageData(0, 0, EDGE_W, edgeH).data));
      onProgress?.(observations.length / times.length);
      if (performance.now() - lastPause > 50) {
        await new Promise((r) => setTimeout(r, 0));
        lastPause = performance.now();
      }
    }
    return { observations, edges: edges.result(), width, height, seconds: (performance.now() - startedAt) / 1000 };
  } finally {
    input.dispose();
  }
}
