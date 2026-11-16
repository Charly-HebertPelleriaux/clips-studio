/**
 * Moteur éditorial : ce qui se mesure (sans IA, gratuit) et ce qui s'estime (IA).
 *
 * 1. Préclassement mesurable : la transcription est découpée en phrases, puis en passages
 *    candidats qui commencent et finissent sur une phrase entière. Chaque passage est mesuré
 *    (débit, silences, hésitations, répétitions, questions, chiffres, volume de la voix, sons
 *    reconnus : rires, applaudissements… lus avec la transcription, voir lib/audio/sound-events.ts ;
 *    réactions visibles : sourire, surprise… qui renforcent un passage déjà intéressant, voir reactions.ts).
 * 2. L'IA (fonction serveur « analyze ») lit toute la transcription et ces candidats, choisit les
 *    passages, compare les formats éditoriaux, décrit le public visé et note chaque critère.
 * 3. Ici, on contrôle et on calcule : bornes recalées sur des phrases entières, accroche
 *    vérifiée mot pour mot dans la vidéo (jamais de paroles inventées), qualité audio mesurée,
 *    pénalités, note finale sur 100 selon la grille, niveau de confiance.
 *
 * L'IA ne donne que des sous-notes : la note finale est toujours calculée ici, de façon
 * reproductible. Toutes les fonctions sont « pures » (tests/editorial.test.ts).
 */
import { cleanWords } from "../video/overlays";
import { loudnessStats, type Loudness, type LoudnessStats } from "../video/loudness";
import { describeSounds, soundSignal, type SoundSignal, type SoundTrack } from "../audio/sound-events";
import type { TranscriptWord } from "./transcript";
import { describeReactions, reactionSignal, reinforce, type ReactionSignal, type ReactionTrack } from "./reactions";
import { section, t } from "../../i18n";

// ---------- Bibliothèque de formats ----------

/** Formats éditoriaux (noms et descriptions affichés, dans la langue choisie : i18n, « formats »). */
export const FORMATS = section("formats");
export type FormatId = keyof typeof FORMATS;
export const FORMAT_IDS = Object.keys(FORMATS) as FormatId[];

// ---------- Grille de notation ----------

export type CriterionId = "formatFit" | "audience" | "hook" | "narrative" | "originality" | "av" | "trends";

/** Pondération sur 100. « mesure » : calculé ici ; « ia » : estimé par l'IA (sous-note sur 10). */
export const CRITERIA: { id: CriterionId; readonly label: string; weight: number; source: "mesure" | "ia" }[] = (
  [
    { id: "formatFit", weight: 25, source: "ia" },
    { id: "audience", weight: 20, source: "ia" },
    { id: "hook", weight: 15, source: "ia" },
    { id: "narrative", weight: 15, source: "ia" },
    { id: "originality", weight: 10, source: "ia" },
    { id: "av", weight: 10, source: "mesure" },
    { id: "trends", weight: 5, source: "ia" },
  ] as const
).map((c) => ({
  ...c,
  // Libellé affiché, dans la langue choisie (i18n, « score.criteria »).
  get label() {
    return t.score.criteria[c.id];
  },
}));

/**
 * Pénalités que l'IA peut signaler (ce qui ne se mesure pas). Libellés gardés en français avec
 * l'analyse (traduits à l'affichage : display.ts). Le découpage, lui, se mesure :
 * les bornes sont recalées sur des phrases entières puis vérifiées ici (pénalités « mesure »).
 */
export const AI_PENALTIES = {
  incomprehensible: { label: "Difficile à comprendre", points: 15 },
  missing_context: { label: "Nécessite un contexte absent du clip", points: 12 },
  repetitive: { label: "Répète la même idée", points: 8 },
} as const;
export type AiPenaltyId = keyof typeof AI_PENALTIES;

/** Total des pénalités plafonné : un passage n'est jamais noté en négatif. */
const MAX_PENALTY = 40;

export interface Penalty {
  label: string;
  points: number;
  source: "mesure" | "ia";
}

// ---------- Phrases ----------

const SENTENCE_END = /[.!?…]["»”)]*$/;
/** Un silence plus long que ceci termine une phrase, même sans ponctuation. */
const SENTENCE_PAUSE = 0.7;

/** Pour chaque mot : termine-t-il une phrase ? (ponctuation finale, longue pause ou dernier mot) */
export function sentenceEnds(words: TranscriptWord[]): boolean[] {
  return words.map(
    (w, i) => i === words.length - 1 || SENTENCE_END.test(w.text) || words[i + 1].start - w.end >= SENTENCE_PAUSE,
  );
}

/** Premier mot qui commence à `t` ou après (recherche dichotomique). */
function firstAtOrAfter(words: TranscriptWord[], t: number): number {
  let lo = 0;
  let hi = words.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (words[mid].start < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Indices du premier et du dernier mot entièrement dans [start, end] (petite tolérance). */
export function wordRange(words: TranscriptWord[], start: number, end: number): [number, number] | null {
  const i0 = firstAtOrAfter(words, start - 0.2);
  let i1 = firstAtOrAfter(words, end + 0.3) - 1;
  while (i1 >= i0 && words[i1].end > end + 0.3) i1--;
  return i1 >= i0 ? [i0, i1] : null;
}

// ---------- Mesures ----------

/** Texte comparable : minuscules, sans accents ni ponctuation. */
export const bare = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’'`´-]/g, " ")
    .replace(/[^a-z0-9 ]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const FILLERS = new Set(["euh", "heu", "hum", "hmm", "bah", "ben", "hein", "uh", "um", "erm", "mmh"]);
/** Mots de liaison : un clip qui commence par eux suppose souvent ce qui précède. */
const CONNECTIVES = new Set([
  "donc", "alors", "et", "mais", "puis", "ensuite", "sinon", "bref", "parce", "pourtant", "or",
  "so", "and", "but", "then", "because", "anyway", "also",
]);
const QUESTION_WORDS = new Set([
  "pourquoi", "comment", "combien", "quoi", "quel", "quelle", "quels", "quelles", "qui",
  "why", "how", "what", "who", "which",
]);

export interface Measures {
  duration: number;
  words: number;
  wordsPerSecond: number;
  /** Part du passage sans parole (pauses de plus d'une demi-seconde). */
  silenceRatio: number;
  longestPause: number;
  /** Part des mots d'hésitation (« euh », « hum »…). */
  fillerRatio: number;
  /** Part des groupes de 3 mots qui se répètent. */
  repetitionRatio: number;
  questions: number;
  numbers: number;
  /** Début et fin sur des phrases entières ? */
  cleanStart: boolean;
  cleanEnd: boolean;
  /** Commence par un mot de liaison (« donc », « et »…). */
  contextOpener: boolean;
  /** Volume de la voix (null si non mesuré). */
  loudness: LoudnessStats | null;
  /** Sons reconnus dans le passage (null : reconnaissance des sons indisponible pour cette vidéo). */
  sounds?: SoundSignal | null;
  /** Réactions visibles dans le passage (null : passage non examiné, ou repérage indisponible). */
  reactions?: ReactionSignal | null;
}

/** Mesure un passage de la transcription. */
export function measure(
  words: TranscriptWord[],
  ends: boolean[],
  start: number,
  end: number,
  loudness?: Loudness,
  sounds?: SoundTrack,
  reactions?: ReactionTrack,
): Measures | null {
  const range = wordRange(words, start, end);
  if (!range) return null;
  const [i0, i1] = range;
  const slice = words.slice(i0, i1 + 1);
  const duration = Math.max(0.1, end - start);
  let silence = Math.max(0, slice[0].start - start) + Math.max(0, end - slice[slice.length - 1].end);
  let longestPause = 0;
  for (let i = 1; i < slice.length; i++) {
    const gap = slice[i].start - slice[i - 1].end;
    if (gap > 0.5) silence += gap;
    longestPause = Math.max(longestPause, gap);
  }
  const tokens = slice.map((w) => bare(w.text));
  const fillers = tokens.filter((t) => FILLERS.has(t)).length;
  const grams = new Map<string, number>();
  for (let i = 0; i + 2 < tokens.length; i++) {
    const g = `${tokens[i]} ${tokens[i + 1]} ${tokens[i + 2]}`;
    grams.set(g, (grams.get(g) ?? 0) + 1);
  }
  const totalGrams = Math.max(1, tokens.length - 2);
  const repeated = [...grams.values()].reduce((n, c) => n + (c > 1 ? c - 1 : 0), 0);
  let questions = slice.filter((w) => /\?["»”)]*$/.test(w.text)).length;
  // Sans ponctuation, une phrase qui commence par « pourquoi », « comment »… compte comme question.
  if (questions === 0) {
    questions = slice.filter((_, k) => (k === 0 || ends[i0 + k - 1]) && QUESTION_WORDS.has(tokens[k].split(" ")[0])).length;
  }
  const first = tokens[0]?.split(" ")[0] ?? "";

  return {
    duration,
    words: slice.length,
    wordsPerSecond: slice.length / duration,
    silenceRatio: Math.min(1, silence / duration),
    longestPause,
    fillerRatio: fillers / slice.length,
    repetitionRatio: repeated / totalGrams,
    questions,
    numbers: slice.filter((w) => /\d/.test(w.text)).length,
    cleanStart: i0 === 0 || ends[i0 - 1],
    cleanEnd: ends[i1],
    contextOpener: CONNECTIVES.has(first),
    loudness: loudnessStats(loudness, start, end),
    ...(sounds ? { sounds: soundSignal(sounds, words, start, end, loudness) } : {}),
    ...(reactions ? { reactions: reactionSignal(reactions, words, start, end, sounds, loudness) } : {}),
  };
}

/** Qualité audio mesurée, sur 10 : débit naturel, peu de silences et d'hésitations, voix audible. */
export function audioQuality(m: Measures): number {
  let q = 10;
  if (m.wordsPerSecond < 1.6 || m.wordsPerSecond > 4.5) q -= 2;
  if (m.silenceRatio > 0.3) q -= 4;
  else if (m.silenceRatio > 0.15) q -= 2;
  if (m.fillerRatio > 0.06) q -= 2;
  if (m.loudness && m.loudness.meanDb < -38) q -= 2;
  return Math.max(0, q);
}

/** Pénalités mesurables (début ou fin coupés, liaison en ouverture, répétitions, silences). */
export function measuredPenalties(m: Measures): Penalty[] {
  const p: Penalty[] = [];
  if (!m.cleanStart) p.push({ label: "Commence en pleine phrase", points: 8, source: "mesure" });
  if (!m.cleanEnd) p.push({ label: "Finit en pleine phrase", points: 8, source: "mesure" });
  if (m.contextOpener) p.push({ label: "Commence par un mot de liaison", points: 5, source: "mesure" });
  if (m.repetitionRatio > 0.12) p.push({ label: "Répétitions", points: 6, source: "mesure" });
  if (m.silenceRatio > 0.3) p.push({ label: "Longs silences", points: 5, source: "mesure" });
  return p;
}

/** Résumé lisible des mesures (envoyé à l'IA comme indices, affiché dans le studio). */
export function describeMeasures(m: Measures): string[] {
  const n = (v: number, d = 1) => v.toFixed(d).replace(".", ",");
  const parts = [
    `débit ${n(m.wordsPerSecond)} mots/s`,
    `silences ${Math.round(m.silenceRatio * 100)} %`,
  ];
  if (m.fillerRatio > 0.02) parts.push(`hésitations ${Math.round(m.fillerRatio * 100)} %`);
  if (m.questions) parts.push(`${m.questions} question${m.questions > 1 ? "s" : ""}`);
  if (m.numbers) parts.push(`${m.numbers} chiffre${m.numbers > 1 ? "s" : ""}`);
  if (m.loudness) {
    parts.push(`${m.loudness.peaks} pic${m.loudness.peaks > 1 ? "s" : ""} d'intensité de la voix`);
    if (m.loudness.meanDb < -38) parts.push("voix faible");
  }
  parts.push(...describeSounds(m.sounds ?? null));
  parts.push(...describeReactions(m.reactions ?? null));
  parts.push(m.cleanStart ? "début net" : "début coupé");
  parts.push(m.cleanEnd ? "fin nette" : "fin coupée");
  return parts;
}

// ---------- Préclassement : passages candidats ----------

export interface Candidate {
  id: string;
  start: number;
  end: number;
  /** Intérêt mesurable (indicatif, sans IA). */
  interest: number;
  measures: Measures;
}

/** Intérêt mesurable d'un passage : signaux d'accroche moins défauts. Indicatif seulement. */
export function interestScore(m: Measures): number {
  let s = 50;
  s += Math.min(m.questions, 3) * 6;
  s += Math.min(m.numbers, 3) * 4;
  if (m.loudness) s += Math.min(m.loudness.peaks, 4) * 3 + (m.loudness.rangeDb >= 12 ? 4 : 0);
  if (m.wordsPerSecond >= 2 && m.wordsPerSecond <= 3.8) s += 6;
  // Sons reconnus (rire suivi d'une réaction, applaudissements…) : 20 points au plus.
  s += m.sounds?.interest ?? 0;
  s -= Math.round(m.fillerRatio * 50);
  s -= measuredPenalties(m).reduce((n, p) => n + p.points, 0);
  // Réactions visibles (surprise après un son marquant, sourire avec des rires…) : 12 points au
  // plus, réduits si le passage est faible par ailleurs (elles renforcent, elles ne font pas le clip).
  if (m.reactions?.interest) s += reinforce(m.reactions.interest, s);
  return Math.max(0, Math.min(100, s));
}

/** Taille d'une partie de la vidéo pour la répartition des candidats. */
const ZONE_SECONDS = 300;

const overlapShare = (a: { start: number; end: number }, b: { start: number; end: number }) =>
  Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start)) / Math.max(0.1, Math.min(a.end - a.start, b.end - b.start));

/**
 * Passages candidats : ils commencent au début d'une phrase et finissent à la fin d'une phrase,
 * durent entre `min` et `max` secondes, ne se chevauchent pas ; les plus intéressants d'abord.
 */
export function preselect(
  words: TranscriptWord[],
  length: { min: number; max: number },
  limit: number,
  loudness?: Loudness,
  sounds?: SoundTrack,
  reactions?: ReactionTrack,
): Candidate[] {
  if (!words.length) return [];
  const ends = sentenceEnds(words);
  const target = (length.min + length.max) / 2;
  const pool: Candidate[] = [];
  for (let s = 0; s < words.length; s++) {
    if (s > 0 && !ends[s - 1]) continue;
    let best: number | null = null;
    for (let e = s; e < words.length; e++) {
      const d = words[e].end - words[s].start;
      if (d > length.max) break;
      if (ends[e] && d >= length.min && (best === null || Math.abs(d - target) < Math.abs(words[best].end - words[s].start - target))) {
        best = e;
      }
    }
    if (best === null) continue;
    const start = Math.max(0, words[s].start - 0.15);
    const end = words[best].end + 0.25;
    const m = measure(words, ends, start, end, loudness, sounds, reactions);
    if (m) pool.push({ id: "", start, end, interest: interestScore(m), measures: m });
  }
  pool.sort((a, b) => b.interest - a.interest || a.start - b.start);
  const kept: Candidate[] = [];
  const add = (c: Candidate) => {
    if (kept.length >= limit || kept.some((k) => overlapShare(k, c) > 0.3)) return;
    kept.push(c);
  };
  // Toute la vidéo est représentée : d'abord le meilleur passage de chaque partie (tranches de
  // 5 min environ, autant que de candidats possibles), puis les plus intéressants, où qu'ils soient.
  // Sans cela, une vidéo longue voit ses candidats regroupés là où les mesures sont les plus fortes.
  const total = words[words.length - 1].end;
  const zones = Math.max(1, Math.min(limit, Math.round(total / ZONE_SECONDS)));
  if (zones > 1) {
    for (let z = 0; z < zones; z++) {
      const from = (total * z) / zones;
      const to = (total * (z + 1)) / zones;
      const best = pool.find((c) => c.start >= from && c.start < to && !kept.some((k) => overlapShare(k, c) > 0.3));
      if (best) add(best);
    }
  }
  for (const c of pool) add(c);
  kept.sort((a, b) => b.interest - a.interest || a.start - b.start);
  return kept.map((c, i) => ({ ...c, id: `c${i + 1}` }));
}

// ---------- Construction du clip ----------

/**
 * Bornes sur des phrases entières : un début en pleine phrase recule au début de la phrase
 * (4 s au plus), une fin en pleine phrase avance jusqu'à sa fin (5 s au plus, sans dépasser `maxLength`).
 */
export function tidyBounds(
  words: TranscriptWord[],
  ends: boolean[],
  start: number,
  end: number,
  maxLength: number,
): { start: number; end: number } {
  const range = wordRange(words, start, end);
  if (!range) return { start, end };
  let [i0, i1] = range;
  if (i0 > 0 && !ends[i0 - 1]) {
    let k = i0;
    while (k > 0 && !ends[k - 1] && words[i0].start - words[k - 1].start <= 4) k--;
    if (k === 0 || ends[k - 1]) i0 = k;
  }
  if (!ends[i1]) {
    let j = i1;
    while (j < words.length - 1 && !ends[j] && words[j + 1].end - words[i1].end <= 5) j++;
    if (ends[j] && words[j].end - words[i0].start <= maxLength) i1 = j;
  }
  return { start: Math.max(0, words[i0].start - 0.15), end: words[i1].end + 0.25 };
}

/** Comparaison sans casse, accents, ponctuation ni apostrophes. */
const comparable = (s: string) => bare(s);

/**
 * Accroche = citation exacte du passage. Cherche `quote` mot pour mot (à la casse, aux accents et à
 * la ponctuation près) dans les mots du passage ; renvoie le texte tel qu'il a été dit, ou null.
 */
export function verifyQuote(quote: string, words: TranscriptWord[], start: number, end: number): string | null {
  const target = comparable(quote);
  if (target.split(" ").length < 3) return null;
  const range = wordRange(words, start, end);
  if (!range) return null;
  const [i0, i1] = range;
  // Texte du passage, avec la position de chaque mot.
  let text = "";
  const spans: { from: number; to: number; index: number }[] = [];
  for (let i = i0; i <= i1; i++) {
    const t = comparable(words[i].text);
    if (!t) continue;
    if (text) text += " ";
    spans.push({ from: text.length, to: text.length + t.length, index: i });
    text += t;
  }
  let at = text.indexOf(target);
  while (at >= 0) {
    const first = spans.find((s) => s.from === at);
    const last = spans.find((s) => s.to === at + target.length);
    if (first && last) {
      const said = cleanWords(words.slice(first.index, last.index + 1)).map((w) => w.text).join(" ");
      return said.charAt(0).toUpperCase() + said.slice(1);
    }
    at = text.indexOf(target, at + 1);
  }
  return null;
}

// ---------- Note finale ----------

export type Confidence = "faible" | "moyenne" | "élevée";

/**
 * Points ajoutés à la note pour les sons reconnus (rires suivis d'une réaction, acclamations…) :
 * 6 au plus, en plus de la grille, qui reste inchangée. 0 sans reconnaissance des sons.
 */
export function soundBonus(m: Measures): number {
  return m.sounds?.bonus ?? 0;
}

/**
 * Points ajoutés à la note pour les réactions visibles : 4 au plus, et seulement si le passage a
 * déjà au moins 50 points (une réaction renforce un bon passage, elle ne sauve pas un passage faible).
 */
export function reactionBonus(m: Measures, scoreBefore: number): number {
  return scoreBefore >= 50 ? (m.reactions?.bonus ?? 0) : 0;
}

/** Sous-notes sur 10 → note sur 100 selon la grille, moins les pénalités (plafonnées). */
export function finalScore(sub: Record<CriterionId, number>, penalties: Penalty[]): number {
  const weighted = CRITERIA.reduce((s, c) => s + (Math.min(10, Math.max(0, sub[c.id] ?? 0)) / 10) * c.weight, 0);
  const penalty = Math.min(MAX_PENALTY, penalties.reduce((n, p) => n + p.points, 0));
  return Math.max(0, Math.min(100, Math.round(weighted - penalty)));
}

/** Confiance de l'IA, abaissée d'un cran si les mesures relèvent plusieurs défauts. */
export function adjustConfidence(ai: string, measured: Penalty[]): Confidence {
  const levels: Confidence[] = ["faible", "moyenne", "élevée"];
  const map: Record<string, number> = { low: 0, faible: 0, medium: 1, moyenne: 1, high: 2, élevée: 2, elevee: 2 };
  let level = map[ai?.toLowerCase?.() ?? ""] ?? 1;
  if (measured.length >= 2) level = Math.max(0, level - 1);
  return levels[level];
}
