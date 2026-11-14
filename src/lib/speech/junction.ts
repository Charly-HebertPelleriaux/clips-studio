/**
 * Raccord du son à chaque coupe : fondu enchaîné à puissance constante.
 *
 * Avant (jusqu'au 13 novembre 2026) : le son descendait à zéro en 8 ms avant la coupe et
 * remontait en 8 ms après. Sur un enregistrement avec un bruit de fond (pièce, rue, souffle du
 * micro), cela creusait un « trou » de 16 ms dans l'ambiance, audible comme un petit tic.
 *
 * Maintenant : la fin du passage gardé avant la coupe s'efface PENDANT que le passage suivant
 * apparaît (les deux se superposent pendant `fade` secondes). L'ambiance ne s'interrompt jamais.
 * Les coupes étant toujours placées dans des pauses, les deux sons superposés sont du calme.
 * Courbes en cosinus / sinus : l'énergie reste constante pour deux bruits indépendants.
 *
 * Le passage qui suit la coupe reste exactement à sa place (pas de décalage avec l'image) : c'est
 * la fin du passage précédent qui déborde un peu sur la partie retirée.
 *
 * Même fonction pour l'export (lib/video/export-clip.ts) et pour le contrôle qualité des coupes
 * (lib/speech/quality.ts). Fonctions pures.
 */

/** Durée du fondu enchaîné par défaut, en secondes. */
export const DEFAULT_FADE = 0.025;
/** Fondu plus long quand l'ambiance diffère un peu de part et d'autre de la coupe. */
export const LONG_FADE = 0.06;
/** Fondu au tout début ou à la toute fin du clip (son qui commence ou s'arrête). */
export const EDGE_FADE = 0.008;

/** Gain du passage qui s'efface (u de 0 à 1 dans le fondu), pour deux sons indépendants. */
export const fadeOutGain = (u: number) => Math.cos((Math.PI / 2) * Math.min(1, Math.max(0, u)));
/** Gain du passage qui apparaît, pour deux sons indépendants. */
export const fadeInGain = (u: number) => Math.sin((Math.PI / 2) * Math.min(1, Math.max(0, u)));

/**
 * Gains du fondu enchaîné selon la ressemblance des deux sons superposés (`corr`, corrélation de
 * -1 à 1) : deux ambiances indépendantes (0) → puissance constante ; le même son, en phase (1) →
 * gain constant. Ainsi un ronflement électrique ou une ventilation (sons périodiques) ne se creuse
 * pas au raccord, et un bruit de fond ordinaire ne baisse pas non plus.
 */
export function crossfadeGains(u: number, corr = 0): [number, number] {
  const x = Math.min(1, Math.max(0, u));
  const r = Math.min(1, Math.max(-0.5, corr));
  const a = 1 - x;
  const b = x;
  const norm = Math.sqrt(Math.max(1e-6, a * a + b * b + 2 * r * a * b));
  return [a / norm, b / norm];
}

/**
 * Durée de fondu utilisable pour une coupe : jamais plus de la moitié de la partie retirée (le
 * passage précédent déborde sur elle) ni de la partie gardée qui suit.
 */
export interface JunctionCut {
  start: number;
  end: number;
  fade?: number;
  /** Ressemblance des deux sons au raccord (voir crossfadeGains) ; absente : 0. */
  corr?: number;
}

export function fadeFor(cut: JunctionCut, nextCutStart = Infinity): number {
  const wanted = cut.fade ?? DEFAULT_FADE;
  return Math.max(0.002, Math.min(wanted, (cut.end - cut.start) / 2, (nextCutStart - cut.end) / 2));
}

/**
 * Rend le raccord d'une coupe [cutStart, cutEnd] sur un son mono `data` (instant de l'échantillon 0 :
 * `t0`) : `before` secondes avant la coupe, puis le fondu, puis `after` secondes après.
 * Sert à vérifier une coupe avant de la garder (clic, rupture d'ambiance).
 */
export function renderJunction(
  data: Float32Array,
  sampleRate: number,
  t0: number,
  cutStart: number,
  cutEnd: number,
  fade: number,
  before = 0.1,
  after = 0.1,
  corr = 0,
): { audio: Float32Array; junction: number } {
  const at = (t: number) => Math.round((t - t0) * sampleRate);
  const nBefore = Math.round(before * sampleRate);
  const nFade = Math.max(1, Math.round(fade * sampleRate));
  const nAfter = Math.round(after * sampleRate);
  const out = new Float32Array(nBefore + nFade + nAfter);
  const sample = (i: number) => (i >= 0 && i < data.length ? data[i] : 0);
  const a = at(cutStart);
  const b = at(cutEnd);
  for (let i = 0; i < nBefore; i++) out[i] = sample(a - nBefore + i);
  for (let i = 0; i < nFade; i++) {
    const [go, gi] = crossfadeGains((i + 0.5) / nFade, corr);
    out[nBefore + i] = sample(a + i) * go + sample(b + i) * gi;
  }
  for (let i = 0; i < nAfter; i++) out[nBefore + nFade + i] = sample(b + nFade + i);
  return { audio: out, junction: nBefore };
}
