import { ASPECT_RATIOS, clamp, type AspectRatio, type Resolution } from "../edit-plan";

export interface CropRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Arrondit à l'entier pair inférieur (les encodeurs H.264 exigent des dimensions paires). */
function even(n: number): number {
  return Math.max(2, Math.floor(n / 2) * 2);
}

/**
 * Taille finale de la vidéo exportée.
 * « 720p » / « 1080p » désigne le petit côté, comme sur les réseaux sociaux :
 * 9:16 en 1080p = 1080 × 1920.
 */
export function outputSize(
  aspect: AspectRatio,
  resolution: Resolution,
): { width: number; height: number } {
  const short = resolution === "1080p" ? 1080 : 720;
  const { w, h } = ASPECT_RATIOS[aspect];
  if (w === h) return { width: short, height: short };
  const long = even((short * Math.max(w, h)) / Math.min(w, h));
  return w < h ? { width: short, height: long } : { width: long, height: short };
}

/**
 * Zone à garder dans l'image source pour obtenir le format voulu.
 *
 * On garde la plus grande zone possible au bon format, puis on la place
 * selon `x` (0 = gauche, 1 = droite) et `y` (0 = haut, 1 = bas).
 * Résultat en pixels entiers, largeur et hauteur paires.
 */
export function computeCrop(
  srcWidth: number,
  srcHeight: number,
  aspect: AspectRatio,
  x: number,
  y: number,
): CropRect {
  const { w, h } = ASPECT_RATIOS[aspect];
  const target = w / h;
  const source = srcWidth / srcHeight;

  let width: number;
  let height: number;
  if (source > target) {
    // Source plus large que la cible : on coupe à gauche et à droite.
    height = even(srcHeight);
    width = Math.min(even(height * target), even(srcWidth));
  } else {
    // Source plus haute (ou égale) : on coupe en haut et en bas.
    width = even(srcWidth);
    height = Math.min(even(width / target), even(srcHeight));
  }

  const left = Math.round((srcWidth - width) * clamp(x, 0, 1));
  const top = Math.round((srcHeight - height) * clamp(y, 0, 1));
  return { left, top, width, height };
}

/** Même zone exprimée en fractions (0 à 1) de l'image, pour l'affichage. */
export function cropFractions(
  srcWidth: number,
  srcHeight: number,
  crop: CropRect,
): CropRect {
  return {
    left: crop.left / srcWidth,
    top: crop.top / srcHeight,
    width: crop.width / srcWidth,
    height: crop.height / srcHeight,
  };
}
