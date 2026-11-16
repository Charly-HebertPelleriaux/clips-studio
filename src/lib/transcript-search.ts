/**
 * Recherche dans la transcription de la vidéo ouverte (16 novembre 2026).
 *
 * Tout se passe dans le navigateur, à partir de la transcription déjà gardée (IndexedDB) :
 * aucun appel aux services d'IA, et la recherche fonctionne hors ligne. La vidéo n'est jamais
 * lue pour chercher : seul le texte l'est.
 *
 * Tolérances : majuscules, accents (« deja » trouve « déjà »), ligatures (« oeuvre » trouve
 * « œuvre »), apostrophes et tirets (« peut etre » trouve « peut-être »), ponctuation (« bon, alors »
 * trouve « bon alors »). Une recherche commence toujours au début d'un mot et peut s'arrêter au
 * milieu du dernier (« chat » trouve « chats » et « château », pas « achat »).
 *
 * Les instants sont ceux de la vidéo source (comme partout dans le projet) ; `locateHit` les
 * place dans un clip existant en tenant compte des passages retirés (silences, hésitations).
 * Fonctions pures, testées dans tests/transcript-search.test.ts.
 */
import type { TranscriptWord } from "./ai/transcript";
import { CLIP_SECONDS, type Clip } from "./edit-plan";
import { fitClipBounds } from "./journey";
import { activeCuts, sourceToOutput } from "./tighten";

/** Ligatures et lettres que la décomposition des accents ne ramène pas à l'alphabet simple. */
const LETTERS: Record<string, string> = { œ: "oe", æ: "ae", ß: "ss", ø: "o", ł: "l", đ: "d", ı: "i" };

/**
 * Texte ramené à sa forme de recherche : minuscules, sans accents ni ligatures, toute ponctuation
 * (apostrophes, tirets, guillemets…) remplacée par une espace, espaces regroupées.
 */
export function normalizeForSearch(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[œæßøłđı]/g, (c) => LETTERS[c] ?? c)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Nombre minimal de caractères (sans espaces) pour lancer une recherche. */
export const MIN_QUERY_CHARS = 2;
/** Résultats affichés au plus (les suivants sont seulement comptés). */
export const MAX_HITS = 100;

export interface SearchIndex {
  words: readonly TranscriptWord[];
  /** Tous les mots, sous forme de recherche, séparés par une espace (et précédés d'une espace). */
  text: string;
  /** Position dans `text` du début de chaque mot (mots vides : position du mot suivant). */
  offsets: Int32Array;
}

/**
 * Prépare la recherche (une fois par transcription) : un seul texte continu, et la position de
 * chaque mot dans ce texte. Quelques centaines de Ko pour plusieurs heures de parole.
 */
export function buildSearchIndex(words: readonly TranscriptWord[]): SearchIndex {
  const offsets = new Int32Array(words.length);
  const parts: string[] = [];
  let length = 0;
  for (let i = 0; i < words.length; i++) {
    offsets[i] = length;
    const norm = normalizeForSearch(words[i].text);
    if (!norm) continue; // ponctuation seule : rien à chercher
    parts.push(" ", norm);
    length += norm.length + 1;
  }
  return { words, text: parts.join(""), offsets };
}

/**
 * Mot qui contient la position `pos` du texte de recherche : le dernier mot qui commence avant
 * (ou à) cette position. Un mot vide partage la position du mot suivant, qui passe donc devant.
 */
function wordAt(index: SearchIndex, pos: number): number {
  const { offsets } = index;
  let lo = 0;
  let hi = offsets.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (offsets[mid] <= pos) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export interface SearchHit {
  /** Premier et dernier mot trouvés (indices dans la transcription). */
  from: number;
  to: number;
  /** Début du premier mot, en secondes de la vidéo source. */
  start: number;
  /** Fin du dernier mot ; null quand la transcription ne la donne pas (mot sans durée). */
  end: number | null;
}

export interface SearchResult {
  /** Recherche réellement faite (forme normalisée) ; vide : rien à chercher. */
  query: string;
  hits: SearchHit[];
  /** Nombre total de passages trouvés (peut dépasser `hits.length`, limité à `limit`). */
  total: number;
}

/**
 * Tous les passages qui contiennent la recherche, dans l'ordre de la vidéo. Chaque mot n'est
 * compté qu'une fois (pas de résultats qui se chevauchent).
 */
export function searchTranscript(index: SearchIndex, raw: string, limit = MAX_HITS): SearchResult {
  const query = normalizeForSearch(raw);
  if (query.replace(/ /g, "").length < MIN_QUERY_CHARS || !index.words.length) return { query: "", hits: [], total: 0 };
  const needle = ` ${query}`;
  const hits: SearchHit[] = [];
  let total = 0;
  let pos = index.text.indexOf(needle);
  while (pos !== -1) {
    const from = wordAt(index, pos);
    const to = wordAt(index, pos + needle.length - 1);
    total++;
    if (hits.length < limit) {
      const first = index.words[from];
      const last = index.words[to];
      hits.push({ from, to, start: first.start, end: last.end - first.start >= 0.05 ? last.end : null });
    }
    // Suite de la recherche après le dernier mot trouvé.
    const next = to + 1 < index.offsets.length ? index.offsets[to + 1] : index.text.length;
    pos = index.text.indexOf(needle, Math.max(next, pos + 1));
  }
  return { query, hits, total };
}

export interface Excerpt {
  before: string;
  match: string;
  after: string;
  /** Le texte continue avant / après l'extrait affiché. */
  more: { before: boolean; after: boolean };
}

/** Longue pause : l'extrait affiché s'y arrête (autre phrase, autre sujet). */
const EXCERPT_PAUSE = 1.5;

/** Extrait de la transcription autour d'un résultat : quelques mots avant et après, sans franchir une longue pause. */
export function hitExcerpt(words: readonly TranscriptWord[], hit: Pick<SearchHit, "from" | "to">, context = 8): Excerpt {
  let a = hit.from;
  while (a > 0 && hit.from - a < context && words[a].start - words[a - 1].end < EXCERPT_PAUSE) a--;
  let b = hit.to;
  while (b < words.length - 1 && b - hit.to < context && words[b + 1].start - words[b].end < EXCERPT_PAUSE) b++;
  const join = (i: number, j: number) => words.slice(i, j).map((w) => w.text).join(" ");
  return {
    before: join(a, hit.from),
    match: join(hit.from, hit.to + 1),
    after: join(hit.to + 1, b + 1),
    more: { before: a > 0, after: b < words.length - 1 },
  };
}

// ---------- Place dans le montage ----------

export type HitPlace =
  | { kind: "outside" }
  /**
   * Dans un clip existant : numéro (1, 2…), instant dans le clip monté, et `removed` si le
   * passage a été retiré au montage (silence ou hésitation) : la lecture reprend alors à `resume`.
   */
  | { kind: "clip"; clipId: string; number: number; output: number; removed: boolean; resume: number };

/** Instant de la vidéo source → clip existant qui le contient (deux clips ne se chevauchent jamais). */
export function locateHit(at: number, clips: readonly Clip[]): HitPlace {
  const i = clips.findIndex((c) => at >= c.start && at < c.end);
  if (i < 0) return { kind: "outside" };
  const clip = clips[i];
  const cut = activeCuts(clip).find((c) => at >= c.start && at < c.end);
  return {
    kind: "clip",
    clipId: clip.id,
    number: i + 1,
    output: sourceToOutput(clip, at),
    removed: Boolean(cut),
    resume: cut ? Math.min(cut.end, clip.end) : at,
  };
}

/** Fin de phrase (point, point d'interrogation…), guillemet fermant compris. */
const SENTENCE_END = /[.!?…]["»”']?$/;
/** Au plus, on remonte d'autant avant le passage trouvé pour prendre le début de la phrase. */
const LEAD_MAX = 6;
/** Petite marge avant le premier mot (la voix ne démarre pas net). */
const LEAD = 0.2;

/**
 * Bornes d'un nouveau clip autour d'un passage trouvé : il commence au début de la phrase (au
 * plus quelques secondes avant), dure de 15 à 45 s (fin de mot), et ne chevauche aucun clip
 * existant. Renvoie null s'il n'y a pas la place (passage déjà dans un clip, ou trop serré
 * entre deux clips).
 */
export function clipRangeForHit(
  hit: Pick<SearchHit, "from" | "to">,
  words: readonly TranscriptWord[],
  duration: number,
  clips: readonly Pick<Clip, "start" | "end">[],
  length: { min: number; max: number } = CLIP_SECONDS,
): { start: number; end: number } | null {
  const at = words[hit.from]?.start;
  if (at === undefined || !(duration > 0)) return null;
  if (clips.some((c) => at >= c.start && at < c.end)) return null;
  // Place libre autour du passage.
  const lo = Math.max(0, ...clips.filter((c) => c.end <= at).map((c) => c.end));
  const hi = Math.min(duration, ...clips.filter((c) => c.start > at).map((c) => c.start));
  const min = Math.min(length.min, duration);
  if (hi - lo < min - 1e-6) return null;

  // Début de la phrase qui contient le passage.
  let first = hit.from;
  while (first > 0 && at - words[first - 1].start <= LEAD_MAX && !SENTENCE_END.test(words[first - 1].text.trim())) first--;
  const start = Math.max(lo, words[first].start - LEAD);
  const lastEnd = words[Math.min(hit.to, words.length - 1)].end;
  let b = fitClipBounds({ start, end: Math.max(start, lastEnd + 0.25) }, duration, words, length);
  // Pas de chevauchement : le clip est poussé dans la place libre, sans dépasser sa durée.
  if (b.end > hi) b = { start: Math.max(lo, hi - (b.end - b.start)), end: hi };
  if (b.start < lo) b = { start: lo, end: Math.min(hi, lo + (b.end - b.start)) };
  const round = (t: number) => Math.round(t * 100) / 100;
  const out = { start: round(Math.max(b.start, lo)), end: round(Math.min(b.end, hi)) };
  // Arrondis : jamais sur un clip voisin.
  if (out.start < lo) out.start = Math.ceil(lo * 100) / 100;
  if (out.end > hi) out.end = Math.floor(hi * 100) / 100;
  if (out.end - out.start < min - 0.01 || at < out.start || at >= out.end) return null;
  return out;
}
