/**
 * Géométrie des compositions 9:16 : zones de la source, cadres au bon format, suivi du sujet.
 * Tout est en calcul pur (tests/montage.test.ts) et partagé par l'aperçu et l'export.
 */
import type { Composition, CompositionSegment, Rect } from "../edit-plan";

/** Zone en pixels de la source. */
export interface PixelRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const clampRange = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Rectangle (fractions) borné à l'image, taille comprise. */
export function clampRect(r: Rect): Rect {
  const w = clampRange(r.w, 0.01, 1);
  const h = clampRange(r.h, 0.01, 1);
  return { x: clampRange(r.x, 0, 1 - w), y: clampRange(r.y, 0, 1 - h), w, h };
}

/** Rectangle de taille w × h (fractions) centré sur (cx, cy), gardé dans l'image. */
export function rectAround(cx: number, cy: number, w: number, h: number): Rect {
  return clampRect({ x: cx - w / 2, y: cy - h / 2, w, h });
}

/**
 * Zone de la source au format `aspect` (largeur / hauteur, en pixels) qui contient au mieux
 * `rect` : même centre, élargie dans le sens qui manque, réduite si elle dépasse l'image,
 * puis décalée pour rester dedans. Sert à remplir un panneau sans déformer l'image.
 */
export function fitAspect(rect: Rect, aspect: number, srcW: number, srcH: number): PixelRect {
  const cx = (rect.x + rect.w / 2) * srcW;
  const cy = (rect.y + rect.h / 2) * srcH;
  let width = rect.w * srcW;
  let height = rect.h * srcH;
  if (width / height < aspect) width = height * aspect;
  else height = width / aspect;
  const shrink = Math.min(1, srcW / width, srcH / height);
  width *= shrink;
  height *= shrink;
  const left = clampRange(cx - width / 2, 0, srcW - width);
  const top = clampRange(cy - height / 2, 0, srcH - height);
  return { left, top, width, height };
}

/** Plus grand cadre au format `aspect` dans la source, en fractions (sans position). */
export function largestWindow(aspect: number, srcW: number, srcH: number): { w: number; h: number } {
  const source = srcW / srcH;
  return source > aspect ? { w: aspect / source, h: 1 } : { w: 1, h: source / aspect };
}

/** Segment affiché à l'instant t (le premier avant le début, le dernier après la fin). */
export function segmentIndexAt(c: Composition, t: number): number {
  const segs = c.segments;
  if (!segs.length) return -1;
  for (let i = segs.length - 1; i >= 0; i--) if (t >= segs[i].start) return i;
  return 0;
}

const smooth = (p: number) => p * p * (3 - 2 * p);

/** Centre du cadre à l'instant t (suivi interpolé en douceur), en fractions. */
export function trackCenter(seg: CompositionSegment, t: number): { x: number; y: number } {
  const pts = seg.track;
  const fallback = { x: seg.main.x + seg.main.w / 2, y: seg.main.y + seg.main.h / 2 };
  if (!pts || !pts.length) return fallback;
  if (t <= pts[0].t) return { x: pts[0].x, y: pts[0].y };
  const last = pts[pts.length - 1];
  if (t >= last.t) return { x: last.x, y: last.y };
  let i = 0;
  while (i < pts.length - 2 && t > pts[i + 1].t) i++;
  const a = pts[i];
  const b = pts[i + 1];
  const p = smooth((t - a.t) / Math.max(1e-6, b.t - a.t));
  return { x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p };
}

/** Cadre principal du segment à l'instant t (le suivi déplace le cadre, pas sa taille). */
export function mainRectAt(seg: CompositionSegment, t: number): Rect {
  // Écran partagé : l'écran du bas reste fixe pendant tout le plan (pas de suivi), même pour un
  // montage enregistré avant ce choix.
  if (seg.mode === "split") return seg.main;
  const c = trackCenter(seg, t);
  return rectAround(c.x, c.y, seg.main.w, seg.main.h);
}

/** Durée des transitions entre deux compositions (fondu), en secondes. */
export const TRANSITION_SECONDS = 0.25;

/** Part de la hauteur donnée à la webcam dans l'écran partagé (valeur par défaut). */
export const SPLIT_SHARE = 0.42;

/** Bas du visage du streamer dans sa webcam (0 à 1), quand il n'a pas été mesuré : prudent. */
export const CAM_FACE_BOTTOM_DEFAULT = 0.8;

/**
 * Change la composition d'un plan (choix fait à la main dans l'éditeur), en gardant le cadre
 * centré au même endroit. L'écran partagé demande une zone de webcam (`cam`) : sans elle, le plan
 * reste tel quel.
 */
export function retarget(
  seg: CompositionSegment,
  mode: CompositionSegment["mode"],
  srcW: number,
  srcH: number,
  cam: Rect | null,
): CompositionSegment {
  if (mode === seg.mode) return seg;
  const c = trackCenter(seg, seg.start);
  const base = { start: seg.start, end: seg.end, mode, reason: "Choisi à la main" };
  if (mode === "fit") return { ...base, main: { x: 0, y: 0, w: 1, h: 1 } };
  if (mode === "split") {
    if (!cam) return seg;
    const win = largestWindow(1080 / (1920 * (1 - SPLIT_SHARE)), srcW, srcH);
    // Le bas montre l'écran (jeu) : le cadre est placé du côté opposé à la webcam, pas sur elle
    // (le plan d'origine peut être un gros plan sur la webcam).
    const camLeft = cam.x + cam.w / 2 < 0.5;
    const free = camLeft ? { from: cam.x + cam.w, to: 1 } : { from: 0, to: cam.x };
    const x = free.to - free.from >= win.w ? (free.from + free.to) / 2 : camLeft ? 1 - win.w / 2 : win.w / 2;
    return { ...base, main: rectAround(x, 0.5, win.w, win.h), cam, camShare: SPLIT_SHARE };
  }
  const win = largestWindow(mode === "full" ? 9 / 16 : 1, srcW, srcH);
  return { ...base, main: rectAround(c.x, c.y, win.w, win.h), track: seg.track };
}

/** Zone de webcam connue dans la composition (repérée par le moteur), sinon null. */
export const camOf = (c: Composition): Rect | null => c.cam ?? c.segments.find((s) => s.cam)?.cam ?? null;
