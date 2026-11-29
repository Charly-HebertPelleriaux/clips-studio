/**
 * Rendu d'une composition 9:16 à un instant : la même fonction dessine l'aperçu (vidéo du
 * navigateur) et chaque image de l'export (images décodées par Mediabunny).
 *
 * - full : cadre 9:16 qui suit le sujet ;
 * - square : carré net au centre, sur le même plan agrandi et flouté ;
 * - fit : image entière à pleine largeur, sur fond flouté ;
 * - split (Gameplay) : webcam en haut, jeu en bas, séparés par un fin trait ;
 * - screen (Screen Share) : streamer en haut (bande plus haute), écran montré en bas ;
 * - duo, trio, quad : une case par personne (geometry.ts › PEOPLE_CELLS), séparées par des traits fins.
 * Changement de composition : NET, pile au changement de plan (transitions annulées le 14/11/2026,
 * demande du porteur). Le glissement d'une disposition à l'autre reste écrit (GLIDING) : les zones
 * glissaient vers leur nouvelle place (0,25 s, ou toute la durée d'une transition de la source).
 */
import type { Composition, CompositionSegment, Rect } from "../edit-plan";
import { camBand, fadesIn, fitAspect, GLIDING, mainRectAt, PEOPLE_CELLS, segmentIndexAt, TRANSITION_SECONDS, type PixelRect } from "./geometry";
import { punchZoom, zoomRect } from "./punch";

const WHOLE: Rect = { x: 0, y: 0, w: 1, h: 1 };

export { GLIDING };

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

/** Fond : le plan entier (sans ses bandes noires), agrandi pour couvrir l'écran, flouté et assombri. */
function drawBackground(ctx: Ctx, W: number, H: number, draw: SourceDraw, srcW: number, srcH: number, scratch: Scratch | null, picture: Rect = WHOLE) {
  const cover = fitAspect(picture, W / H, srcW, srcH);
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

/**
 * Une zone de l'image finale (x, y, w, h) et la partie de la source qu'elle montre. Rôle : ce que
 * montre la zone (webcam, écran du direct, ou sujet d'une vidéo ordinaire), pour qu'un changement de
 * cadrage fasse glisser chaque chose vers sa nouvelle place.
 */
interface Panel {
  role: "cam" | "screen" | "main";
  x: number;
  y: number;
  w: number;
  h: number;
  src: PixelRect;
}

interface Layout {
  panels: Panel[];
  /** Fond flouté (carré, image entière). */
  blurred: boolean;
  /** Partie de la source floutée en fond : l'image utile (sans bandes noires) ; absente : toute l'image. */
  backdrop?: Rect;
  /** Écran partagé : hauteur du trait entre la webcam et l'écran. */
  line?: number;
  /** Plusieurs personnes : traits fins entre les cases (pixels de l'image finale). */
  dividers?: { x: number; y: number; w: number; h: number }[];
}

/** Disposition d'un segment à l'instant t sur toute l'image W × H (`zoom` : temps fort, plein écran seulement). */
function layoutOf(seg: CompositionSegment, t: number, W: number, H: number, srcW: number, srcH: number, zoom = 1, picture?: Rect): Layout {
  const main = seg.mode === "full" ? zoomRect(mainRectAt(seg, t), zoom) : mainRectAt(seg, t);
  const role = seg.scene === "camera" ? "cam" : seg.scene === "screen" ? "screen" : "main";
  switch (seg.mode) {
    case "full":
      return { blurred: false, panels: [{ role, x: 0, y: 0, w: W, h: H, src: fitAspect(main, W / H, srcW, srcH) }] };
    case "square": {
      const side = W;
      return { blurred: true, backdrop: picture, panels: [{ role, x: 0, y: Math.round((H - side) / 2), w: side, h: side, src: fitAspect(main, 1, srcW, srcH) }] };
    }
    case "fit": {
      // Image entière, ou l'image utile quand la source porte des bandes noires (seg.main).
      const src = { left: seg.main.x * srcW, top: seg.main.y * srcH, width: seg.main.w * srcW, height: seg.main.h * srcH };
      const h = Math.min(H, Math.round((W * src.height) / src.width));
      return { blurred: true, backdrop: picture ?? seg.main, panels: [{ role, x: 0, y: Math.round((H - h) / 2), w: W, h, src }] };
    }
    case "split":
    case "screen": {
      // Webcam en haut, écran en bas (Screen Share : bande de la webcam plus haute).
      const band = camBand(seg);
      const camY = Math.round(H * band.top);
      const camH = Math.round(H * band.height);
      const screenY = band.top > 0 ? 0 : camH;
      const screenH = H - camH;
      const cam = seg.cam ?? main;
      return {
        blurred: false,
        line: band.top > 0 ? camY : camH,
        panels: [
          { role: "cam", x: 0, y: camY, w: W, h: camH, src: fitAspect(cam, W / camH, srcW, srcH) },
          { role: "screen", x: 0, y: screenY, w: W, h: screenH, src: fitAspect(main, W / screenH, srcW, srcH) },
        ],
      };
    }
    case "duo":
    case "trio":
    case "quad": {
      // Une case par personne (geometry.ts › PEOPLE_CELLS), chacune remplie par sa zone de la source.
      const cells = PEOPLE_CELLS[seg.mode];
      const people = seg.people ?? [];
      const px = (c: Rect) => ({ x: Math.round(c.x * W), y: Math.round(c.y * H), w: Math.round(c.w * W), h: Math.round(c.h * H) });
      const thin = Math.max(2, Math.round(H * 0.002));
      return {
        blurred: false,
        panels: cells.map((cell, i) => {
          const p = px(cell);
          return { role: "main" as const, ...p, src: fitAspect(people[i] ?? main, p.w / p.h, srcW, srcH) };
        }),
        // Traits entre les cases : un horizontal au milieu, un vertical dans les rangées à deux cases.
        dividers: [
          { x: 0, y: Math.round(H / 2) - thin / 2, w: W, h: thin },
          ...(seg.mode === "trio" ? [{ x: Math.round(W / 2) - thin / 2, y: Math.round(H / 2), w: thin, h: H - Math.round(H / 2) }] : []),
          ...(seg.mode === "quad" ? [{ x: Math.round(W / 2) - thin / 2, y: 0, w: thin, h: H }] : []),
        ],
      };
    }
  }
}

function drawLayout(ctx: Ctx, W: number, H: number, draw: SourceDraw, srcW: number, srcH: number, l: Layout, scratch: Scratch | null, blur = l.blurred ? 1 : 0, lineAlpha = 1) {
  // Défaut du canevas « low » (bilinéaire) : webcam agrandie 2 à 3× pixelisée, jeu réduit crénelé.
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  if (blur > 0) {
    ctx.save();
    ctx.globalAlpha = blur;
    drawBackground(ctx, W, H, draw, srcW, srcH, scratch, l.backdrop);
    ctx.restore();
  }
  for (const p of l.panels) if (p.w >= 1 && p.h >= 1) put(ctx, draw, p.src, p.x, p.y, p.w, p.h);
  if (l.dividers?.length) {
    ctx.save();
    ctx.fillStyle = "rgba(0, 0, 0, 0.85)";
    for (const d of l.dividers) ctx.fillRect(d.x, d.y, d.w, d.h);
    ctx.restore();
  }
  if (l.line !== undefined && lineAlpha > 0) {
    ctx.save();
    ctx.globalAlpha = lineAlpha;
    ctx.fillStyle = "rgba(0, 0, 0, 0.85)";
    ctx.fillRect(0, l.line - Math.max(1, Math.round(H * 0.001)), W, Math.max(2, Math.round(H * 0.002)));
    ctx.restore();
  }
}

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
  drawLayout(ctx, W, H, draw, srcW, srcH, layoutOf(seg, t, W, H, srcW, srcH), scratch);
}

const ease = (p: number) => p * p * (3 - 2 * p);
const mix = (a: number, b: number, p: number) => a + (b - a) * p;

/** Partie de la source entre deux autres, au format de la zone qui la montre (sans déformer). */
function mixSource(a: PixelRect, b: PixelRect, p: number, aspect: number, srcW: number, srcH: number): PixelRect {
  const cx = mix(a.left + a.width / 2, b.left + b.width / 2, p);
  const cy = mix(a.top + a.height / 2, b.top + b.height / 2, p);
  const area = mix(a.width, b.width, p) * mix(a.height, b.height, p);
  let width = Math.sqrt(area * aspect);
  let height = width / aspect;
  const shrink = Math.min(1, srcW / width, srcH / height);
  width *= shrink;
  height *= shrink;
  return {
    left: Math.min(srcW - width, Math.max(0, cx - width / 2)),
    top: Math.min(srcH - height, Math.max(0, cy - height / 2)),
    width,
    height,
  };
}

/**
 * Passage progressif d'une disposition à l'autre (p de 0 à 1) : chaque zone glisse et change de
 * taille vers sa nouvelle place, la partie montrée de la source suit (la webcam qui devient plein
 * écran grandit, l'écran remonte en carré…) ; une zone qui n'existe que d'un côté se replie vers son
 * bord ou s'ouvre depuis lui ; le fond flouté apparaît ou disparaît en fondu.
 */
function morphLayouts(a: Layout, b: Layout, p: number, H: number, srcW: number, srcH: number): { layout: Layout; blur: number; lineAlpha: number } {
  const used = new Set<number>();
  // Même rôle de part et d'autre (la webcam reste la webcam) ; sinon, s'il n'y a qu'une zone d'un
  // côté ou de l'autre, la plus grande des zones libres.
  const pairOf = (q: Panel): number => {
    const free = a.panels.map((_, i) => i).filter((i) => !used.has(i));
    const same = free.find((i) => a.panels[i].role === q.role && q.role !== "main");
    if (same !== undefined) return same;
    if (q.role !== "main" && a.panels.length > 1 && b.panels.length > 1) return -1;
    if (q.role !== "main" && a.panels.some((x) => x.role === q.role)) return -1;
    return free.reduce((best, i) => (best < 0 || a.panels[i].w * a.panels[i].h > a.panels[best].w * a.panels[best].h ? i : best), -1);
  };
  const collapse = (q: Panel, toward: Panel): Panel => {
    // Bord le plus proche de la zone (haut ou bas de l'image) : la zone s'y replie.
    const top = q.y + q.h / 2 < H / 2;
    return { ...q, y: top ? 0 : H, h: 0, src: toward.src };
  };
  const panels: Panel[] = [];
  const pairs: [Panel, Panel][] = [];
  for (const q of b.panels) {
    const k = pairOf(q);
    if (k >= 0) {
      used.add(k);
      pairs.push([a.panels[k], q]);
    } else pairs.push([collapse(q, q), q]);
  }
  a.panels.forEach((q, i) => {
    if (!used.has(i)) pairs.unshift([q, collapse(q, q)]);
  });
  for (const [x, y] of pairs) {
    const w = mix(x.w, y.w, p);
    const h = mix(x.h, y.h, p);
    panels.push({
      role: y.role,
      x: mix(x.x, y.x, p),
      y: mix(x.y, y.y, p),
      w,
      h,
      src: h >= 1 && w >= 1 ? mixSource(x.src, y.src, p, w / h, srcW, srcH) : y.src,
    });
  }
  // Le trait de l'écran partagé suit le bas de la zone de la webcam.
  const cam = panels.find((x) => x.role === "cam");
  const line = cam ? cam.y + cam.h : a.line !== undefined && b.line !== undefined ? mix(a.line, b.line, p) : (a.line ?? b.line);
  const lineAlpha = a.line !== undefined && b.line !== undefined ? 1 : a.line !== undefined ? 1 - p : p;
  return { layout: { panels, blurred: a.blurred || b.blurred, line }, blur: mix(a.blurred ? 1 : 0, b.blurred ? 1 : 0, p), lineAlpha };
}

/**
 * Transition de la source (fondu, volet, glissé, webcam qui s'agrandit…) au début du segment i :
 * le cadrage change avec elle, sur toute sa durée, au lieu de changer net au milieu (l'ancien
 * cadrage appliqué aux images de transition, puis un saut). L'intervalle mesuré est un peu élargi :
 * les premières et dernières images d'une transition changent peu mais la montrent déjà.
 */
export function blendAt(c: Composition, i: number): { from: number; to: number } | null {
  if (i <= 0 || i >= c.segments.length) return null;
  const seg = c.segments[i];
  const prev = c.segments[i - 1];
  const shot = c.structure?.shots.find(
    (s) => s.transitionStart !== undefined && s.transitionEnd !== undefined && seg.start >= s.transitionStart - 0.2 && seg.start <= s.transitionEnd + 0.2,
  );
  if (!shot) return null;
  const pad = Math.min(0.2, (shot.transitionEnd! - shot.transitionStart!) / 2);
  let from = Math.min(shot.transitionStart! - pad, seg.start - TRANSITION_SECONDS / 2);
  let to = Math.max(shot.transitionEnd! + pad, seg.start + TRANSITION_SECONDS / 2);
  from = Math.max(from, prev.start + (prev.end - prev.start) / 2);
  to = Math.min(to, seg.start + (seg.end - seg.start) / 2);
  return to - from > 0.04 ? { from, to } : null;
}

/** Plan du découpage où commence le segment i (celui dont la transition l'entoure, sinon celui qui le contient). */
function shotOf(c: Composition, i: number) {
  const shots = c.structure?.shots;
  if (!shots || i <= 0 || i >= c.segments.length) return null;
  const t = c.segments[i].start;
  return (
    shots.find((s) => (s.transitionStart !== undefined && s.transitionEnd !== undefined && t >= s.transitionStart - 0.2 && t <= s.transitionEnd + 0.2) || Math.abs(t - s.start) <= 0.2) ??
    shots.find((s) => t >= s.start && t < s.end) ??
    null
  );
}

/** Le segment i arrive-t-il en glissant (transition de la source ou changement de cadrage sans coupure) ? */
export function glidesIn(c: Composition, i: number, glide = GLIDING): boolean {
  return glide && i > 0 && i < c.segments.length && (blendAt(c, i) !== null || fadesIn(c, i));
}

/** Transitions retirées à la main pour le plan où commence le segment i : changement net. */
const transitionOff = (c: Composition, i: number) => Boolean(shotOf(c, i)?.noTransition);

/**
 * Changement de cadrage en cours à l'instant t : segments de départ et d'arrivée, et avancement.
 * - transition de la source : sur toute sa durée ;
 * - changement de cadrage sans coupure de l'image : TRANSITION_SECONDS après le début du segment ;
 * - coupure franche, ou transitions retirées à la main pour ce plan : aucun (changement net).
 */
export function changeAt(c: Composition, t: number, glide = GLIDING): { a: number; b: number; p: number } | null {
  if (!glide) return null;
  const i = segmentIndexAt(c, t);
  if (i < 0) return null;
  const coming = transitionOff(c, i + 1) ? null : blendAt(c, i + 1);
  if (coming && t >= coming.from) return { a: i, b: i + 1, p: (t - coming.from) / (coming.to - coming.from) };
  if (transitionOff(c, i)) return null;
  const arrived = blendAt(c, i);
  if (arrived) return t < arrived.to ? { a: i - 1, b: i, p: (t - arrived.from) / (arrived.to - arrived.from) } : null;
  const since = t - c.segments[i].start;
  if (fadesIn(c, i) && since >= 0 && since < TRANSITION_SECONDS) return { a: i - 1, b: i, p: since / TRANSITION_SECONDS };
  return null;
}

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
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
  const change = changeAt(c, t);
  const zoom = punchZoom(c.punch?.times, t);
  if (change) {
    const a = layoutOf(c.segments[change.a], t, W, H, srcW, srcH, zoom, c.picture);
    const b = layoutOf(c.segments[change.b], t, W, H, srcW, srcH, zoom, c.picture);
    const m = morphLayouts(a, b, ease(Math.max(0, Math.min(1, change.p))), H, srcW, srcH);
    drawLayout(ctx, W, H, draw, srcW, srcH, { ...m.layout, backdrop: c.picture }, scratch, m.blur, m.lineAlpha);
  } else {
    drawLayout(ctx, W, H, draw, srcW, srcH, layoutOf(c.segments[i], t, W, H, srcW, srcH, zoom, c.picture), scratch);
  }
  return true;
}

/** Source de dessin : la vidéo du navigateur (aperçus). */
export const videoDraw =
  (video: HTMLVideoElement): SourceDraw =>
  (ctx, sx, sy, sw, sh, dx, dy, dw, dh) =>
    ctx.drawImage(video, sx, sy, sw, sh, dx, dy, dw, dh);
