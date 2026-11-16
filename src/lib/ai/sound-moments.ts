/**
 * Moments forts quand la sélection par le texte est impossible : vidéo sans parole (jeu sans
 * commentaire, musique, ambiance) ou aucun passage retenu par l'IA. Les passages sont choisis
 * d'après l'intensité du son (action, réactions, musique qui monte), mesurée pendant
 * l'extraction du son : gratuit, dans le navigateur, sans appel à l'IA. Quand les sons ont été
 * reconnus (lib/audio/sound-events.ts), acclamations, applaudissements, rires, cris et surprises
 * comptent en plus du volume ; un bruit de jeu ne compte que s'il fait réagir. Sans
 * reconnaissance des sons, le résultat est exactement celui d'avant.
 *
 * Et : longueur des clips adaptée aux vidéos plus courtes que la durée demandée.
 * Calcul pur (tests/sound-moments.test.ts).
 */
import { formatTime } from "../time";
import type { Loudness } from "../video/loudness";
import { soundBoost, type SoundEvent, type SoundTrack } from "../audio/sound-events";
import type { Moment, MomentLength } from "./moments";
import { t } from "../../i18n";

/** En dessous : silence ou bruit de fond. */
const SILENCE_DB = -55;
/** Écart minimal entre deux passages retenus, en secondes. */
const GAP_SECONDS = 1;
/** Clip le plus court proposé. */
const MIN_SECONDS = 5;

/**
 * Longueur des clips pour cette vidéo : celle demandée, sauf si la vidéo est trop courte pour
 * la contenir ; les clips sont alors aussi longs que possible (jusqu'à toute la vidéo).
 */
export function fitLength(length: MomentLength, duration: number): MomentLength {
  if (duration >= length.min * 1.2) return length;
  const max = Math.max(Math.min(MIN_SECONDS, duration), Math.min(length.max, duration));
  const min = Math.min(max, Math.max(Math.min(MIN_SECONDS, duration), Math.min(length.min, Math.round(duration * 0.5))));
  return { min, max };
}

const median = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

/**
 * Passages les plus intenses (son au-dessus du niveau habituel de la vidéo), sans chevauchement,
 * du plus fort au moins fort. Vide si la vidéo est silencieuse ou si le volume n'a pas été mesuré.
 */
export function soundMoments(
  loudness: Loudness | undefined,
  duration: number,
  length: MomentLength,
  count: number,
  sounds?: SoundTrack,
): Moment[] {
  if (duration <= 0 || count <= 0) return [];
  // Vidéo pas plus longue qu'un clip : la vidéo entière est le clip, quel que soit le son.
  if (duration <= length.max) {
    return [
      {
        start: 0,
        end: Math.round(duration * 10) / 10,
        score: 50,
        title: t.soundMoments.wholeTitle,
        reason: t.soundMoments.wholeReason,
        hook: "",
        origin: "sound",
      },
    ];
  }
  if (!loudness?.db.length) return [];
  const step = loudness.step;
  const n = Math.min(loudness.db.length, Math.ceil(duration / step));
  const db = loudness.db.slice(0, n);
  const audible = db.filter((v) => v > SILENCE_DB);
  if (audible.length < Math.max(4, n * 0.05)) return [];
  const base = median(audible);
  const excess = db.map((v) => (v > SILENCE_DB ? Math.max(0, v - base) : 0));
  // Sons reconnus : intensité ajoutée là où le public réagit (acclamations, rires…) ; un bruit de
  // jeu sans réaction compte pour moitié (pas un moment fort à lui seul).
  const boost = soundBoost(sounds, loudness, n, step);
  if (boost) for (let k = 0; k < n; k++) excess[k] = excess[k] * boost.damp[k] + boost.boost[k];

  const target = Math.min(duration, (length.min + length.max) / 2);
  const w = Math.max(1, Math.round(target / step));
  /** Son reconnu le plus marquant du passage (null : aucun, ou reconnaissance indisponible). */
  const strongest = (from: number, to: number): SoundEvent | null => {
    if (!boost) return null;
    let best: SoundEvent | null = null;
    let weight = 0;
    for (let k = Math.max(0, from); k < Math.min(n, to); k++) {
      if (boost.top[k] && boost.boost[k] > weight) {
        weight = boost.boost[k];
        best = boost.top[k];
      }
    }
    return best;
  };
  const make = (start: number, score: number, best: number): Moment => {
    const s = Math.max(0, Math.min(start, duration - target));
    const e = Math.min(duration, s + target);
    const event = strongest(Math.floor(s / step), Math.ceil(e / step));
    const name = event ? (t.soundFamilies[event.family] ?? event.family) : "";
    return {
      start: Math.round(s * 10) / 10,
      end: Math.round(e * 10) / 10,
      score: best > 0 ? Math.round(45 + 40 * (score / best)) : 45,
      title: event ? t.soundMoments.eventTitle(name, formatTime(event.peak, false)) : t.soundMoments.liveliest(formatTime(s, false)),
      reason: event ? t.soundMoments.eventReason(name.toLowerCase()) : t.soundMoments.livelyReason,
      hook: "",
      origin: "sound",
      ...(event ? { soundEvent: event.family } : {}),
    };
  };
  if (w >= n) return [make(0, 1, 1)];

  // Note d'une fenêtre : intensité pondérée selon sa place dans le clip. Sur TikTok, l'action
  // doit arriver vite, mais pas dès la première image : poids maximal entre 1,5 et 3 s, puis
  // décroissant. Plus le pic (un moment fort court compte aussi).
  const weight = (d: number) => (d < 1.5 ? 0.6 + (0.4 * d) / 1.5 : d <= 3 ? 1 : 1 - (0.6 * (d - 3)) / Math.max(1, target));
  const weights = Array.from({ length: w }, (_, k) => weight(k * step));
  const windows: { i: number; score: number }[] = [];
  for (let i = 0; i + w <= n; i++) {
    let sum = 0;
    let peak = 0;
    for (let k = 0; k < w; k++) {
      sum += excess[i + k] * weights[k];
      peak = Math.max(peak, excess[i + k]);
    }
    windows.push({ i, score: sum / w + 0.3 * peak });
  }
  windows.sort((a, b) => b.score - a.score || a.i - b.i);
  const best = windows[0]?.score ?? 0;
  if (best <= 0.5) return []; // son uniforme : rien ne se détache
  const gap = Math.round(GAP_SECONDS / step);
  const chosen: { i: number; score: number }[] = [];
  for (const win of windows) {
    if (chosen.length >= count || win.score <= best * 0.35) break;
    if (chosen.some((c) => win.i < c.i + w + gap && c.i < win.i + w + gap)) continue;
    chosen.push(win);
  }
  return chosen.map((c) => make(c.i * step, c.score, best));
}
