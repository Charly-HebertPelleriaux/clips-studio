/**
 * Recherche intelligente (« Recherche IA ») dans une vidéo déjà analysée (17 novembre 2026).
 *
 * L'utilisateur décrit le passage cherché en langage courant (« le moment où je parle du prix »,
 * « quand tout le monde rigole »). La transcription DÉJÀ gardée dans ce navigateur est découpée en
 * lignes numérotées (phrases regroupées, plus les rires et applaudissements repérés par la
 * reconnaissance des sons), puis envoyée avec la demande à la fonction serveur « search »
 * (Gemini Flash-Lite). La vidéo et le son ne sont jamais envoyés.
 *
 * L'IA ne renvoie que des NUMÉROS de lignes : les instants, le texte affiché et les clips créés
 * viennent de la transcription elle-même. Un passage ne peut donc pas être inventé ; une réponse
 * qui désigne une ligne inexistante est écartée.
 *
 * Coût : un appel seulement quand l'utilisateur lance la recherche ; une demande identique sur la
 * même transcription est resservie depuis ce navigateur (IndexedDB), sans appel ni consommation.
 * La recherche par mots-clés (lib/transcript-search.ts) reste gratuite et entièrement locale.
 *
 * Fonctions « pures » testées dans tests/smart-search.test.ts (sauf l'appel réseau).
 */
import { t } from "../../i18n";
import { analyzeSounds, type SoundEvent, type SoundTrack } from "../audio/sound-events";
import { OFFER_LIMIT_CODES, OfferLimitError } from "../offer";
import { normalizeForSearch, type SearchHit } from "../transcript-search";
import type { Loudness } from "../video/loudness";
import { aiConfigured, functionHeaders, functionUrl, sessionExpiredMessage } from "./config";
import { normalizeFocus } from "./focus";
import type { TranscriptWord } from "./transcript";

/** Version du découpage et des résultats : la changer invalide les recherches gardées. */
export const SMART_SEARCH_VERSION = 1;
/** Demande : caractères minimum (hors espaces) et maximum (comme la consigne d'analyse). */
export const SMART_QUERY_MIN = 2;
export const SMART_QUERY_MAX = 200;
/** Passages au plus dans une réponse, lignes au plus par passage (mêmes valeurs que le serveur). */
export const SMART_MAX_RESULTS = 5;
export const SMART_MAX_SPAN = 12;
const MAX_WHY = 160;

/** Sons repérés transmis à l'IA (les autres familles ne servent pas à retrouver un passage). */
export const SMART_SOUNDS = ["laughter", "applause", "cheering", "scream"] as const;
export type SmartSound = (typeof SMART_SOUNDS)[number];
/** Sons repérés au plus (un par événement) : borne la taille de la demande. */
const MAX_SOUND_LINES = 300;

/** Découpage des lignes (comme les lignes envoyées à l'analyse des moments forts). */
const LINE = { maxChars: 140, maxWords: 30, maxDuration: 12, pause: 1.2 };
const SENTENCE_END = /[.!?…]["»”']?$/;

/** Une ligne numérotée envoyée à l'IA : des paroles, ou un son repéré. */
export interface SmartLine {
  /** Début (s, vidéo source). */
  t: number;
  /** Fin (s). */
  end: number;
  /** Paroles (absent pour un son). */
  text?: string;
  /** Son repéré (absent pour des paroles). */
  sound?: SmartSound;
  /** Mots de la transcription couverts (indices) ; pour un son, mots dits autour ; -1 : aucun. */
  from: number;
  to: number;
}

/**
 * Transcription → lignes numérotées : mots regroupés en phrases (140 caractères, 30 mots, 12 s au
 * plus, coupure aux pauses et aux fins de phrase), et sons repérés (rires, applaudissements,
 * acclamations, cris ; hors ambiance permanente), le tout dans l'ordre de la vidéo.
 */
export function smartSearchLines(words: readonly TranscriptWord[], sounds?: SoundTrack, loudness?: Loudness): SmartLine[] {
  const lines: SmartLine[] = [];
  let cur: { from: number; to: number; parts: string[]; chars: number } | null = null;
  const flush = () => {
    if (!cur) return;
    lines.push({ t: words[cur.from].start, end: words[cur.to].end, text: cur.parts.join(" "), from: cur.from, to: cur.to });
    cur = null;
  };
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const text = w.text.trim();
    if (!text) continue;
    if (cur) {
      const c: { from: number; to: number; parts: string[]; chars: number } = cur;
      const prev = words[c.to];
      const lastText = c.parts[c.parts.length - 1];
      const tooLong = c.chars + 1 + text.length > LINE.maxChars || c.parts.length >= LINE.maxWords || w.end - words[c.from].start > LINE.maxDuration;
      const pause = w.start - prev.end >= LINE.pause;
      const sentence = SENTENCE_END.test(lastText) && c.chars >= 40;
      if (tooLong || pause || sentence) flush();
    }
    if (!cur) cur = { from: i, to: i, parts: [], chars: -1 };
    const c: { from: number; to: number; parts: string[]; chars: number } = cur;
    c.parts.push(text);
    c.chars += text.length + 1;
    c.to = i;
  }
  flush();

  if (sounds) {
    let events: SoundEvent[];
    try {
      events = analyzeSounds(sounds, loudness).events;
    } catch {
      events = []; // piste abîmée : la recherche se fait sur les paroles seules
    }
    const soundLines = events
      .filter((e) => (SMART_SOUNDS as readonly string[]).includes(e.family) && !e.ambient)
      .slice(0, MAX_SOUND_LINES)
      .map((e): SmartLine => {
        const [from, to] = wordsAround(words, e.start, e.end);
        return { t: e.start, end: e.end, sound: e.family as SmartSound, from, to };
      });
    if (soundLines.length) {
      // Dans l'ordre de la vidéo ; à instant égal, les paroles d'abord (le son y réagit).
      return [...lines, ...soundLines].sort((a, b) => a.t - b.t || Number(Boolean(a.sound)) - Number(Boolean(b.sound)));
    }
  }
  return lines;
}

/** Mots dits pendant un son ou juste autour (2 s) ; sinon le mot le plus proche ; [-1, -1] sans mots. */
function wordsAround(words: readonly TranscriptWord[], start: number, end: number): [number, number] {
  let from = -1;
  let to = -1;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w.end >= start - 2 && w.start <= end + 2) {
      if (from < 0) from = i;
      to = i;
    }
  }
  if (from >= 0 || !words.length) return [from, to];
  let best = 0;
  for (let i = 1; i < words.length; i++) {
    if (Math.abs(words[i].start - start) < Math.abs(words[best].start - start)) best = i;
  }
  return [best, best];
}

/** Lignes telles qu'envoyées à la fonction serveur (numéro = position dans la liste). */
export function smartPayloadLines(lines: readonly SmartLine[]): ({ t: number; text: string } | { t: number; sound: SmartSound })[] {
  const round = (v: number) => Math.round(v * 10) / 10;
  return lines.map((l) => (l.sound ? { t: round(l.t), sound: l.sound } : { t: round(l.t), text: l.text ?? "" }));
}

/** Demande nettoyée (même règle que le serveur) ; chaîne vide si rien d'utile. */
export function normalizeSmartQuery(raw: unknown): string {
  return normalizeFocus(raw).slice(0, SMART_QUERY_MAX).trim();
}

/** La demande est-elle assez longue pour être envoyée ? */
export const smartQueryReady = (raw: string) => normalizeSmartQuery(raw).replace(/\s/g, "").length >= SMART_QUERY_MIN;

/**
 * Clé du cache d'une demande : la même demande (majuscules, accents et ponctuation ignorés), sur
 * la même transcription (vidéo + date de la transcription), dans la même langue d'affichage.
 */
export function smartCacheKey(videoKey: string, transcriptStamp: string, ui: string, query: string): string {
  return `ai-search|v${SMART_SEARCH_VERSION}|${ui}|${videoKey}|${transcriptStamp}|${normalizeForSearch(normalizeSmartQuery(query))}`;
}

/** Empreinte de la transcription : une nouvelle transcription donne d'autres numéros de lignes. */
export const transcriptStamp = (tr: { createdAt: number; words: readonly unknown[] }) => `${tr.createdAt}:${tr.words.length}`;

export type SmartFit = "exact" | "close";
export type SmartSpeaker = "none" | "transcript" | "unverified";

/** Réponse contrôlée (numéros de lignes) : c'est elle qui est gardée en cache. */
export interface SmartResult {
  from: number;
  to: number;
  fit: SmartFit;
  speaker: SmartSpeaker;
  why: string;
}

/**
 * Contrôle de la réponse : numéros de lignes existants (sinon écarté), passage borné à
 * SMART_MAX_SPAN lignes, aucun chevauchement, 5 passages au plus, explication courte.
 */
export function checkSmartResults(raw: unknown, lineCount: number): SmartResult[] {
  const out: SmartResult[] = [];
  if (!Array.isArray(raw)) return out;
  for (const item of raw) {
    if (out.length >= SMART_MAX_RESULTS) break;
    const r = (item ?? {}) as Record<string, unknown>;
    let from = Number(r.from);
    let to = Number(r.to);
    if (!Number.isInteger(from) || !Number.isInteger(to)) continue;
    if (from > to) [from, to] = [to, from];
    if (from < 0 || to >= lineCount) continue;
    to = Math.min(to, from + SMART_MAX_SPAN - 1);
    if (out.some((o) => from <= o.to && to >= o.from)) continue;
    out.push({
      from,
      to,
      fit: r.fit === "exact" ? "exact" : "close",
      speaker: r.speaker === "transcript" || r.speaker === "unverified" ? r.speaker : "none",
      why: typeof r.why === "string" ? r.why.replace(/\s+/g, " ").trim().slice(0, MAX_WHY) : "",
    });
  }
  return out;
}

/** Un passage trouvé, prêt à afficher : instants et texte tirés de la transcription. */
export interface SmartHit extends SearchHit {
  /** Lignes couvertes (numéros envoyés à l'IA). */
  lineFrom: number;
  lineTo: number;
  fit: SmartFit;
  speaker: SmartSpeaker;
  /** Explication de l'IA (courte ; affichée comme telle, jamais comme une citation). */
  why: string;
  /** Paroles du passage, telles que transcrites. */
  text: string;
  /** Sons repérés dans le passage (rires…), dans l'ordre. */
  sounds: SmartSound[];
}

/** Résultats contrôlés → passages affichables. Un passage sans aucun mot de transcription est écarté. */
export function smartHits(results: readonly SmartResult[], lines: readonly SmartLine[], words: readonly TranscriptWord[]): SmartHit[] {
  const hits: SmartHit[] = [];
  for (const r of results) {
    const span = lines.slice(r.from, r.to + 1);
    if (!span.length) continue;
    const speech = span.filter((l) => !l.sound);
    const mapped = span.filter((l) => l.from >= 0 && l.to >= 0 && l.to < words.length);
    if (!mapped.length) continue;
    const from = Math.min(...mapped.map((l) => l.from));
    const to = Math.max(...mapped.map((l) => l.to));
    const start = Math.min(...span.map((l) => l.t));
    const endAt = Math.max(...span.map((l) => l.end));
    hits.push({
      from,
      to,
      start,
      end: endAt - start >= 0.05 ? endAt : null,
      lineFrom: r.from,
      lineTo: r.to,
      fit: r.fit,
      speaker: r.speaker,
      why: r.why,
      text: speech.map((l) => l.text).join(" "),
      sounds: span.flatMap((l) => (l.sound ? [l.sound] : [])),
    });
  }
  return hits;
}

export class SmartSearchError extends Error {}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Envoie la demande à la fonction serveur « search » et renvoie les résultats contrôlés.
 * Une seconde tentative après 2 s si la connexion a sauté ou si le service est surchargé (une
 * recherche qui échoue côté serveur est rendue : elle ne compte pas).
 */
export async function runSmartSearch(options: {
  lines: readonly SmartLine[];
  query: string;
  duration: number;
  language: "fr" | "en" | null;
  ui: "fr" | "en";
  signal?: AbortSignal;
}): Promise<SmartResult[]> {
  if (!aiConfigured) throw new SmartSearchError(t.errors.analysisNotConfigured);
  const query = normalizeSmartQuery(options.query);
  if (!smartQueryReady(query)) throw new SmartSearchError(t.smartSearch.tooShort(SMART_QUERY_MIN));
  if (!options.lines.length) throw new SmartSearchError(t.errors.emptyTranscript);
  const headers = { ...(await functionHeaders()), "Content-Type": "application/json" };
  const body = JSON.stringify({
    language: options.language,
    ui: options.ui,
    duration: options.duration,
    query,
    lines: smartPayloadLines(options.lines),
  });
  let res: Response | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await pause(2000);
    if (options.signal?.aborted) throw new SmartSearchError(t.smartSearch.cancelled);
    try {
      res = await fetch(functionUrl("search"), { method: "POST", headers, body, signal: options.signal });
    } catch {
      if (options.signal?.aborted) throw new SmartSearchError(t.smartSearch.cancelled);
      res = null;
      continue;
    }
    if (![500, 502, 503, 504].includes(res.status)) break;
  }
  if (!res) throw new SmartSearchError(t.smartSearch.offline);
  const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string; results?: unknown };
  if (res.status === 401) throw new SmartSearchError(sessionExpiredMessage());
  if ((res.status === 402 || res.status === 403) && data.code && OFFER_LIMIT_CODES.has(data.code) && data.error) {
    throw new OfferLimitError(data.error);
  }
  // Fonction pas encore déployée (404) : message clair plutôt qu'un code.
  if (res.status === 404) throw new SmartSearchError(t.smartSearch.notDeployed);
  if ([500, 502, 503, 504].includes(res.status)) throw new SmartSearchError(data.error ?? t.smartSearch.down);
  if (!res.ok) throw new SmartSearchError(data.error ?? t.smartSearch.failed(res.status));
  return checkSmartResults(data.results, options.lines.length);
}
