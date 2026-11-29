/**
 * Géométrie des compositions 9:16 : zones de la source, cadres au bon format, suivi du sujet.
 * Tout est en calcul pur (tests/montage.test.ts) et partagé par l'aperçu et l'export.
 */
import { isCamMode, isPeopleMode, PEOPLE_MODES, type Composition, type CompositionSegment, type Rect } from "../edit-plan";
import { t } from "../../i18n";
import { segmentInPicture } from "./letterbox";

const PEOPLE_COUNT = PEOPLE_MODES;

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

/**
 * Plus grand cadre au format `aspect` (largeur / hauteur, en pixels) contenu DANS `zone`, centré
 * sur `at` (la tête du streamer), sinon sur la zone : on rogne, on n'élargit jamais (la webcam
 * montrée ne déborde pas sur le jeu).
 */
export function insideAspect(zone: Rect, aspect: number, srcW: number, srcH: number, at?: { x: number; y: number } | null): Rect {
  let w = zone.w;
  let h = (w * srcW) / aspect / srcH;
  if (h > zone.h) {
    h = zone.h;
    w = (h * srcH * aspect) / srcW;
  }
  const cx = at?.x ?? zone.x + zone.w / 2;
  const cy = at?.y ?? zone.y + zone.h / 2;
  return { x: clampRange(cx - w / 2, zone.x, zone.x + zone.w - w), y: clampRange(cy - h / 2, zone.y, zone.y + zone.h - h), w, h };
}

/** Centre de la tête (cheveux compris) d'un visage, s'il est dans la webcam : là où rogner la webcam. */
export function headIn(zone: Rect, f: { cx: number; cy: number; h: number } | null | undefined): { x: number; y: number } | null {
  if (!f || f.cx < zone.x || f.cx > zone.x + zone.w || f.cy < zone.y || f.cy > zone.y + zone.h) return null;
  return { x: f.cx, y: f.cy - f.h * 0.1 };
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
  if (isCamMode(seg.mode) || isPeopleMode(seg.mode)) return seg.main;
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

/**
 * Gameplay (composition `split`) : part de la hauteur donnée à la webcam, en haut (un tiers
 * environ ; 0,42 avant le moteur 17). Le jeu occupe le reste, en bas.
 */
export const SPLIT_SHARE = 0.35;

/**
 * Screen Share (composition `screen`) : part de la hauteur donnée au streamer (webcam), en haut :
 * plus haute qu'en Gameplay, pour une webcam qui ne tient pas dans un tiers. L'écran montré
 * occupe le reste, en bas.
 */
export const SCREEN_CAM_SHARE = 0.45;

/** Part de la hauteur donnée à la webcam selon la disposition. */
export const camShareOf = (mode: "split" | "screen") => (mode === "screen" ? SCREEN_CAM_SHARE : SPLIT_SHARE);

/** Zone de la webcam à l'écran (fractions de l'image 9:16) : toujours en haut (Gameplay et Screen Share). */
export function camBand(seg: Pick<CompositionSegment, "mode" | "camShare">): { top: number; height: number } {
  return { top: 0, height: seg.camShare ?? camShareOf(seg.mode === "screen" ? "screen" : "split") };
}

/** Case d'une personne : hauteur de la source montrée (tête et épaules), en hauteurs de visage. */
export const PERSON_HEIGHT = 3.2;

/** Zone de la source montrée pour une personne, au format de sa case : tête et épaules, visage en haut. */
export function personRect(f: { cx: number; cy: number; h: number }, aspect: number, srcW: number, srcH: number): Rect {
  let h = Math.min(1, f.h * PERSON_HEIGHT);
  let w = (h * aspect * srcH) / srcW;
  if (w > 1) {
    w = 1;
    h = (w * srcW) / (aspect * srcH);
  }
  return rectAround(f.cx, f.cy + h * 0.12, w, h);
}

/**
 * Personnes placées dans les cases d'une composition à plusieurs personnes. `persons` est donné de
 * la plus importante à la moins importante : on garde les N premières (N = nombre de cases), puis :
 * - trio : la plus importante en haut, les deux autres en bas, de gauche à droite ;
 * - duo, quad : de gauche à droite (comme on les voit dans la source).
 * null s'il y a moins de personnes que de cases.
 */
export function seatPeople<T extends { cx: number }>(mode: keyof typeof PEOPLE_MODES, persons: readonly T[]): T[] | null {
  const n = PEOPLE_COUNT[mode];
  if (persons.length < n) return null;
  const kept = persons.slice(0, n);
  const byX = (list: T[]) => [...list].sort((a, b) => a.cx - b.cx);
  return mode === "trio" ? [kept[0], ...byX(kept.slice(1))] : byX(kept);
}

/** Zones de la source de chaque case (format des cases à l'export 1080 × 1920). */
export function peopleRects(mode: keyof typeof PEOPLE_MODES, persons: readonly { cx: number; cy: number; h: number }[], srcW: number, srcH: number): Rect[] | null {
  const seated = seatPeople(mode, persons);
  if (!seated) return null;
  return PEOPLE_CELLS[mode].map((cell, i) => personRect(seated[i], (cell.w * 1080) / (cell.h * 1920), srcW, srcH));
}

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
 * reste tel quel. `head` : webcam montrée par le moteur (calée sur la tête), où centrer le rognage.
 */
export function retarget(
  seg: CompositionSegment,
  mode: CompositionSegment["mode"],
  srcW: number,
  srcH: number,
  cam: Rect | null,
  head: Rect | null = null,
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
    ...(seg.persons ? { persons: seg.persons } : {}),
  };
  if (mode === "fit") return { ...base, main: { x: 0, y: 0, w: 1, h: 1 } };
  if (isPeopleMode(mode)) {
    // Possible seulement si le moteur a repéré assez de personnes dans ce plan (les plus
    // importantes sont gardées s'il y en a plus que de cases).
    const people = seg.persons ? peopleRects(mode, seg.persons, srcW, srcH) : seg.people?.length === PEOPLE_COUNT[mode] ? seg.people : null;
    if (!people) return seg;
    return { ...base, main: people[0], people };
  }
  if (isCamMode(mode)) {
    // Même cadre que le montage automatique : l'écran, sans la webcam (le plan d'origine peut être
    // un gros plan sur la webcam).
    const camShare = camShareOf(mode);
    const screen = cam && splitScreenRect(cam, srcW, srcH, camShare);
    if (!cam || !screen) return seg;
    // Rognage centré là où le moteur avait placé la webcam montrée (déjà calée sur la tête).
    const shown = seg.cam ?? head;
    const at = shown ? { x: shown.x + shown.w / 2, y: shown.y + shown.h / 2 } : null;
    return { ...base, main: screen, cam: insideAspect(cam, 1080 / (1920 * camShare), srcW, srcH, at), camShare };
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
 * Webcam entière repérée (moteur 17), sinon la zone montrée en haut de l'écran partagé : sert à
 * passer un plan en Gameplay ou en Screen Share à la main (chaque disposition rogne à son format).
 */
export const webcamOf = (c: Composition): Rect | null => c.webcam ?? camOf(c);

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
  const cam = webcamOf(c);
  const segments = c.segments.map((s, k) => (k === index ? segmentInPicture(retarget(s, mode, srcW, srcH, cam, camOf(c)), c.picture) : s));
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
  const cam = webcamOf(c);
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
  const changed = pieces.map((s) => (inside(s) ? segmentInPicture(retarget(s, mode, srcW, srcH, cam, camOf(c)), c.picture) : s));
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
