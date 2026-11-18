/**
 * Géométrie des compositions 9:16 : zones de la source, cadres au bon format, suivi du sujet.
 * Tout est en calcul pur (tests/montage.test.ts) et partagé par l'aperçu et l'export.
 */
import { isPeopleMode, PEOPLE_MODES, type Composition, type CompositionSegment, type Rect } from "../edit-plan";

const PEOPLE_COUNT = PEOPLE_MODES;
import { t } from "../../i18n";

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
  if (seg.mode === "split" || isPeopleMode(seg.mode)) return seg.main;
  const c = trackCenter(seg, t);
  return rectAround(c.x, c.y, seg.main.w, seg.main.h);
}

/**
 * Glissement du cadrage d'une disposition à l'autre (rendu, accroche) : désactivé depuis le
 * 14/11/2026, tous les changements de cadrage sont nets. Mettre à true pour retrouver les transitions.
 */
export const GLIDING = false;

/** Durée des transitions entre deux compositions (fondu), en secondes. */
export const TRANSITION_SECONDS = 0.25;

/**
 * Le plan `i` arrive-t-il en fondu depuis le précédent ? Non s'il commence sur une coupure de
 * l'image (changement de scène) : l'ancien cadrage appliqué à la nouvelle image n'aurait pas de sens.
 */
export const fadesIn = (c: Composition, i: number) => i > 0 && !c.segments[i]?.cut;

/** Part de la hauteur donnée à la webcam dans l'écran partagé (valeur par défaut). */
export const SPLIT_SHARE = 0.42;

/** Marge autour de la webcam que l'écran du bas ne montre jamais (part de sa taille). */
export const SPLIT_CAM_MARGIN = 0.15;

/**
 * Écran partagé : cadre de l'écran du bas (jeu, logiciel, page montrée par le streamer).
 * - il ne montre JAMAIS la webcam (`camView` = zone affichée en haut, plus une marge) :
 *   le streamer n'apparaît qu'une fois ;
 * - il est le plus grand possible (le moins de zoom) au format du panneau ;
 * - il est placé au plus près du centre de l'image, là où se trouve ce que le streamer montre.
 * La webcam étant hors du cadre, celui-ci tient entièrement d'un côté d'elle (à gauche, à droite,
 * au-dessus ou au-dessous) : on essaie les quatre bandes libres et on garde la meilleure.
 * Fixe pour tout le clip (ne dépend que de la webcam) : rien ne bouge ni ne saute.
 * null : aucune place hors de la webcam (écran partagé impossible).
 */
export function splitScreenRect(camView: Rect, srcW: number, srcH: number, camShare = SPLIT_SHARE): Rect | null {
  const max = largestWindow(1080 / (1920 * (1 - camShare)), srcW, srcH);
  const ratio = max.w / max.h;
  const m = { x: camView.w * SPLIT_CAM_MARGIN, y: camView.h * SPLIT_CAM_MARGIN };
  const left = Math.max(0, camView.x - m.x);
  const right = Math.min(1, camView.x + camView.w + m.x);
  const top = Math.max(0, camView.y - m.y);
  const bottom = Math.min(1, camView.y + camView.h + m.y);
  const strips: Rect[] = [
    { x: 0, y: 0, w: left, h: 1 },
    { x: right, y: 0, w: 1 - right, h: 1 },
    { x: 0, y: 0, w: 1, h: top },
    { x: 0, y: bottom, w: 1, h: 1 - bottom },
  ];
  let best: Rect | null = null;
  let bestScore = -1;
  for (const strip of strips) {
    if (strip.w <= 0 || strip.h <= 0) continue;
    const h = Math.min(max.h, strip.h, strip.w / ratio);
    const w = h * ratio;
    const x = clampRange(0.5 - w / 2, strip.x, strip.x + strip.w - w);
    const y = clampRange(0.5 - h / 2, strip.y, strip.y + strip.h - h);
    // La taille d'abord (moins de zoom), puis la proximité du centre.
    const off = Math.hypot(x + w / 2 - 0.5, y + h / 2 - 0.5);
    const score = Math.round(w * h * 1e6) - off;
    if (score > bestScore) {
      bestScore = score;
      best = { x, y, w, h };
    }
  }
  // Webcam qui couvre toute l'image (cas théorique) : pas d'écran à montrer, pas d'écran partagé.
  return best;
}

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
  // La scène repérée reste attachée au plan (coupure gardée dans la timeline).
  const base = {
    start: seg.start,
    end: seg.end,
    mode,
    reason: t.montageReasons.manual,
    ...(seg.scene ? { scene: seg.scene } : {}),
    ...(seg.cut ? { cut: true } : {}),
    // Personnes repérées dans le plan : gardées, pour pouvoir y revenir.
    ...(seg.people ? { people: seg.people } : {}),
  };
  if (mode === "fit") return { ...base, main: { x: 0, y: 0, w: 1, h: 1 } };
  if (isPeopleMode(mode)) {
    // Possible seulement si le moteur a repéré le bon nombre de personnes dans ce plan.
    if (seg.people?.length !== PEOPLE_COUNT[mode]) return seg;
    return { ...base, main: seg.people[0] };
  }
  if (mode === "split") {
    // Même cadre que le montage automatique : l'écran, sans la webcam (le plan d'origine peut être
    // un gros plan sur la webcam).
    const screen = cam && splitScreenRect(cam, srcW, srcH);
    if (!cam || !screen) return seg;
    return { ...base, main: screen, cam, camShare: SPLIT_SHARE };
  }
  const win = largestWindow(mode === "full" ? 9 / 16 : 1, srcW, srcH);
  return { ...base, main: rectAround(c.x, c.y, win.w, win.h), track: seg.track };
}

/**
 * Cases des compositions à plusieurs personnes, en fractions de l'image 9:16 (x, y, w, h), dans
 * l'ordre des personnes du segment (CompositionSegment.people). Partagées par le moteur (taille de
 * chaque case) et le rendu (aperçu, export).
 */
export const PEOPLE_CELLS: Record<keyof typeof PEOPLE_MODES, Rect[]> = {
  duo: [
    { x: 0, y: 0, w: 1, h: 0.5 },
    { x: 0, y: 0.5, w: 1, h: 0.5 },
  ],
  trio: [
    { x: 0, y: 0, w: 1, h: 0.5 },
    { x: 0, y: 0.5, w: 0.5, h: 0.5 },
    { x: 0.5, y: 0.5, w: 0.5, h: 0.5 },
  ],
  quad: [
    { x: 0, y: 0, w: 0.5, h: 0.5 },
    { x: 0.5, y: 0, w: 0.5, h: 0.5 },
    { x: 0, y: 0.5, w: 0.5, h: 0.5 },
    { x: 0.5, y: 0.5, w: 0.5, h: 0.5 },
  ],
};

/** Zone de webcam connue dans la composition (repérée par le moteur), sinon null. */
export const camOf = (c: Composition): Rect | null => c.cam ?? c.segments.find((s) => s.cam)?.cam ?? null;

/**
 * La composition avec le plan `index` passé à une autre composition (choix à la main, depuis le
 * panneau Montage ou la timeline) : même centre, bon format ; le montage devient « modifié à la
 * main » (jamais remplacé par un recalcul automatique).
 */
export function withSegmentMode(
  c: Composition,
  index: number,
  mode: CompositionSegment["mode"],
  srcW: number,
  srcH: number,
): Composition {
  const cam = camOf(c);
  const segments = c.segments.map((s, k) => (k === index ? retarget(s, mode, srcW, srcH, cam) : s));
  return { ...c, segments, auto: false };
}

/**
 * Coupure déplacée à la main (de `from` à `to`) : la limite de cadrage qui était dessus la suit,
 * pour que le cadrage change toujours pile au changement de plan. Sans limite à cet instant (même
 * cadrage de part et d'autre), ou si le déplacement effacerait un plan de cadrage : inchangée.
 */
export function moveSegmentBoundary(c: Composition, from: number, to: number): Composition {
  const i = c.segments.findIndex((s, k) => k > 0 && Math.abs(s.start - from) < 0.02);
  if (i <= 0) return c;
  const prev = c.segments[i - 1];
  const seg = c.segments[i];
  if (to <= prev.start + 0.02 || to >= seg.end - 0.02) return c;
  const segments = c.segments.slice();
  segments[i - 1] = { ...prev, end: to };
  segments[i] = { ...seg, start: to };
  return { ...c, segments };
}

/** Cadrages utilisés entre `start` et `end` (dans l'ordre, sans doublon). */
export function modesIn(c: Composition, start: number, end: number): CompositionSegment["mode"][] {
  const out: CompositionSegment["mode"][] = [];
  for (const s of c.segments) if (s.end > start + 1e-6 && s.start < end - 1e-6 && !out.includes(s.mode)) out.push(s.mode);
  return out;
}

/**
 * La composition avec le cadrage `mode` sur toute la plage [start, end] (un plan ou une scène,
 * choix fait à la main) : les plans de cadrage sont coupés aux bornes de la plage, ceux de
 * l'intérieur passent au nouveau cadrage, puis ceux qui se suivent avec le même cadrage choisi à
 * la main sont réunis. Le montage devient « modifié à la main ».
 */
export function withRangeMode(
  c: Composition,
  start: number,
  end: number,
  mode: CompositionSegment["mode"],
  srcW: number,
  srcH: number,
): Composition {
  const cam = camOf(c);
  const pieces: CompositionSegment[] = [];
  for (const s of c.segments) {
    const cuts = [s.start, ...[start, end].filter((x) => x > s.start + 1e-6 && x < s.end - 1e-6), s.end];
    for (let k = 0; k + 1 < cuts.length; k++) {
      const piece: CompositionSegment = { ...s, start: cuts[k], end: cuts[k + 1] };
      // Le morceau qui commence au milieu d'un plan de cadrage n'est pas une coupure de l'image.
      if (k > 0) delete piece.cut;
      pieces.push(piece);
    }
  }
  const inside = (s: CompositionSegment) => s.start >= start - 1e-6 && s.end <= end + 1e-6;
  const changed = pieces.map((s) => (inside(s) ? retarget(s, mode, srcW, srcH, cam) : s));
  // Morceaux voisins identiques (même cadrage choisi à la main, sans coupure entre eux) : réunis.
  const merged: CompositionSegment[] = [];
  for (const s of changed) {
    const last = merged[merged.length - 1];
    if (last && inside(last) && inside(s) && last.mode === s.mode && !s.cut && last.reason === s.reason) {
      merged[merged.length - 1] = { ...last, end: s.end, ...(last.track && s.track ? { track: [...last.track, ...s.track] } : {}) };
    } else merged.push(s);
  }
  return { ...c, segments: merged, auto: false };
}
