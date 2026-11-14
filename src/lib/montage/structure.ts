/**
 * Découpage hiérarchique de l'extrait : PLANS (moteur 1, shots.ts) regroupés en SCÈNES
 * narratives (moteur 2, narrative.ts), contrôle qualité, et corrections à la main.
 *
 * Le découpage est une liste de plans, dans l'ordre et sans trou (la fin d'un plan = le début du
 * suivant), chacun marqué s'il commence une scène. Les scènes en découlent : chaque plan appartient
 * à exactement une scène. Rien n'est jamais retiré de la vidéo : ce ne sont que des instants.
 *
 * Les corrections (diviser, fusionner, déplacer une coupure, séparer ou réunir des scènes) rendent
 * le découpage « corrigé » : il n'est plus remplacé par une nouvelle analyse sans confirmation, et
 * le découpage automatique d'origine reste gardé pour pouvoir le rétablir.
 *
 * Calcul pur (tests/structure.test.ts).
 */
import { MONTAGE_ENGINE, type SceneReason, type SceneSensitivity, type SceneStructure, type StructureShot } from "../edit-plan";
import { describeShots, groupScenes, type ShotDescriptor } from "./narrative";
import type { FrameFeatures, ShotDetection } from "./shots";

/** Plus court plan qu'une correction à la main peut créer (s). */
export const MIN_MANUAL_SHOT = 0.1;

/** Une scène, déduite du découpage. */
export interface DerivedScene {
  index: number;
  start: number;
  end: number;
  /** Plans de la scène (indices, bornes comprises). */
  first: number;
  last: number;
  reason: SceneReason;
  confidence: number;
}

/**
 * Découpage automatique à partir de la détection des plans (moteur 1) et du regroupement en
 * scènes (moteur 2), borné à l'extrait [start, end].
 */
export function buildStructure(
  frames: readonly FrameFeatures[],
  detection: ShotDetection,
  start: number,
  end: number,
  sensitivity: SceneSensitivity = "balanced",
  faces?: (start: number, end: number) => { count: number; size: number } | undefined,
): SceneStructure {
  const shots: StructureShot[] = [{ start, end, confidence: 1 }];
  for (const b of detection.boundaries) {
    if (b.t <= start + 1e-6 || b.t >= end - 1e-6) continue;
    shots[shots.length - 1].end = b.t;
    shots.push({
      start: b.t,
      end,
      transition: b.kind,
      ...(b.from !== undefined && b.to !== undefined ? { transitionStart: b.from, transitionEnd: b.to } : {}),
      confidence: round(b.confidence),
    });
  }
  const descriptors: ShotDescriptor[] = describeShots(frames, shots, faces);
  const scenes = groupScenes(
    shots.map((s) => ({ start: s.start, end: s.end, transition: s.transition })),
    descriptors,
    sensitivity,
  );
  for (const sc of scenes) shots[sc.first].scene = { reason: sc.reason, confidence: round(sc.confidence) };
  const structure: SceneStructure = { version: 1, engine: MONTAGE_ENGINE, sensitivity, fps: Math.round(detection.fps * 1000) / 1000, shots, edited: false };
  return normalize(structure, start, end);
}

const round = (x: number) => Math.round(x * 100) / 100;
const cloneShots = (shots: readonly StructureShot[]) => shots.map((s) => ({ ...s, ...(s.scene ? { scene: { ...s.scene } } : {}) }));

/** Scènes du découpage (chaque plan dans exactement une scène). */
export function scenesOf(s: SceneStructure): DerivedScene[] {
  const out: DerivedScene[] = [];
  s.shots.forEach((shot, k) => {
    if (k === 0 || shot.scene) {
      out.push({
        index: out.length,
        start: shot.start,
        end: shot.end,
        first: k,
        last: k,
        reason: k === 0 ? "start" : (shot.scene?.reason ?? "place"),
        confidence: k === 0 ? 1 : (shot.scene?.confidence ?? 1),
      });
    } else {
      const last = out[out.length - 1];
      last.last = k;
      last.end = shot.end;
    }
  });
  return out;
}

/** Scène qui contient le plan `k`. */
export const sceneOfShot = (s: SceneStructure, k: number) => scenesOf(s).find((sc) => k >= sc.first && k <= sc.last) ?? null;

/** Plan affiché à l'instant t (le premier avant le début, le dernier après la fin). */
export function shotIndexAt(s: SceneStructure, t: number): number {
  for (let k = s.shots.length - 1; k >= 0; k--) if (t >= s.shots[k].start - 1e-9) return k;
  return 0;
}

// ---------------------------------------------------------------------------------------------
// Contrôle qualité.
// ---------------------------------------------------------------------------------------------

export interface StructureIssue {
  kind: "empty" | "bounds" | "order" | "gap" | "overlap" | "tiny" | "scene";
  shot?: number;
  message: string;
}

/**
 * Vérifie le découpage : plans dans l'ordre chronologique, sans trou ni chevauchement, couvrant
 * exactement l'extrait [start, end] (la vidéo se reconstruit sans perte), aucun plan vide, le
 * premier plan commence une scène.
 */
export function checkStructure(s: SceneStructure, start: number, end: number, eps = 1e-3): StructureIssue[] {
  const issues: StructureIssue[] = [];
  const shots = s.shots;
  if (!shots.length) return [{ kind: "empty", message: "aucun plan" }];
  if (Math.abs(shots[0].start - start) > eps) issues.push({ kind: "bounds", shot: 0, message: `le premier plan commence à ${shots[0].start} au lieu de ${start}` });
  if (Math.abs(shots[shots.length - 1].end - end) > eps)
    issues.push({ kind: "bounds", shot: shots.length - 1, message: `le dernier plan finit à ${shots[shots.length - 1].end} au lieu de ${end}` });
  shots.forEach((x, k) => {
    if (!(x.end > x.start)) issues.push({ kind: "order", shot: k, message: `plan ${k + 1} vide ou à l'envers` });
    else if (x.end - x.start < MIN_MANUAL_SHOT - eps) issues.push({ kind: "tiny", shot: k, message: `plan ${k + 1} de ${(x.end - x.start).toFixed(3)} s` });
    if (k > 0) {
      const gap = x.start - shots[k - 1].end;
      if (gap > eps) issues.push({ kind: "gap", shot: k, message: `trou de ${gap.toFixed(3)} s avant le plan ${k + 1}` });
      if (gap < -eps) issues.push({ kind: "overlap", shot: k, message: `chevauchement de ${(-gap).toFixed(3)} s avant le plan ${k + 1}` });
      if (x.start < shots[k - 1].start - eps) issues.push({ kind: "order", shot: k, message: `plan ${k + 1} avant le plan ${k}` });
    }
  });
  return issues;
}

/**
 * Remet le découpage en ordre (après une correction ou un changement des bornes de l'extrait) :
 * borné à [start, end], plans contigus, plans vides retirés, premier plan = début de scène.
 */
export function normalize(s: SceneStructure, start: number, end: number): SceneStructure {
  let shots = cloneShots(s.shots)
    .filter((x) => x.end > start + 1e-6 && x.start < end - 1e-6)
    .sort((a, b) => a.start - b.start);
  if (!shots.length) shots = [{ start, end, confidence: 1 }];
  shots[0].start = start;
  for (let k = 1; k < shots.length; k++) shots[k - 1].end = shots[k].start;
  shots[shots.length - 1].end = end;
  // Plans devenus vides (bornes de l'extrait déplacées) : rattachés au précédent.
  shots = shots.filter((x, k) => k === 0 || x.end - x.start > 1e-6);
  for (let k = 1; k < shots.length; k++) shots[k - 1].end = shots[k].start;
  shots[shots.length - 1].end = end;
  const first = shots[0];
  first.scene = { reason: "start", confidence: 1 };
  delete first.transition;
  delete first.transitionStart;
  delete first.transitionEnd;
  first.confidence = 1;
  return { ...s, shots };
}

// ---------------------------------------------------------------------------------------------
// Corrections à la main (non destructives : de nouveaux instants, la vidéo ne change pas).
// ---------------------------------------------------------------------------------------------

/**
 * Le découpage devient « corrigé » ; l'automatique d'origine est gardé pour le rétablir. Des
 * corrections qui se compensent (une image à droite puis une à gauche, une scène ajoutée puis
 * retirée…) ramènent exactement l'automatique : le découpage n'est alors plus « corrigé ».
 */
function edited(s: SceneStructure, shots: StructureShot[]): SceneStructure {
  const start = s.shots[0].start;
  const end = s.shots[s.shots.length - 1].end;
  const auto = s.auto ?? cloneShots(s.shots);
  const next = normalize({ ...s, shots, edited: true, auto }, start, end);
  const original = normalize({ ...s, shots: cloneShots(auto), edited: false, auto: undefined }, start, end);
  return sameCuts(next.shots, original.shots) ? original : next;
}

/** Mêmes coupures, mêmes débuts de scène (au millième de seconde près) ? */
function sameCuts(a: readonly StructureShot[], b: readonly StructureShot[]): boolean {
  const key = (x: StructureShot) => `${x.start.toFixed(3)}|${x.scene ? 1 : 0}|${x.noTransition ? 1 : 0}`;
  return a.length === b.length && a.every((x, k) => key(x) === key(b[k]));
}

/** Divise le plan qui contient l'instant t : un nouveau plan commence à t (coupure à la main). */
export function splitShotAt(s: SceneStructure, t: number): SceneStructure {
  const k = shotIndexAt(s, t);
  const shot = s.shots[k];
  if (t - shot.start < MIN_MANUAL_SHOT || shot.end - t < MIN_MANUAL_SHOT) return s;
  const shots = cloneShots(s.shots);
  shots.splice(k + 1, 0, { start: t, end: shot.end, transition: "cut", confidence: 1, manual: true, added: true });
  shots[k].end = t;
  return edited(s, shots);
}

/**
 * Fusionne le plan `k` avec le précédent (la coupure entre eux est retirée). S'il commençait une
 * scène, les deux scènes sont réunies.
 */
export function mergeShotWithPrevious(s: SceneStructure, k: number): SceneStructure {
  if (k <= 0 || k >= s.shots.length) return s;
  const shots = cloneShots(s.shots);
  shots[k - 1].end = shots[k].end;
  shots.splice(k, 1);
  return edited(s, shots);
}

/**
 * Déplace le début du plan `k` (la coupure entre k − 1 et k) à l'instant t, sans dépasser les
 * plans voisins (chacun garde au moins MIN_MANUAL_SHOT).
 */
export function moveShotStart(s: SceneStructure, k: number, t: number): SceneStructure {
  if (k <= 0 || k >= s.shots.length) return s;
  const lo = s.shots[k - 1].start + MIN_MANUAL_SHOT;
  const hi = s.shots[k].end - MIN_MANUAL_SHOT;
  if (hi < lo) return s;
  const at = Math.min(hi, Math.max(lo, t));
  if (Math.abs(at - s.shots[k].start) < 1e-6) return s;
  const shots = cloneShots(s.shots);
  shots[k].start = at;
  shots[k - 1].end = at;
  shots[k].manual = true;
  // Une transition progressive déplacée n'a plus d'intervalle connu.
  delete shots[k].transitionStart;
  delete shots[k].transitionEnd;
  return edited(s, shots);
}

/** Une nouvelle scène commence au plan `k` (séparer une scène en deux). */
export function startSceneAt(s: SceneStructure, k: number): SceneStructure {
  if (k <= 0 || k >= s.shots.length || s.shots[k].scene) return s;
  const shots = cloneShots(s.shots);
  shots[k].scene = { reason: "manual", confidence: 1 };
  return edited(s, shots);
}

/** Réunit la scène qui commence au plan `k` avec la scène précédente. */
export function mergeSceneWithPrevious(s: SceneStructure, k: number): SceneStructure {
  if (k <= 0 || k >= s.shots.length || !s.shots[k].scene) return s;
  const shots = cloneShots(s.shots);
  delete shots[k].scene;
  return edited(s, shots);
}

/** Rétablit le découpage automatique d'origine (les corrections sont abandonnées). */
export function restoreAuto(s: SceneStructure): SceneStructure {
  if (!s.auto) return s;
  const start = s.shots[0].start;
  const end = s.shots[s.shots.length - 1].end;
  return normalize({ ...s, shots: cloneShots(s.auto), edited: false, auto: undefined }, start, end);
}

/**
 * Transitions du plan k (glissement du cadrage à son début et pendant lui) : gardées ou retirées.
 * C'est une correction à la main (gardée, jamais remplacée sans confirmation).
 */
export function setShotTransition(s: SceneStructure, k: number, on: boolean): SceneStructure {
  if (k <= 0 || k >= s.shots.length || !s.shots[k].noTransition === on) return s;
  const shots = cloneShots(s.shots);
  if (on) delete shots[k].noTransition;
  else shots[k].noTransition = true;
  return edited(s, shots);
}

/** Nombre de corrections visibles (plans, scènes et transitions qui diffèrent de l'automatique). */
export function editCount(s: SceneStructure): number {
  if (!s.edited || !s.auto) return 0;
  const key = (x: StructureShot) => `${x.start.toFixed(3)}|${x.scene ? 1 : 0}|${x.noTransition ? 1 : 0}`;
  const a = new Set(s.auto.map(key));
  const b = new Set(s.shots.map(key));
  let diff = 0;
  for (const x of a) if (!b.has(x)) diff++;
  for (const x of b) if (!a.has(x)) diff++;
  return diff;
}

/**
 * Découpage minimal tiré d'un ancien montage (moteur 12 ou corrigé à la main, sans découpage) :
 * un plan par plan de cadrage, une seule scène. Affichage seulement, en attendant un recalcul.
 */
export function structureFromSegments(segments: readonly { start: number; end: number; cut?: boolean }[], sensitivity: SceneSensitivity = "balanced"): SceneStructure {
  const shots: StructureShot[] = segments.map((x, k) => ({
    start: x.start,
    end: x.end,
    confidence: 1,
    ...(k > 0 ? { transition: x.cut ? ("cut" as const) : ("dissolve" as const) } : { scene: { reason: "start" as const, confidence: 1 } }),
  }));
  return { version: 1, engine: 0, sensitivity, shots: shots.length ? shots : [{ start: 0, end: 0, confidence: 1 }], edited: false };
}
