/**
 * Rendu d'une composition 9:16 à un instant : la même fonction dessine l'aperçu (vidéo du
 * navigateur) et chaque image de l'export (images décodées par Mediabunny).
 *
 * - full : cadre 9:16 qui suit le sujet ;
 * - square : carré net au centre, sur le même plan agrandi et flouté ;
 * - fit : image entière à pleine largeur, sur fond flouté ;
 * - split : webcam en haut, écran en bas, séparés par un fin trait.
 * Changement de composition : fondu de 0,25 s ; sur un changement de scène (coupure de l'image),
 * changement net, pile sur la coupure.
 */
import type { Composition, CompositionSegment } from "../edit-plan";
import { fadesIn, fitAspect, mainRectAt, segmentIndexAt, TRANSITION_SECONDS, type PixelRect } from "./geometry";

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Dessine une zone de la source (sx, sy, sw, sh) dans le contexte, à (dx, dy, dw, dh). */
export type SourceDraw = (
  ctx: Ctx,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
) => void;

/** Petite image de travail pour le fond flouté (réduire puis agrandir = flou peu coûteux). */
export interface Scratch {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  ctx: Ctx;
}

export function createScratch(W: number, H: number): Scratch | null {
  const w = Math.max(8, Math.round(W / 12));
  const h = Math.max(8, Math.round(H / 12));
  const canvas: HTMLCanvasElement | OffscreenCanvas =
    typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : Object.assign(document.createElement("canvas"), { width: w, height: h });
  const ctx = canvas.getContext("2d") as Ctx | null;
  return ctx ? { canvas, ctx } : null;
}

/** Fond : le plan entier, agrandi pour couvrir l'écran, flouté et assombri. */
function drawBackground(ctx: Ctx, W: number, H: number, draw: SourceDraw, srcW: number, srcH: number, scratch: Scratch | null) {
  const cover = fitAspect({ x: 0, y: 0, w: 1, h: 1 }, W / H, srcW, srcH);
  if (!scratch) {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, W, H);
    return;
  }
  const { canvas, ctx: s } = scratch;
  draw(s, cover.left, cover.top, cover.width, cover.height, 0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.filter = `blur(${Math.round(W * 0.012)}px) brightness(0.55) saturate(1.1)`;
  // Légèrement plus grand que l'écran : le flou ne laisse pas de bord clair.
  const m = W * 0.04;
  ctx.drawImage(canvas as CanvasImageSource, -m, -m, W + 2 * m, H + 2 * m);
  ctx.restore();
}

const put = (ctx: Ctx, draw: SourceDraw, p: PixelRect, dx: number, dy: number, dw: number, dh: number) =>
  draw(ctx, p.left, p.top, p.width, p.height, dx, dy, dw, dh);

/** Dessine un segment à l'instant t sur toute l'image W × H. */
export function drawSegment(
  ctx: Ctx,
  W: number,
  H: number,
  draw: SourceDraw,
  srcW: number,
  srcH: number,
  seg: CompositionSegment,
  t: number,
  scratch: Scratch | null,
) {
  const main = mainRectAt(seg, t);
  switch (seg.mode) {
    case "full":
      put(ctx, draw, fitAspect(main, W / H, srcW, srcH), 0, 0, W, H);
      return;
    case "square": {
      drawBackground(ctx, W, H, draw, srcW, srcH, scratch);
      const side = W;
      put(ctx, draw, fitAspect(main, 1, srcW, srcH), 0, Math.round((H - side) / 2), side, side);
      return;
    }
    case "fit": {
      drawBackground(ctx, W, H, draw, srcW, srcH, scratch);
      const h = Math.round((W * srcH) / srcW);
      draw(ctx, 0, 0, srcW, srcH, 0, Math.round((H - h) / 2), W, h);
      return;
    }
    case "split": {
      const topH = Math.round(H * (seg.camShare ?? 0.42));
      const cam = seg.cam ?? main;
      put(ctx, draw, fitAspect(cam, W / topH, srcW, srcH), 0, 0, W, topH);
      put(ctx, draw, fitAspect(main, W / (H - topH), srcW, srcH), 0, topH, W, H - topH);
      ctx.fillStyle = "rgba(0, 0, 0, 0.85)";
      ctx.fillRect(0, topH - Math.max(1, Math.round(H * 0.001)), W, Math.max(2, Math.round(H * 0.002)));
      return;
    }
  }
}

const ease = (p: number) => p * p * (3 - 2 * p);

/**
 * Dessine la composition à l'instant t. Renvoie false s'il n'y a rien à dessiner.
 * Les instants hors du clip prennent le premier ou le dernier plan.
 */
export function drawComposition(
  ctx: Ctx,
  W: number,
  H: number,
  draw: SourceDraw,
  srcW: number,
  srcH: number,
  c: Composition,
  t: number,
  scratch: Scratch | null,
): boolean {
  const i = segmentIndexAt(c, t);
  if (i < 0) return false;
  const seg = c.segments[i];
  const since = t - seg.start;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
  if (fadesIn(c, i) && since >= 0 && since < TRANSITION_SECONDS) {
    drawSegment(ctx, W, H, draw, srcW, srcH, c.segments[i - 1], t, scratch);
    ctx.save();
    ctx.globalAlpha = ease(since / TRANSITION_SECONDS);
    drawSegment(ctx, W, H, draw, srcW, srcH, seg, t, scratch);
    ctx.restore();
  } else {
    drawSegment(ctx, W, H, draw, srcW, srcH, seg, t, scratch);
  }
  return true;
}

/** Source de dessin : la vidéo du navigateur (aperçus). */
export const videoDraw =
  (video: HTMLVideoElement): SourceDraw =>
  (ctx, sx, sy, sw, sh, dx, dy, dw, dh) =>
    ctx.drawImage(video, sx, sy, sw, sh, dx, dy, dw, dh);
