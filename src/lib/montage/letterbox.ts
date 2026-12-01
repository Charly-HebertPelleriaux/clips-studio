/**
 * Bandes noires incrustées dans la source : un film au format 2,39:1 dans un fichier 16:9 (bandes en
 * haut et en bas), une vidéo 4:3 ou filmée au téléphone dans un fichier 16:9 (bandes sur les côtés).
 * Ce n'est pas de l'image : gardées dans le cadre, elles reviennent en bandes noires en plein écran,
 * dans l'image ajustée (Fit) et assombrissent le fond flou.
 *
 * Elles sont mesurées une fois par extrait sur les images déjà lues par le montage (luminance 80 × 45),
 * puis chaque cadre de la composition est gardé dans l'image utile (Composition.picture).
 * Idée observée dans SupoClip (licence non commerciale : aucun code repris). Calcul pur
 * (tests/montage.test.ts).
 */
import type { Composition, CompositionSegment, Rect } from "../edit-plan";

/** Une ligne (ou colonne) dont le pixel le plus clair reste sous ce niveau (0 à 255) est noire. */
const BLACK = 26;
/** Image presque entièrement noire (fondu, écran noir) : ne dit rien des bandes. */
const DARK_FRAME = 60;
/** Part des images utiles où la ligne doit être noire. */
const STEADY = 0.96;
/** Images utiles nécessaires. */
const MIN_FRAMES = 6;
/** Bande la plus fine prise en compte (part de l'image) : en deçà, on ne gagne presque rien. */
const MIN_BAR = 0.04;
/** Bandes de part et d'autre : de même épaisseur, à cette tolérance près (part de l'image). */
const SYMMETRY = 0.05;
/** Image utile la plus petite acceptée (part de chaque côté) : en deçà, ce n'est pas une bande. */
const MIN_PICTURE = 0.25;
/** Petite marge prise en plus sur la bande (compression autour de la limite). */
const INSET = 0.006;

interface LumFrame {
  lum: Uint8Array;
}

/** Épaisseur (en lignes) de la bande noire au bord : lignes noires dans presque toutes les images. */
function barLength(black: number[], n: number, order: number[]): number {
  let k = 0;
  for (const i of order) {
    if (black[i] < STEADY * n) break;
    k++;
  }
  return k;
}

/**
 * Image utile (fractions de la source) entre les bandes noires, ou null s'il n'y en a pas.
 * `w` × `h` : taille des images de luminance (80 × 45 pour le montage).
 */
export function pictureArea(frames: readonly LumFrame[], w: number, h: number): Rect | null {
  const rows = new Array<number>(h).fill(0);
  const cols = new Array<number>(w).fill(0);
  // Luminance moyenne de chaque ligne et colonne : la ligne de la limite n'est noire qu'en partie.
  const rowMean = new Array<number>(h).fill(0);
  const colMean = new Array<number>(w).fill(0);
  let n = 0;
  for (const f of frames) {
    if (f.lum.length < w * h) continue;
    const rowMax = new Array<number>(h).fill(0);
    const colMax = new Array<number>(w).fill(0);
    let max = 0;
    const rowSum = new Array<number>(h).fill(0);
    const colSum = new Array<number>(w).fill(0);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const v = f.lum[y * w + x];
        if (v > rowMax[y]) rowMax[y] = v;
        if (v > colMax[x]) colMax[x] = v;
        if (v > max) max = v;
        rowSum[y] += v;
        colSum[x] += v;
      }
    if (max < DARK_FRAME) continue;
    n++;
    for (let y = 0; y < h; y++) rowMean[y] += rowSum[y] / w;
    for (let x = 0; x < w; x++) colMean[x] += colSum[x] / h;
    for (let y = 0; y < h; y++) if (rowMax[y] <= BLACK) rows[y]++;
    for (let x = 0; x < w; x++) if (colMax[x] <= BLACK) cols[x]++;
  }
  if (n < MIN_FRAMES) return null;
  const range = (len: number) => Array.from({ length: len }, (_, i) => i);
  // Part noire de la ligne de la limite : sa luminance comparée à celle de la ligne d'après.
  const partial = (mean: number[], edge: number, next: number) =>
    edge >= 0 && edge < mean.length && next >= 0 && next < mean.length && mean[next] > 0 ? Math.min(1, Math.max(0, 1 - mean[edge] / mean[next])) : 0;
  const side = (counts: number[], mean: number[], len: number): [number, number] | null => {
    const ka = barLength(counts, n, range(len));
    const kb = barLength(counts, n, range(len).reverse());
    const a = ka ? (ka + partial(mean, ka, ka + 1)) / len : 0;
    const b = kb ? (kb + partial(mean, len - 1 - kb, len - 2 - kb)) / len : 0;
    if (Math.max(a, b) < MIN_BAR || Math.abs(a - b) > SYMMETRY || 1 - a - b < MIN_PICTURE) return null;
    return [a ? a + INSET : 0, b ? 1 - b - INSET : 1];
  };
  const v = side(rows, rowMean, h);
  const u = side(cols, colMean, w);
  if (!v && !u) return null;
  const [y0, y1] = v ?? [0, 1];
  const [x0, x1] = u ?? [0, 1];
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

const clampTo = (v: number, min: number, max: number) => (max < min ? (min + max) / 2 : Math.min(max, Math.max(min, v)));

/** Cadre `r` gardé dans l'image utile `p` : réduit s'il le faut (même format, même centre), puis recalé dedans. */
export function insidePicture(r: Rect, p: Rect): Rect {
  const k = Math.min(1, p.w / r.w, p.h / r.h);
  const w = r.w * k;
  const h = r.h * k;
  const cx = clampTo(r.x + r.w / 2, p.x + w / 2, p.x + p.w - w / 2);
  const cy = clampTo(r.y + r.h / 2, p.y + h / 2, p.y + p.h - h / 2);
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

/** Partie commune de deux cadres (l'image ajustée ne montre que l'image utile, à son format). */
function intersect(r: Rect, p: Rect): Rect {
  const x = Math.max(r.x, p.x);
  const y = Math.max(r.y, p.y);
  const w = Math.min(r.x + r.w, p.x + p.w) - x;
  const h = Math.min(r.y + r.h, p.y + p.h) - y;
  return w > 0.01 && h > 0.01 ? { x, y, w, h } : p;
}

/** Plan gardé dans l'image utile : cadres, cases des personnes, webcam et suivi du sujet. */
export function segmentInPicture(seg: CompositionSegment, p: Rect | undefined): CompositionSegment {
  if (!p) return seg;
  if (seg.mode === "fit") return { ...seg, main: intersect(seg.main, p) };
  const main = insidePicture(seg.main, p);
  const out: CompositionSegment = { ...seg, main };
  if (seg.cam) out.cam = insidePicture(seg.cam, p);
  if (seg.people) out.people = seg.people.map((r) => insidePicture(r, p));
  if (seg.track)
    out.track = seg.track.map((q) => ({
      t: q.t,
      x: clampTo(q.x, p.x + main.w / 2, p.x + p.w - main.w / 2),
      y: clampTo(q.y, p.y + main.h / 2, p.y + p.h - main.h / 2),
    }));
  return out;
}

/** Composition gardée dans l'image utile (rien ne change sans bandes noires). */
export function compositionInPicture(c: Composition, p: Rect | null): Composition {
  if (!p) return c;
  return { ...c, picture: p, segments: c.segments.map((s) => segmentInPicture(s, p)) };
}
