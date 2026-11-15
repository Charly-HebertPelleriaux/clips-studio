/**
 * Une image du clip, avec ou sans amélioration : même composition que l'aperçu et l'export
 * (lib/montage/render.ts), puis accroche et sous-titres par-dessus, toujours nets (ils sont dessinés
 * à la taille finale, après l'amélioration : jamais agrandis ni « reconstruits »).
 *
 * Amélioration en deux temps, pour garder exactement le même dessin :
 * 1. relevé des zones de la source que la composition dessine (sans rien dessiner) ;
 * 2. chaque zone agrandie est traitée par la carte graphique (asynchrone) ;
 * 3. la composition est redessinée, les zones améliorées remplaçant les zones d'origine.
 */
import { framingAt, type Clip } from "../edit-plan";
import { drawComposition, type Scratch, type SourceDraw } from "../montage/render";
import { computeCrop } from "../video/crop";
import { AI_MIN_SCALE, MIN_SCALE } from "./analyze";
import type { Enhancer, Region } from "./gpu";

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Marge de contexte (pixels source) autour de chaque zone traitée. */
export const REGION_PAD = 8;
/** Zones plus petites (fond flouté, vignettes) : dessin habituel. */
const MIN_PANEL = 160;

export interface DrawCall {
  /** Dessin dans l'image finale (pas dans la petite image du fond flouté). */
  main: boolean;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

/** Contexte factice : sert à relever les zones dessinées sans rien dessiner. */
function probeContext(): Ctx {
  const noop = () => {};
  return { fillStyle: "", globalAlpha: 1, filter: "", imageSmoothingEnabled: true, fillRect: noop, save: noop, restore: noop, drawImage: noop } as unknown as Ctx;
}

/** Composition (ou recadrage simple) à l'instant t : appelle `draw` pour chaque zone de la source. */
export function drawClipSource(ctx: Ctx, W: number, H: number, clip: Clip, draw: SourceDraw, srcW: number, srcH: number, t: number, scratch: Scratch | null) {
  const composition = clip.composition?.segments.length ? clip.composition : null;
  if (composition) {
    drawComposition(ctx, W, H, draw, srcW, srcH, composition, t, scratch);
  } else {
    const pos = framingAt(clip.framing, t);
    const c = computeCrop(srcW, srcH, clip.aspect, pos.x, pos.y);
    draw(ctx, c.left, c.top, c.width, c.height, 0, 0, W, H);
  }
}

/** Zones de la source dessinées à l'instant t (relevé, sans dessin). */
export function sourceCalls(clip: Clip, W: number, H: number, srcW: number, srcH: number, t: number, scratch: Scratch | null = null): DrawCall[] {
  const calls: DrawCall[] = [];
  const main = probeContext();
  const fakeScratch = scratch ? { canvas: scratch.canvas, ctx: probeContext() } : null;
  drawClipSource(main, W, H, clip, (target, sx, sy, sw, sh, dx, dy, dw, dh) => {
    calls.push({ main: target === main, sx, sy, sw, sh, dx, dy, dw, dh });
  }, srcW, srcH, t, fakeScratch);
  return calls;
}

/** Agrandissement d'une zone (1 = taille réelle). */
export const callScale = (c: DrawCall) => Math.max(c.dw / Math.max(c.sw, 1e-6), c.dh / Math.max(c.sh, 1e-6));

/** Zone à améliorer ? (image finale, agrandie, assez grande). */
export const enhanceable = (c: DrawCall) => c.main && callScale(c) >= MIN_SCALE && c.dw >= MIN_PANEL && c.dh >= MIN_PANEL;

/**
 * Agrandissement réellement appliqué au clip : celui de la plus grande zone de chaque image,
 * moyenné sur le clip (images régulièrement espacées). Sert à l'analyse et au temps estimé.
 */
export function clipScale(clip: Clip, srcW: number, srcH: number, W = 1080, H = 1920, samples = 12): { scale: number; pixels: number } {
  let s = 0;
  let px = 0;
  let n = 0;
  for (let i = 0; i < samples; i++) {
    const t = clip.start + ((i + 0.5) / samples) * (clip.end - clip.start);
    const calls = sourceCalls(clip, W, H, srcW, srcH, t).filter((c) => c.main);
    if (!calls.length) continue;
    const biggest = calls.reduce((a, b) => (b.dw * b.dh > a.dw * a.dh ? b : a));
    s += callScale(biggest);
    px += calls.filter(enhanceable).reduce((sum, c) => sum + (c.sw + 2 * REGION_PAD) * (c.sh + 2 * REGION_PAD), 0);
    n++;
  }
  return n ? { scale: s / n, pixels: px / n } : { scale: 1, pixels: 0 };
}

/** Zone entière (avec marge) prise dans la source, en pixels entiers. */
export function regionBounds(c: DrawCall, srcW: number, srcH: number) {
  const x0 = Math.max(0, Math.floor(c.sx) - REGION_PAD);
  const y0 = Math.max(0, Math.floor(c.sy) - REGION_PAD);
  const x1 = Math.min(srcW, Math.ceil(c.sx + c.sw) + REGION_PAD);
  const y1 = Math.min(srcH, Math.ceil(c.sy + c.sh) + REGION_PAD);
  return { x0, y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
}

/**
 * Dessine l'image du clip à l'instant t, zones agrandies améliorées par `enhancer`.
 * `source(ctx, ...)` dessine une zone de l'image source (VideoSample, vidéo du navigateur).
 * Sans enhancer (ou s'il échoue), dessin habituel. Renvoie true si l'amélioration a servi.
 */
export async function drawEnhancedFrame(
  ctx: Ctx,
  W: number,
  H: number,
  clip: Clip,
  source: SourceDraw,
  srcW: number,
  srcH: number,
  t: number,
  scratch: Scratch | null,
  enhancer: Enhancer | null,
  canvases: Map<string, OffscreenCanvas>,
): Promise<boolean> {
  const done = new Map<number, ImageBitmap>();
  if (enhancer) {
    const calls = sourceCalls(clip, W, H, srcW, srcH, t, scratch);
    for (let i = 0; i < calls.length; i++) {
      const c = calls[i];
      if (!enhanceable(c)) continue;
      const b = regionBounds(c, srcW, srcH);
      const key = `zone${i}`;
      let cv = canvases.get(key);
      if (!cv || cv.width !== b.w || cv.height !== b.h) {
        cv = new OffscreenCanvas(b.w, b.h);
        canvases.set(key, cv);
      }
      const x = cv.getContext("2d", { alpha: false }) as OffscreenCanvasRenderingContext2D;
      // Copie 1:1 de la zone (aucun rééchantillonnage avant l'amélioration).
      source(x, b.x0, b.y0, b.w, b.h, 0, 0, b.w, b.h);
      const region: Region = { image: cv, w: b.w, h: b.h, sx: c.sx - b.x0, sy: c.sy - b.y0, sw: c.sw, sh: c.sh, originX: b.x0, originY: b.y0 };
      const outW = Math.max(1, Math.round(c.dw));
      const outH = Math.max(1, Math.round(c.dh));
      done.set(i, await enhancer.process(region, outW, outH, key, callScale(c) < AI_MIN_SCALE));
    }
  }
  let i = 0;
  drawClipSource(ctx, W, H, clip, (target, sx, sy, sw, sh, dx, dy, dw, dh) => {
    const bmp = target === ctx ? done.get(i) : undefined;
    i++;
    if (bmp) target.drawImage(bmp, dx, dy, dw, dh);
    else source(target, sx, sy, sw, sh, dx, dy, dw, dh);
  }, srcW, srcH, t, scratch);
  for (const b of done.values()) b.close();
  return done.size > 0;
}
