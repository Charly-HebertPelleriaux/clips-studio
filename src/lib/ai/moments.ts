/**
 * Meilleurs moments : préparation de la transcription pour l'analyse, puis contrôle
 * des propositions de l'IA (on ne leur fait jamais confiance telles quelles).
 * Les fonctions de cette partie sont « pures » (tests/moments.test.ts).
 */
import type { LanguageCode } from "../languages";
import { OFFER_LIMIT_CODES, OfferLimitError } from "../offer";
import { aiConfigured, functionHeaders, functionUrl, SESSION_EXPIRED } from "./config";
import { buildCues, type TranscriptWord } from "./transcript";

export interface Moment {
  start: number;
  end: number;
  /** Potentiel estimé, de 0 à 100. */
  score: number;
  title: string;
  reason: string;
  /** Accroche proposée pour l'écran. */
  hook: string;
}

export interface MomentLength {
  min: number;
  max: number;
}

export const MOMENT_LENGTHS = {
  short: { min: 15, max: 30 },
  medium: { min: 30, max: 60 },
  long: { min: 60, max: 90 },
} as const satisfies Record<string, MomentLength>;
export type MomentLengthKey = keyof typeof MOMENT_LENGTHS;

/** Nombre de moments demandés selon la durée : 3 pour une vidéo courte, jusqu'à 10 pour 1 h et plus. */
export function momentCount(duration: number): number {
  return Math.min(10, Math.max(3, Math.ceil(duration / 300)));
}

/** Transcription en lignes horodatées (phrases regroupées : moins de texte à envoyer). */
export function transcriptLines(words: TranscriptWord[]): { t: number; text: string }[] {
  return buildCues(words, { maxChars: 140, maxWords: 30, maxDuration: 12, pauseSeconds: 1.2 }).map((c) => ({
    t: Math.round(c.start * 10) / 10,
    text: c.text,
  }));
}

const clean = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";

/**
 * Contrôle les propositions : instants valides, durée raisonnable, pas de chevauchement
 * (on garde la mieux notée), textes raccourcis, classement par note.
 */
export function sanitizeMoments(raw: unknown[], duration: number, length: MomentLength, count: number): Moment[] {
  const candidates: Moment[] = [];
  for (const r of raw) {
    const m = r as Partial<Record<keyof Moment, unknown>>;
    const start = Number(m.start);
    const end = Number(m.end);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    const s = Math.max(0, start);
    const e = Math.min(duration, end);
    const len = e - s;
    // Tolérance : l'IA respecte mal les durées exactes.
    if (len < length.min * 0.6 || len > length.max * 1.5) continue;
    candidates.push({
      start: s,
      end: e,
      score: Math.round(Math.min(100, Math.max(0, Number(m.score) || 0))),
      title: clean(m.title, 80),
      reason: clean(m.reason, 240),
      hook: clean(m.hook, 120),
    });
  }
  candidates.sort((a, b) => b.score - a.score);
  const kept: Moment[] = [];
  for (const c of candidates) {
    const overlaps = kept.some((k) => Math.min(k.end, c.end) - Math.max(k.start, c.start) > 0.3 * (c.end - c.start));
    if (!overlaps) kept.push(c);
    if (kept.length >= count) break;
  }
  return kept;
}

/** Cale le début et la fin sur des mots entiers (avec une petite marge), pour ne pas couper une syllabe. */
export function snapToWords(m: Moment, words: TranscriptWord[], duration: number): Moment {
  const inside = words.filter((w) => w.end > m.start - 0.5 && w.start < m.end + 0.5);
  if (inside.length === 0) return m;
  const first = inside.find((w) => w.start >= m.start - 0.5) ?? inside[0];
  const last = [...inside].reverse().find((w) => w.end <= m.end + 0.5) ?? inside[inside.length - 1];
  return {
    ...m,
    start: Math.max(0, first.start - 0.15),
    end: Math.min(duration, Math.max(last.end + 0.25, first.start + 1)),
  };
}

export class MomentsError extends Error {}

/** Demande les meilleurs moments à la fonction serveur « analyze » (Gemini), puis les contrôle. */
const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new MomentsError("Analyse annulée."));
    });
  });

export async function findMoments(
  words: TranscriptWord[],
  options: { duration: number; language: LanguageCode | null; length: MomentLength; signal?: AbortSignal },
): Promise<Moment[]> {
  if (!aiConfigured) throw new MomentsError("Le service d'analyse n'est pas configuré.");
  const lines = transcriptLines(words);
  if (lines.length === 0) throw new MomentsError("La transcription est vide : aucune parole détectée.");
  const count = momentCount(options.duration);

  const headers = { ...(await functionHeaders()), "Content-Type": "application/json" };
  const send = () =>
    fetch(functionUrl("analyze"), {
      method: "POST",
      headers,
      body: JSON.stringify({
        language: options.language,
        duration: options.duration,
        lines,
        minSeconds: options.length.min,
        maxSeconds: options.length.max,
        count,
      }),
      signal: options.signal,
    });

  // Une seconde tentative après 3 s si la connexion a sauté ou si le service est surchargé.
  let res: Response | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await pause(3000, options.signal);
    try {
      res = await send();
    } catch {
      if (options.signal?.aborted) throw new MomentsError("Analyse annulée.");
      res = null;
      continue;
    }
    if (![500, 502, 503, 504].includes(res.status)) break;
  }
  if (!res) throw new MomentsError("Connexion impossible au service d'analyse. Vérifiez votre connexion Internet.");
  const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string; moments?: unknown[] };
  if (res.status === 401) throw new MomentsError(SESSION_EXPIRED);
  // Offre : vidéo trop longue (403) ou crédits épuisés (402) : message du serveur, avec lien vers les offres.
  if ((res.status === 402 || res.status === 403) && data.code && OFFER_LIMIT_CODES.has(data.code) && data.error) {
    throw new OfferLimitError(data.error);
  }
  if ([500, 502, 503, 504].includes(res.status)) {
    throw new MomentsError("Le service d'analyse est indisponible pour le moment (surcharge ou panne). Réessayez dans quelques minutes.");
  }
  if (!res.ok) throw new MomentsError(data.error ?? `L'analyse a échoué (${res.status}).`);
  return sanitizeMoments(data.moments ?? [], options.duration, options.length, count).map((m) =>
    snapToWords(m, words, options.duration),
  );
}
