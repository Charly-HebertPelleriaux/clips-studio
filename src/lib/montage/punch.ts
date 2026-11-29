/**
 * Zoom sur les temps forts (« punch-in ») : une courte poussée vers le sujet sur les mots les plus
 * appuyés du clip, en plein écran seulement. Un cadre fixe pendant 40 s est ce qui fait le plus
 * « vidéo brute » ; ce zoom donne le rythme d'un montage fait à la main.
 *
 * Paramètres repris d'OpenShorts (punch_in.py, MIT), mesurés sur 20 clips : poussée de 12 % (au-delà,
 * la tête est rognée sur un cadre serré), entrée rapide, maintien, sortie lente, et 18 s au moins
 * entre deux zooms (environ 3 par minute : moins, le clip reste figé ; plus, on dirait un tic).
 * Différence : le zoom part du début du mot appuyé (transcription), pas du pic de volume.
 * Calcul pur (tests/punch.test.ts).
 */
import type { Composition, Rect } from "../edit-plan";
import type { TranscriptWord } from "../ai/transcript";
import type { Loudness } from "../video/loudness";
import { rectAround } from "./geometry";

export const PUNCH_ZOOM = 1.12;
const RISE = 0.25;
const HOLD = 1.3;
const FALL = 0.55;
const SPAN = RISE + HOLD + FALL;
const MIN_GAP = 18;
/** Un temps fort dépasse le volume médian du clip d'au moins 60 % de l'écart jusqu'au plus fort. */
const PROMINENCE = 0.6;
/** Pas de zoom tout au début (l'accroche s'affiche) ni trop près de la fin (il serait coupé). */
const EDGE = 1;

const ease = (p: number) => p * p * (3 - 2 * p);

/** Instants (secondes de la source) où pousser, dans [start, end]. */
export function punchTimes(loudness: Loudness | undefined, words: readonly TranscriptWord[], start: number, end: number): number[] {
  if (!loudness?.db.length || end - start < MIN_GAP / 2) return [];
  const { step, db } = loudness;
  const from = Math.max(0, Math.ceil(start / step));
  const to = Math.min(db.length - 1, Math.floor(end / step));
  if (to - from < 4) return [];
  const values = db.slice(from, to + 1);
  const sorted = [...values].sort((a, b) => a - b);
  const median = sorted[sorted.length >> 1];
  const peak = sorted[sorted.length - 1];
  if (peak - median < 3) return [];
  const threshold = median + (peak - median) * PROMINENCE;
  const peaks: { t: number; db: number }[] = [];
  for (let i = from; i <= to; i++) {
    const v = db[i];
    if (v >= threshold && v >= (db[i - 1] ?? -Infinity) && v >= (db[i + 1] ?? -Infinity)) peaks.push({ t: i * step, db: v });
  }
  const kept: number[] = [];
  for (const p of peaks.sort((a, b) => b.db - a.db)) {
    // Début du mot entendu à ce moment (ou qui commence dans la tranche), sinon la tranche elle-même.
    const word = words.find((w) => w.end > p.t && w.start < p.t + step);
    const at = word ? Math.max(p.t - step, word.start) : p.t;
    if (at < start + EDGE || at + RISE + HOLD > end) continue;
    if (kept.some((k) => Math.abs(k - at) < MIN_GAP)) continue;
    kept.push(at);
  }
  return kept.sort((a, b) => a - b).map((t) => Math.round(t * 100) / 100);
}

/** Zoom à l'instant t (1 = aucun). Deux zooms qui se recouvrent : le plus fort, jamais cumulé. */
export function punchZoom(times: readonly number[] | undefined, t: number, max = PUNCH_ZOOM): number {
  let amount = 0;
  for (const p of times ?? []) {
    const dt = t - p;
    if (dt < 0 || dt >= SPAN) continue;
    const a = dt < RISE ? ease(dt / RISE) : dt < RISE + HOLD ? 1 : 1 - ease((dt - RISE - HOLD) / FALL);
    amount = Math.max(amount, a);
  }
  return 1 + (max - 1) * amount;
}

/** Cadre resserré autour de son propre centre : le sujet ne bouge pas, le cadre se referme sur lui. */
export function zoomRect(r: Rect, zoom: number): Rect {
  if (zoom <= 1) return r;
  return rectAround(r.x + r.w / 2, r.y + r.h / 2, r.w / zoom, r.h / zoom);
}

/** Montage recalculé : le zoom choisi sur l'ancien est gardé (le choix vient de l'utilisateur). */
export function keepPunch<C extends Composition | null | undefined>(next: C, previous: Composition | null | undefined): C {
  return next && previous?.punch && !next.punch ? { ...next, punch: previous.punch } : next;
}
