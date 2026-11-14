/**
 * Diviseur de scènes, MOTEUR 2 : regroupement des plans en SCÈNES NARRATIVES.
 *
 * Il part des plans trouvés par le moteur 1 (shots.ts), sans jamais les modifier, et réunit en une
 * scène les plans qui appartiennent à la même séquence : même lieu filmé sous plusieurs angles
 * (interview : intervenant, intervieweur, retour sur l'intervenant), allers-retours entre deux
 * cadrages, plan de coupe glissé au milieu d'une séquence. Une nouvelle scène commence quand on
 * change de lieu ou de séquence.
 *
 * Comment :
 * 1. Chaque plan est résumé : palette du décor (teintes et saturations, insensibles à la
 *    luminosité), répartition des lumières, disposition des couleurs, et, quand le navigateur les
 *    a repérés, les visages (nombre et taille).
 * 2. Deux plans proches dans le temps (jusqu'à 2 plans plus loin et 30 s) sont RELIÉS s'ils se
 *    ressemblent assez (même décor). Une frontière de scène n'existe entre deux plans voisins que
 *    si AUCUN lien ne l'enjambe : dans un champ-contrechamp A-B-A-B, A est relié à A et B à B, et
 *    les liens se chevauchent ; tout reste dans la même scène (méthode des « liens qui se
 *    chevauchent », Hanjalic et al.).
 * 3. Un fondu au noir ou au blanc marque souvent un changement de séquence : les liens qui
 *    l'enjambent doivent être plus forts.
 *
 * Chaque plan appartient à exactement une scène ; les scènes se suivent sans trou. Calcul pur
 * (tests/narrative.test.ts, banc d'essai bench/).
 */
import { gridDistance, LUMA_H, LUMA_W, HS_BINS, type FrameFeatures, type Sensitivity, type TransitionKind } from "./shots";

const LUM_BINS = 16;

/** Résumé d'un plan. */
export interface ShotDescriptor {
  start: number;
  end: number;
  /** Palette (teinte × saturation, somme 1). */
  hs: Float32Array;
  /** Répartition des luminances (somme 1). */
  lum: Float32Array;
  /** Disposition des couleurs (grille 16 × 9). */
  grid: Float32Array;
  /** Visages repérés (moyennes sur le plan), si connus. */
  faces?: { count: number; size: number };
}

/** Un plan, pour le regroupement : bornes et transition qui y mène. */
export interface ShotSpan {
  start: number;
  end: number;
  /** Transition qui commence ce plan (absente pour le premier). */
  transition?: TransitionKind;
}

/** Résume chaque plan à partir des images analysées (une quinzaine par plan suffit). */
export function describeShots(
  frames: readonly FrameFeatures[],
  shots: readonly { start: number; end: number }[],
  faces?: (start: number, end: number) => { count: number; size: number } | undefined,
): ShotDescriptor[] {
  return shots.map((s) => {
    const inside = frames.filter((f) => f.t >= s.start - 1e-6 && f.t < s.end - 1e-6);
    // Sans les images des bords (transitions) quand le plan est assez long.
    const core = inside.length > 6 ? inside.slice(Math.floor(inside.length * 0.1), Math.ceil(inside.length * 0.9)) : inside;
    const step = Math.max(1, Math.floor(core.length / 15));
    const picked = core.filter((_, k) => k % step === 0);
    const hs = new Float32Array(HS_BINS);
    const lum = new Float32Array(LUM_BINS);
    const grid = new Float32Array(picked[0]?.grid.length ?? 16 * 9 * 3);
    for (const f of picked) {
      for (let i = 0; i < HS_BINS; i++) hs[i] += f.hs[i] / picked.length;
      for (let i = 0; i < grid.length; i++) grid[i] += f.grid[i] / picked.length;
      const total = LUMA_W * LUMA_H * picked.length;
      for (let i = 0; i < f.lum.length; i++) lum[(f.lum[i] * LUM_BINS) >> 8] += 1 / total;
    }
    return { start: s.start, end: s.end, hs, lum, grid, faces: faces?.(s.start, s.end) };
  });
}

const intersection = (a: Float32Array, b: Float32Array) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.min(a[i], b[i]);
  return s;
};

/**
 * Ressemblance de deux plans (0 à 1) : même décor vu sous un autre angle (palette et lumières
 * communes) ou même cadrage (disposition des couleurs).
 */
export function shotSimilarity(a: ShotDescriptor, b: ShotDescriptor): number {
  const palette = intersection(a.hs, b.hs);
  const light = intersection(a.lum, b.lum);
  const layout = 1 - Math.min(1, gridDistance(a.grid, b.grid) / 0.25);
  let sim = Math.max(layout, 0.65 * palette + 0.35 * light);
  // Personnes : un plan sans personne et un plan avec personne sont moins probablement la même
  // séquence ; mêmes personnes en nombre et en taille : un peu plus.
  if (a.faces && b.faces) {
    const someone = (f: { count: number }) => f.count >= 0.3;
    if (someone(a.faces) !== someone(b.faces)) sim -= 0.05;
  }
  return Math.max(0, Math.min(1, sim));
}

/** Réglages du regroupement (hypothèses explicites, mesurées sur le banc d'essai). */
export const NARRATIVE = {
  /** Ressemblance minimale pour relier deux plans, selon la sensibilité (élevée : plus de scènes). */
  link: { low: 0.52, balanced: 0.6, high: 0.68 } as Record<Sensitivity, number>,
  /** Liens qui enjambent un fondu au noir / au blanc : ressemblance exigée en plus. */
  fadePenalty: 0.12,
  /**
   * Jusqu'où chercher un plan qui ressemble : 2 plans plus loin (A-B-A : champ-contrechamp, plan de
   * coupe glissé dans une séquence), et pas au-delà de 30 s d'écart. Revenir à un lieu après être
   * passé par deux autres lieux commence une nouvelle scène.
   */
  maxShots: 2,
  maxSeconds: 30,
};

/** Pourquoi une nouvelle scène commence. */
export type SceneBreak = "start" | "place" | "fade";

export interface NarrativeScene {
  start: number;
  end: number;
  /** Plans de la scène (indices, bornes comprises). */
  first: number;
  last: number;
  /** Pourquoi elle commence (début de l'extrait, autre décor, fondu marquant). */
  reason: SceneBreak;
  /** Confiance dans la frontière du début (0 à 1). */
  confidence: number;
}

/**
 * Regroupe les plans en scènes. `similarity[i][j]` peut être fourni (tests) ; sinon il est calculé
 * à partir des descripteurs.
 */
export function groupScenes(
  shots: readonly ShotSpan[],
  descriptors: readonly ShotDescriptor[],
  sensitivity: Sensitivity = "balanced",
): NarrativeScene[] {
  const n = shots.length;
  if (!n) return [];
  const tau = NARRATIVE.link[sensitivity];
  const sim = (i: number, j: number) => shotSimilarity(descriptors[i], descriptors[j]);
  // Fondus marquants entre i et j (frontières i|i+1 … j-1|j).
  const fadesBetween = (i: number, j: number) => {
    let c = 0;
    for (let k = i + 1; k <= j; k++) if (shots[k].transition === "fade-black" || shots[k].transition === "fade-white") c++;
    return c;
  };
  // Lien le plus fort qui enjambe chaque frontière k|k+1.
  const strongest = new Array(Math.max(0, n - 1)).fill(-1);
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n && j - i <= NARRATIVE.maxShots; j++) {
      if (shots[j].start - shots[i].end > NARRATIVE.maxSeconds) break;
      const s = sim(i, j) - NARRATIVE.fadePenalty * fadesBetween(i, j);
      for (let k = i; k < j; k++) strongest[k] = Math.max(strongest[k], s);
    }
  const scenes: NarrativeScene[] = [];
  let first = 0;
  let reason: SceneBreak = "start";
  let confidence = 1;
  for (let k = 0; k < n - 1; k++) {
    if (strongest[k] >= tau) continue;
    scenes.push({ start: shots[first].start, end: shots[k].end, first, last: k, reason, confidence });
    const fade = shots[k + 1].transition === "fade-black" || shots[k + 1].transition === "fade-white";
    reason = fade ? "fade" : "place";
    // Plus aucun lien ne s'en approche, plus la frontière est sûre.
    confidence = Math.max(0.3, Math.min(1, 0.5 + (tau - Math.max(0, strongest[k])) / tau));
    first = k + 1;
  }
  scenes.push({ start: shots[first].start, end: shots[n - 1].end, first, last: n - 1, reason, confidence });
  return scenes;
}
