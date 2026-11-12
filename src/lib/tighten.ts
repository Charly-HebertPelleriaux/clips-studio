/**
 * Suppression des hésitations et des silences (« montage serré », jump cuts).
 *
 * D'après la transcription mot à mot du clip :
 * - hésitations : « euh », « hum », « hmm »… (sons sans sens), retirées avec le petit silence
 *   qui les entoure ;
 * - silences : un blanc de plus de 0,45 s entre deux mots est raccourci, en gardant une petite
 *   respiration de chaque côté (la parole n'est jamais coupée en plein mot) ; idem au début et à
 *   la fin du clip.
 * Garde-fous, pour que le résultat reste naturel :
 * - un « silence » où le son est fort (rires, musique, bruitage) n'est pas coupé (volume mesuré) ;
 * - pas de coupe minuscule (moins de 0,25 s), pas de morceau gardé minuscule entre deux coupes ;
 * - au plus 35 % du clip retiré, et le clip garde au moins 15 s (ou sa durée, s'il est plus court).
 *
 * Les instants sont ceux de la vidéo source. Fonctions pures (tests/tighten.test.ts) ; l'aperçu,
 * la timeline et l'export s'en servent pour sauter les passages retirés.
 */
import { CLIP_SECONDS, type Clip, type Cut } from "./edit-plan";
import type { Loudness } from "./video/loudness";

/** Sons d'hésitation (comparés sans accents ni ponctuation, lettres répétées comprises). */
const FILLER = /^(e+u+h*m*|h+e+u+h*|u+h+|u+m+|u+h+m+|h+u+m+|h+m+|m+h+|m+|e+r+m+)$/;
/** Blanc à partir duquel on raccourcit, en secondes. */
const SILENCE_MIN = 0.45;
/** Respiration gardée après un mot, avant le suivant. */
const KEEP_AFTER = 0.12;
const KEEP_BEFORE = 0.1;
/** Coupe la plus courte qui vaille la peine (en dessous, saut visible pour rien). */
const CUT_MIN = 0.25;
/** Morceau gardé le plus court entre deux coupes (sinon les deux coupes fusionnent). */
const PIECE_MIN = 0.25;
/** Part maximale du clip retirée. */
const MAX_SHARE = 0.35;
/** Un « silence » plus fort que ceci (par rapport à la voix du clip) n'en est pas un : on le garde. */
const LOUD_MARGIN_DB = 12;

const bare = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}]/gu, "");

export const isFiller = (word: string) => {
  const b = bare(word);
  return b.length > 0 && FILLER.test(b);
};

type Word = { text: string; start: number; end: number };

/**
 * Volume le plus fort (dB) des tranches de 0,5 s entièrement comprises dans [start, end], ou null
 * (blanc trop court pour en juger : on se fie à la transcription).
 */
function levelIn(loudness: Loudness | undefined, start: number, end: number): number | null {
  if (!loudness?.db.length) return null;
  const values: number[] = [];
  for (let i = Math.ceil(start / loudness.step - 1e-9); (i + 1) * loudness.step <= end + 1e-9; i++) {
    if (loudness.db[i] !== undefined) values.push(loudness.db[i]);
  }
  return values.length ? Math.max(...values) : null;
}

/** Volume habituel de la voix dans le clip (médiane des tranches où l'on parle). */
function voiceLevel(loudness: Loudness | undefined, words: Word[]): number | null {
  if (!loudness?.db.length || !words.length) return null;
  const values = words
    .map((w) => loudness.db[Math.floor((w.start + w.end) / 2 / loudness.step)])
    .filter((v): v is number => v !== undefined)
    .sort((a, b) => a - b);
  return values.length ? values[Math.floor(values.length / 2)] : null;
}

/**
 * Passages à retirer du clip [start, end] : hésitations et silences, triés, sans chevauchement.
 * `words` : la transcription de la vidéo (seuls les mots du clip comptent).
 */
export function findCuts(words: readonly Word[], start: number, end: number, loudness?: Loudness): Cut[] {
  const inside = words.filter((w) => w.end > start && w.start < end);
  if (!inside.length) return [];
  const speech = inside.filter((w) => !isFiller(w.text));
  const voice = voiceLevel(loudness, speech);
  const quiet = (a: number, b: number) => {
    const level = levelIn(loudness, a, b);
    return voice === null || level === null || level < voice - LOUD_MARGIN_DB;
  };

  const raw: Cut[] = [];
  // Passages de parole (mots gardés) ; tout ce qui est entre eux est candidat.
  if (!speech.length) return [];
  const first = speech[0];
  const last = speech[speech.length - 1];
  // Avant le premier mot et après le dernier : le blanc est raccourci.
  if (first.start - start > SILENCE_MIN) raw.push({ start, end: first.start - KEEP_BEFORE, kind: "silence" });
  for (let i = 0; i < speech.length - 1; i++) {
    const a = speech[i];
    const b = speech[i + 1];
    const between = inside.filter((w) => w.start >= a.end - 0.01 && w.end <= b.start + 0.01 && isFiller(w.text));
    const gap = b.start - a.end;
    const cutStart = a.end + KEEP_AFTER;
    const cutEnd = b.start - KEEP_BEFORE;
    if (between.length) {
      // Hésitation : on retire le « euh » et le blanc autour (pas les mots voisins).
      if (cutEnd - cutStart >= CUT_MIN) raw.push({ start: cutStart, end: cutEnd, kind: "filler" });
    } else if (gap > SILENCE_MIN && quiet(a.end, b.start)) {
      raw.push({ start: cutStart, end: cutEnd, kind: "silence" });
    }
  }
  if (end - last.end > SILENCE_MIN + 0.15) raw.push({ start: last.end + KEEP_AFTER + 0.1, end, kind: "silence" });

  // Bornes du clip, coupes trop courtes écartées, coupes rapprochées fusionnées.
  const merged: Cut[] = [];
  for (const c of raw
    .map((c) => ({ ...c, start: Math.max(start, c.start), end: Math.min(end, c.end) }))
    .filter((c) => c.end - c.start >= CUT_MIN)
    .sort((a, b) => a.start - b.start)) {
    const prev = merged[merged.length - 1];
    if (prev && c.start - prev.end < PIECE_MIN && !inside.some((w) => !isFiller(w.text) && w.start < c.start && w.end > prev.end)) {
      prev.end = Math.max(prev.end, c.end);
      if (c.kind === "filler") prev.kind = "filler";
    } else merged.push({ ...c });
  }

  // Plafonds : 35 % du clip au plus, et au moins 15 s gardées. Les plus petites coupes partent d'abord.
  const length = end - start;
  const keepAtLeast = Math.min(CLIP_SECONDS.min, length);
  const budget = Math.min(length * MAX_SHARE, length - keepAtLeast);
  const bySize = [...merged].sort((a, b) => b.end - b.start - (a.end - a.start));
  const kept: Cut[] = [];
  let removed = 0;
  for (const c of bySize) {
    if (removed + (c.end - c.start) > budget + 1e-9) continue;
    kept.push(c);
    removed += c.end - c.start;
  }
  const round = (t: number) => Math.round(t * 1000) / 1000;
  return kept.sort((a, b) => a.start - b.start).map((c) => ({ start: round(c.start), end: round(c.end), kind: c.kind }));
}

// ---------- Temps du clip monté (après coupes) ----------

/** Coupes en vigueur pour ce clip (aucune si l'option est désactivée). */
export const activeCuts = (clip: Pick<Clip, "tighten">): Cut[] => (clip.tighten?.enabled ? clip.tighten.cuts : []);

/** Durée retirée avant l'instant source `t`. */
export function removedBefore(cuts: readonly Cut[], t: number): number {
  let removed = 0;
  for (const c of cuts) {
    if (c.start >= t) break;
    removed += Math.min(c.end, t) - c.start;
  }
  return removed;
}

/** Durée du clip une fois monté (coupes retirées). */
export function outputDuration(clip: Pick<Clip, "start" | "end" | "tighten">): number {
  return clip.end - clip.start - removedBefore(activeCuts(clip), clip.end);
}

/** Instant source → instant dans le clip monté (0 = début du clip). */
export function sourceToOutput(clip: Pick<Clip, "start" | "end" | "tighten">, t: number): number {
  const at = Math.min(Math.max(t, clip.start), clip.end);
  return at - clip.start - removedBefore(activeCuts(clip), at);
}

/** Instant dans le clip monté → instant source (jamais dans un passage retiré). */
export function outputToSource(clip: Pick<Clip, "start" | "end" | "tighten">, out: number): number {
  let t = clip.start + Math.max(0, out);
  for (const c of activeCuts(clip)) {
    if (c.start >= t) break;
    t += c.end - c.start;
  }
  return Math.min(t, clip.end);
}

/** Lecture : si `t` tombe dans un passage retiré (ou juste avant, `lead`), l'instant où reprendre ; sinon null. */
export function skipTarget(clip: Pick<Clip, "tighten">, t: number, lead = 0): number | null {
  const c = activeCuts(clip).find((c) => t >= c.start - lead && t < c.end - 0.005);
  return c ? c.end : null;
}

const displayCache = new WeakMap<Clip, Clip>();

/**
 * Le clip tel qu'il est dessiné : les mots retirés (hésitations) disparaissent aussi des
 * sous-titres. Même objet tant que le clip ne change pas (les pages de sous-titres restent en cache).
 */
export function displayClip(clip: Clip): Clip {
  const cuts = activeCuts(clip);
  if (!cuts.length || !clip.subtitles) return clip;
  const cached = displayCache.get(clip);
  if (cached) return cached;
  const removed = (w: { start: number; end: number }) => {
    const mid = (w.start + w.end) / 2;
    return cuts.some((c) => mid >= c.start && mid < c.end);
  };
  const cues = clip.subtitles.cues.map((cue) => {
    if (!cue.words?.length || !cue.words.some(removed)) return cue;
    const words = cue.words.filter((w) => !removed(w));
    return { ...cue, words, text: words.map((w) => w.text).join(" ") };
  });
  const shown = { ...clip, subtitles: { ...clip.subtitles, cues } };
  displayCache.set(clip, shown);
  return shown;
}
