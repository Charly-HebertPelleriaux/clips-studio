/**
 * Contours stables (bords d'une webcam incrustée), cumulés sur un ensemble d'images : tout
 * l'extrait, ou une seule scène (la webcam peut changer de place d'une scène à l'autre).
 * Calcul pur (tests/montage.test.ts).
 */
import type { EdgeMap } from "./analyze";

/**
 * Cumul des contours stables, deux indices complémentaires :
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
  /** Ajoute une image (luminance de chaque pixel ; `scale` : 1 pour 0 à 1, 1/255 pour des octets). */
  add(lum: ArrayLike<number>, scale = 1) {
    const { w, h } = this;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const v = lum[i] * scale;
        this.sum[i] += v;
        this.sumSq[i] += v * v;
        if (x < w - 1) this.sgx[i] += lum[i + 1] * scale - v;
        if (y < h - 1) this.sgy[i] += lum[i + w] * scale - v;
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
    return { w, h, gx, gy, std };
  }
}

/** Luminance de chaque image analysée (octets, 0 à 255), pour les contours d'une seule scène. */
export interface EdgeFrames {
  w: number;
  h: number;
  /** Une entrée par observation (null : image non lue). */
  frames: (Uint8Array | null)[];
}

/** Contours stables des images [from, to] (bornes comprises), ou null s'il n'y en a aucune. */
export function edgesOver(e: EdgeFrames, from: number, to: number): EdgeMap | null {
  const acc = new EdgeAccumulator(e.w, e.h);
  for (let i = Math.max(0, from); i <= Math.min(e.frames.length - 1, to); i++) {
    const f = e.frames[i];
    if (f) acc.add(f, 1 / 255);
  }
  return acc.result();
}
