/**
 * Transcription : assemblage des tranches et découpage en sous-titres.
 * Logique « pure », sans réseau (testée dans tests/transcript.test.ts).
 * Tous les instants sont en secondes depuis le début de la vidéo source.
 */
import type { SubtitleCue } from "../edit-plan";
import type { LanguageCode } from "../languages";
import type { Loudness } from "../video/loudness";
import type { SoundTrack } from "../audio/sound-events";
import type { ReactionTrack } from "./reactions";
import { trailingLinks } from "./sentences";

export interface TranscriptWord {
  text: string;
  start: number;
  end: number;
}

export interface Transcript {
  version: 1;
  /** Langue détectée (null si autre que français ou anglais). */
  language: LanguageCode | null;
  words: TranscriptWord[];
  /** Volume sonore mesuré pendant l'extraction (absent des transcriptions plus anciennes). */
  loudness?: Loudness;
  /**
   * Sons reconnus pendant l'extraction (rires, applaudissements…) : absents des transcriptions plus
   * anciennes, ou si la reconnaissance des sons n'était pas disponible.
   */
  sounds?: SoundTrack;
  /**
   * Réactions visibles (sourire, surprise…) repérées sur les passages candidats, avant l'analyse :
   * absentes des transcriptions plus anciennes, ou si le repérage n'était pas disponible.
   */
  reactions?: ReactionTrack;
  /** Partie de la vidéo transcrite (absente : toute la vidéo). */
  range?: { start: number; end: number };
  model: string;
  createdAt: number;
}

/** Résultat brut d'une tranche, tel que renvoyé par la fonction serveur (instants relatifs à la tranche). */
export interface ChunkResult {
  /** Début et fin de la tranche dans la vidéo source. */
  start: number;
  end: number;
  language: string | null;
  words: { word: string; start: number; end: number }[];
  segments: { start: number; end: number; noSpeech: number; text?: string }[];
}

/** Au-delà, un passage est considéré comme du silence (Whisper y invente parfois des phrases). */
const NO_SPEECH_THRESHOLD = 0.8;

/**
 * Phrases que Whisper invente sur la musique, les bruits ou le silence (« Thank you. » répété,
 * crédits de sous-titrage…). Vérifié : 243 « Thank you » sur une heure de mire sans parole.
 */
const HALLUCINATIONS = [
  "thank you",
  "thanks for watching",
  "thank you for watching",
  "you",
  "bye",
  "merci",
  "merci davoir regarde",
  "abonnezvous",
  "soustitrage st 501",
  "soustitrage st501",
  "soustitrage societe radiocanada",
];
const normalize = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9 ]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(?<=sous) (?=titr)/g, "")
    .replace(/abonnez vous/g, "abonnezvous")
    .replace(/radio canada/g, "radiocanada");

/**
 * Passages à écarter : silence selon Whisper, phrase inventée connue (si elle se répète ou
 * si Whisper doute qu'il y ait de la parole), ou même phrase répétée en boucle (5 fois ou plus).
 */
export function suspiciousSegments(segments: ChunkResult["segments"]): ChunkResult["segments"] {
  const texts = segments.map((s) => normalize(s.text ?? ""));
  const count = new Map<string, number>();
  for (const t of texts) if (t) count.set(t, (count.get(t) ?? 0) + 1);
  return segments.filter((s, i) => {
    if (s.noSpeech > NO_SPEECH_THRESHOLD) return true;
    const t = texts[i];
    if (!t) return false;
    const known = HALLUCINATIONS.includes(t) || t.includes("amaraorg");
    if (known && ((count.get(t) ?? 0) >= 3 || s.noSpeech > 0.4)) return true;
    // Boucle : la même phrase sur 5 passages d'affilée.
    let run = 1;
    for (let j = i - 1; j >= 0 && texts[j] === t; j--) run++;
    for (let j = i + 1; j < texts.length && texts[j] === t; j++) run++;
    return run >= 5;
  });
}

/** Mots des phrases inventées connues (« Thank you », « Merci »…). */
const HALLUCINATION_WORDS = new Set(HALLUCINATIONS.flatMap((h) => h.split(" ")).concat(["thanks", "for", "watching"]));

/** Parole réelle minimale pour chercher des moments forts dans le texte (sinon : vidéo sans parole). */
export const MIN_SPEECH_WORDS = 8;

/**
 * Nettoie une transcription déjà enregistrée : celles faites avant le filtre des phrases
 * inventées peuvent ne contenir que « Thank you. » répété (vidéo sans parole). Si ces mots
 * forment l'essentiel du texte, ils sont retirés ; une vraie parole n'est jamais touchée.
 */
export function dropHallucinatedWords(words: TranscriptWord[]): TranscriptWord[] {
  if (!words.length) return words;
  const fake = (w: TranscriptWord) => {
    const n = normalize(w.text);
    return !n || HALLUCINATION_WORDS.has(n);
  };
  const share = words.filter(fake).length / words.length;
  return share >= 0.6 ? words.filter((w) => !fake(w)) : words;
}

/**
 * Débit minimal sur toute la vidéo (mots par minute) : en dessous, quelques mots épars (jeu sans
 * commentaire, musique, micro coupé) ; l'IA du texte découperait autour d'eux. Seuil repris
 * d'OpenShorts (MIT), mesuré sur des vidéos de jeu et de musique.
 */
export const MIN_SPEECH_WORDS_PER_MIN = 5;

/** La vidéo contient-elle assez de parole pour une sélection par le texte ? `duration` : durée de la vidéo (s). */
export const hasSpeech = (words: TranscriptWord[], duration?: number) =>
  words.length >= MIN_SPEECH_WORDS && !(duration && duration > 0 && (words.length * 60) / duration < MIN_SPEECH_WORDS_PER_MIN);

/** « French » → « fr », « english » → « en » ; autre langue → null. */
export function normalizeLanguage(raw: string | null | undefined): LanguageCode | null {
  const v = (raw ?? "").trim().toLowerCase();
  if (v === "fr" || v === "french" || v === "français" || v === "francais") return "fr";
  if (v === "en" || v === "english" || v === "anglais") return "en";
  return null;
}

/**
 * Assemble les tranches en une seule liste de mots, aux instants de la vidéo source.
 * Dans la zone où deux tranches se chevauchent, on coupe au milieu : les mots d'avant
 * viennent de la première tranche, ceux d'après de la suivante (pas de doublon).
 */
export function mergeChunks(chunks: ChunkResult[]): TranscriptWord[] {
  const sorted = [...chunks].sort((a, b) => a.start - b.start);
  const out: TranscriptWord[] = [];
  sorted.forEach((chunk, i) => {
    const prev = sorted[i - 1];
    const next = sorted[i + 1];
    const from = prev ? (prev.end + chunk.start) / 2 : -Infinity;
    const to = next ? (chunk.end + next.start) / 2 : Infinity;
    const dropped = suspiciousSegments(chunk.segments);
    for (const w of chunk.words) {
      const text = w.word.trim();
      if (!text) continue;
      const middle = (w.start + w.end) / 2;
      if (dropped.some((s) => middle >= s.start && middle <= s.end)) continue;
      const start = chunk.start + w.start;
      if (start < from || start >= to) continue;
      out.push({ text, start, end: Math.max(start, chunk.start + w.end) });
    }
  });
  return out.sort((a, b) => a.start - b.start);
}

/**
 * Fin de la tranche précédente, envoyée à Whisper avec la suivante (champ `prompt`) : orthographe
 * des noms et ponctuation gardées d'une tranche à l'autre (les fins de phrase servent aux bornes
 * des clips). Seule la parole d'avant le début de la tranche suivante, hors passages suspects.
 */
export function chunkPrompt(prev: ChunkResult, nextStart: number, max = 240): string {
  const until = nextStart - prev.start;
  const dropped = suspiciousSegments(prev.segments);
  const words = prev.words.filter((w) => {
    const middle = (w.start + w.end) / 2;
    return w.end <= until && w.word.trim() && !dropped.some((s) => middle >= s.start && middle <= s.end);
  });
  let text = "";
  for (let i = words.length - 1; i >= 0; i--) {
    const next = `${words[i].word.trim()} ${text}`.trim();
    if (next.length > max) break;
    text = next;
  }
  return text;
}

/** Langue la plus fréquente parmi les tranches. */
export function detectLanguage(chunks: Pick<ChunkResult, "language" | "words">[]): LanguageCode | null {
  const votes = new Map<LanguageCode, number>();
  for (const c of chunks) {
    const lang = normalizeLanguage(c.language);
    if (lang) votes.set(lang, (votes.get(lang) ?? 0) + Math.max(1, c.words.length));
  }
  let best: LanguageCode | null = null;
  let max = 0;
  for (const [lang, n] of votes) if (n > max) [best, max] = [lang, n];
  return best;
}

export interface CueOptions {
  /** Nombre de caractères maximal (environ deux lignes courtes). */
  maxChars: number;
  maxWords: number;
  /** Durée maximale d'un sous-titre, en secondes. */
  maxDuration: number;
  /** Un silence plus long que ceci commence un nouveau sous-titre. */
  pauseSeconds: number;
}

export const DEFAULT_CUE_OPTIONS: CueOptions = { maxChars: 32, maxWords: 7, maxDuration: 3, pauseSeconds: 0.7 };
/** Vitesse de lecture des sous-titres (norme courante : 17 caractères par seconde). */
const READING_CPS = 17;
/** Maintien maximal d'un sous-titre après son dernier mot, en secondes. */
const HOLD_MAX = 0.6;

/** Regroupe les mots en sous-titres courts, coupés aux pauses et aux fins de phrase. */
export function buildCues(words: TranscriptWord[], options: CueOptions = DEFAULT_CUE_OPTIONS): SubtitleCue[] {
  const cues: SubtitleCue[] = [];
  let current: TranscriptWord[] = [];

  const flush = () => {
    if (current.length === 0) return;
    cues.push({
      start: current[0].start,
      end: Math.max(current[current.length - 1].end, current[0].start + 0.4),
      text: current.map((w) => w.text).join(" "),
      words: current.map((w) => ({ start: w.start, end: w.end, text: w.text })),
    });
    current = [];
  };

  const charsOf = (ws: TranscriptWord[]) => ws.reduce((n, w) => n + w.text.length + 1, -1);
  for (const word of words) {
    if (current.length > 0) {
      const last = current[current.length - 1];
      if (word.start - last.end > options.pauseSeconds || /[.!?…]$/.test(last.text)) {
        flush();
      } else if (
        charsOf([...current, word]) > options.maxChars ||
        current.length >= options.maxWords ||
        word.end - current[0].start > options.maxDuration
      ) {
        // Coupure imposée par la longueur : un mot-outil final passe au sous-titre suivant.
        const carry = current.slice(current.length - trailingLinks(current));
        const fits = charsOf([...carry, word]) <= options.maxChars && carry.length < options.maxWords;
        if (fits && carry.length) current = current.slice(0, -carry.length);
        flush();
        if (fits) current = carry;
      }
    }
    current.push(word);
  }
  flush();

  // Parole rapide : le sous-titre reste le temps d'être lu (17 caractères par seconde), 0,6 s de
  // plus au plus et jamais au-delà du suivant (pas de texte figé pendant une vraie pause).
  for (let i = 0; i < cues.length; i++) {
    const missing = cues[i].text.length / READING_CPS - (cues[i].end - cues[i].start);
    if (missing > 0) cues[i].end = Math.min(cues[i + 1]?.start ?? Infinity, cues[i].end + Math.min(HOLD_MAX, missing));
  }
  // Un sous-titre reste affiché jusqu'au suivant s'ils sont très proches (lecture plus confortable).
  for (let i = 0; i < cues.length - 1; i++) {
    const gap = cues[i + 1].start - cues[i].end;
    if (gap > 0 && gap < 0.3) cues[i].end = cues[i + 1].start;
  }
  return cues;
}

/** Sous-titres qui touchent l'intervalle [start, end] (ceux d'un extrait). */
export function cuesInRange(cues: SubtitleCue[], start: number, end: number): SubtitleCue[] {
  return cues.filter((c) => c.end > start && c.start < end);
}
