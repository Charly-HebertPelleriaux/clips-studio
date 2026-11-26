/**
 * Analyse visuelle des moments forts (offres Pro et Ultra) : déroulé côté navigateur.
 *
 * 1. Plan (lib/ai/visual.ts) : les meilleurs passages candidats du moteur actuel, quelques
 *    instants chacun, dans le budget de l'offre.
 * 2. Passages déjà examinés pour cette vidéo (piste gardée dans le navigateur) : réutilisés, sans
 *    nouvel envoi ni nouveau coût. S'il ne reste rien à examiner, aucun appel.
 * 3. Images extraites, réduites et compressées ici (lib/video/visual-frames.ts).
 * 4. Fonction serveur « vision » (Gemini) : images + texte et indices sonores de chaque passage.
 * 5. Réponse contrôlée, ajoutée à la piste gardée.
 * En cas d'échec à n'importe quelle étape, l'appelant continue SANS analyse visuelle (état
 * « failed » ou « quota ») : les clips sont choisis comme avant.
 */
import type { LanguageCode } from "../languages";
import type { SoundTrack } from "../audio/sound-events";
import { getUiLanguage } from "../../i18n";
import type { ReactionTrack } from "./reactions";
import type { TranscriptWord } from "./transcript";
import { aiConfigured, functionHeaders, functionUrl } from "./config";
import {
  mergeVisual,
  missingCandidates,
  parseVisualResults,
  planVisualAnalysis,
  type VisualCandidatePlan,
  type VisualTier,
  type VisualTrack,
} from "./visual";
import type { VisualFramesResult } from "../video/visual-frames";

/** Résultat de l'analyse visuelle pour l'analyse en cours (gardé avec les moments). */
export type VisualStatus = "used" | "failed" | "quota";

export class VisualError extends Error {
  constructor(
    message: string,
    readonly code: "quota" | "plan" | "network" | "server" | "empty" | "frames" = "server",
  ) {
    super(message);
  }
}

/** Jetons et coût mesurés par la fonction serveur (usageMetadata de Gemini). */
export interface VisionUsage {
  model: string;
  images: number;
  imageTokens: number;
  textTokens: number;
  outputTokens: number;
  thoughtsTokens: number;
  cachedTokens: number;
  /** Coût réel ($), d'après les jetons comptés par Gemini. */
  costUsd: number;
  /** Coût estimé avant l'appel ($) et budget de l'offre ($). */
  estimateUsd: number;
  budgetUsd: number;
  /** Durée de l'appel à Gemini (ms). */
  ms: number;
  /** Images retirées par le serveur pour tenir dans le budget. */
  trimmed: number;
}

export interface VisualRun {
  track: VisualTrack | null;
  /** Lectures obtenues par CET appel (0 : tout venait de la piste gardée). */
  fresh: number;
  usage: VisionUsage | null;
  stats: {
    planned: number;
    reused: number;
    frames: number;
    duplicates: number;
    bytes: number;
    extractMs: number;
    callMs: number;
    totalMs: number;
  };
}

/** Délai maximal de l'appel à la fonction serveur. */
const TIMEOUT_MS = 90_000;

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0);

export function parseVisionUsage(raw: unknown): VisionUsage | null {
  const u = raw as Record<string, unknown> | null;
  if (!u || typeof u !== "object" || typeof u.model !== "string") return null;
  return {
    model: u.model,
    images: num(u.images),
    imageTokens: num(u.imageTokens),
    textTokens: num(u.textTokens),
    outputTokens: num(u.outputTokens),
    thoughtsTokens: num(u.thoughtsTokens),
    cachedTokens: num(u.cachedTokens),
    costUsd: num(u.costUsd),
    estimateUsd: num(u.estimateUsd),
    budgetUsd: num(u.budgetUsd),
    ms: num(u.ms),
    trimmed: num(u.trimmed),
  };
}

export interface VisionRequest {
  language: LanguageCode | null;
  ui: "fr" | "en";
  duration: number;
  candidates: { id: string; start: number; end: number; text: string; signals: string; frames: { t: number; data: string }[] }[];
  /** Gemini Flash au lieu de Flash-Lite (Ultra seulement, vérifié par le serveur). */
  deep?: boolean;
}

/** Appel à la fonction serveur « vision ». */
export async function requestVision(body: VisionRequest, signal?: AbortSignal): Promise<{ results: unknown; model: string; usage: VisionUsage | null }> {
  if (!aiConfigured) throw new VisualError("Analyse visuelle non configurée", "server");
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const both = signal && "any" in AbortSignal ? AbortSignal.any([signal, timeout]) : (signal ?? timeout);
  let res: Response;
  try {
    res = await fetch(functionUrl("vision"), {
      method: "POST",
      headers: { ...(await functionHeaders()), "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: both,
    });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new VisualError("Service d'analyse visuelle injoignable", "network");
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string; results?: unknown; model?: unknown; usage?: unknown };
  if (res.status === 402 && data.code === "visual") throw new VisualError(data.error ?? "Quota", "quota");
  if (res.status === 403 && data.code === "visual-plan") throw new VisualError(data.error ?? "Offre", "plan");
  if (!res.ok) throw new VisualError(data.error ?? `Analyse visuelle refusée (${res.status})`, "server");
  return { results: data.results, model: typeof data.model === "string" ? data.model : "", usage: parseVisionUsage(data.usage) };
}

/** Passages choisis au son (vidéo sans parole) → candidats de l'analyse visuelle. */
export function soundCandidates(moments: { start: number; end: number }[]): { id: string; start: number; end: number; signals: string }[] {
  return moments.map((m, i) => ({ id: `s${i + 1}`, start: m.start, end: m.end, signals: "" }));
}

/** Déroulé complet (voir en tête du fichier). `extract` et `request` : remplaçables pour les tests. */
export async function runVisualAnalysis(input: {
  file: File;
  candidates: { id: string; start: number; end: number; signals?: string }[];
  words: TranscriptWord[];
  duration: number;
  language: LanguageCode | null;
  tier: VisualTier;
  /** Gemini Flash (Réflexion Auto ou Supérieur, en Ultra) : moins d'images dans le même budget. */
  deep?: boolean;
  sounds?: SoundTrack;
  reactions?: ReactionTrack;
  cached?: VisualTrack | null;
  signal?: AbortSignal;
  onProgress?: (p: number) => void;
  extract?: (file: File, candidates: VisualCandidatePlan[], o: { signal?: AbortSignal; onProgress?: (p: number) => void }) => Promise<VisualFramesResult>;
  request?: typeof requestVision;
}): Promise<VisualRun> {
  const startedAt = Date.now();
  const plan = planVisualAnalysis(input.candidates, input.words, input.tier, {
    sounds: input.sounds,
    reactions: input.reactions,
    ...(input.deep ? { model: "gemini-3.5-flash" } : {}),
  });
  const todo = missingCandidates(plan, input.cached);
  const stats: VisualRun["stats"] = {
    planned: plan.candidates.length,
    reused: plan.candidates.length - todo.candidates.length,
    frames: 0,
    duplicates: 0,
    bytes: 0,
    extractMs: 0,
    callMs: 0,
    totalMs: 0,
  };
  // Tout a déjà été vu pour cette vidéo : aucun envoi, aucun coût.
  if (todo.candidates.length === 0) {
    stats.totalMs = Date.now() - startedAt;
    return { track: input.cached ?? null, fresh: 0, usage: null, stats };
  }
  const extract = input.extract ?? (await import("../video/visual-frames")).extractVisualFrames;
  const frames = await extract(input.file, todo.candidates, { signal: input.signal, onProgress: (p) => input.onProgress?.(p * 0.4) });
  stats.frames = frames.stats.kept;
  stats.duplicates = frames.stats.duplicates;
  stats.bytes = frames.stats.bytes;
  stats.extractMs = frames.stats.ms;
  const sent = frames.candidates.filter((c) => c.frames.length > 0);
  if (sent.length === 0) throw new VisualError("Aucune image lisible", "frames");

  input.onProgress?.(0.45);
  const callStart = Date.now();
  const request = input.request ?? requestVision;
  const answer = await request(
    {
      language: input.language,
      ui: getUiLanguage(),
      duration: input.duration,
      candidates: sent.map((c) => ({
        id: c.id,
        start: c.start,
        end: c.end,
        text: c.text,
        signals: c.signals,
        frames: c.frames.map((f) => ({ t: f.t, data: f.data })),
      })),
      ...(input.deep ? { deep: true } : {}),
    },
    input.signal,
  );
  stats.callMs = Date.now() - callStart;
  // Instants : ceux des images réellement envoyées (les images en double ont été retirées).
  const readings = parseVisualResults(answer.results, { candidates: sent });
  if (readings.length === 0) throw new VisualError("Réponse vide", "empty");
  stats.totalMs = Date.now() - startedAt;
  input.onProgress?.(1);
  return { track: mergeVisual(input.cached, readings, answer.model || undefined), fresh: readings.length, usage: answer.usage, stats };
}
