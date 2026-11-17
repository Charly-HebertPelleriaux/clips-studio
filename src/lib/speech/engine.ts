/**
 * Calcul des coupes d'un clip dans le navigateur : lecture du son du clip (à sa qualité d'origine),
 * analyse (lib/speech/acoustics.ts), choix des coupes avec la transcription (lib/speech/plan.ts),
 * prises ratées repérées dans le texte puis vérifiées par le son (lib/speech/retakes.ts), contrôle
 * de chaque raccord (lib/speech/quality.ts). Aucun appel à l'IA : tout vient des mots horodatés.
 *
 * - Gratuit et local : rien n'est envoyé ; environ une demi-seconde par clip.
 * - Un calcul à la fois ; un même clip (mêmes bornes, mêmes réglages) n'est calculé qu'une fois
 *   pendant la visite, même s'il est demandé par plusieurs écrans (Résultats, studio, export).
 * - Son illisible (vidéo sans son, format inconnu) : repli prudent d'après la transcription.
 * - Volume harmonisé (lib/audio/level.ts) : mesuré pendant la même lecture du son, avec l'analyse
 *   déjà faite (parole, bruit de fond) ; gardé pour le clip (`clipLevel`, sans relire le son).
 */
import { LevelMeter, summarizeLevel, type LevelMeasure } from "../audio/level";
import type { Tighten, TightenSettings } from "../edit-plan";
import { TIGHTEN_ENGINE } from "../tighten";
import type { Loudness } from "../video/loudness";
import { analyzeFrames } from "./acoustics";
import { readClipAudio } from "./clip-audio";
import { measureFrames } from "./dsp";
import type { TextWord } from "./hesitations";
import { normalizeSettings, planCuts, type PlanReport } from "./plan";
import { yieldToMain } from "../async";

/** Son lu en plus de chaque côté du clip (contexte de l'analyse : bruit de fond, voix). */
const MARGIN = 1.5;

export interface TightenRequest {
  file: Blob & { name?: string; lastModified?: number };
  start: number;
  end: number;
  words: readonly TextWord[];
  loudness?: Loudness;
  settings?: Partial<TightenSettings> | null;
  /** Activée (sinon les coupes sont calculées mais pas appliquées). */
  enabled?: boolean;
  signal?: AbortSignal;
}

export interface TightenResult {
  tighten: Tighten;
  report: PlanReport;
  seconds: number;
  /** Mesure du volume du clip (même lecture du son) ; null si le son n'a pas pu être lu. */
  level: LevelMeasure | null;
}

const aborted = () => new DOMException("Analyse annulée", "AbortError");
const jobs = new Map<string, Promise<TightenResult>>();
let queue: Promise<unknown> = Promise.resolve();
const fileIds = new WeakMap<object, number>();
let nextFileId = 1;

function fileId(file: object): number {
  let id = fileIds.get(file);
  if (!id) fileIds.set(file, (id = nextFileId++));
  return id;
}

/** Mesures du volume faites pendant la visite (par fichier et bornes), et mesures demandées seules. */
const measured = new Map<string, LevelMeasure | null>();
const levels = new Map<string, Promise<LevelMeasure | null>>();
const levelKey = (file: object, start: number, end: number) => `${fileId(file)}|${start.toFixed(3)}|${end.toFixed(3)}`;

function keyOf(r: TightenRequest, settings: TightenSettings): string {
  const id = fileId(r.file);
  const inside = r.words.filter((w) => w.end > r.start - 3 && w.start < r.end + 3);
  const sig = `${inside.length}|${inside[0]?.start ?? 0}|${inside[inside.length - 1]?.end ?? 0}`;
  return `v${TIGHTEN_ENGINE}|${id}|${r.start.toFixed(3)}|${r.end.toFixed(3)}|${JSON.stringify(settings)}|${sig}`;
}

/** Laisse respirer l'interface entre deux étapes du calcul (sans minuteur : pas bridé en arrière-plan). */
const breathe = yieldToMain;

/** Lecture et analyse du son du clip (avec ses marges) ; mesure du volume au passage. */
async function listen(file: Blob, start: number, end: number, signal?: AbortSignal) {
  const meter = new LevelMeter(start, end);
  let pcm = null;
  try {
    pcm = await readClipAudio(file, start - MARGIN, end + MARGIN, signal, meter);
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    console.warn("Son du clip illisible : coupes d'après la transcription seule, volume non mesuré.", e);
  }
  if (signal?.aborted) throw aborted();
  await breathe();
  const audio = pcm ? analyzeFrames(measureFrames(pcm.data, pcm.sampleRate, pcm.start)) : null;
  const level = pcm ? summarizeLevel(meter.result(), audio, [start, end]) : null;
  measured.set(levelKey(file, start, end), level);
  await breathe();
  if (signal?.aborted) throw aborted();
  return { pcm, audio, level };
}

async function compute(r: TightenRequest, settings: TightenSettings): Promise<TightenResult> {
  const startedAt = performance.now();
  const { pcm, audio, level } = await listen(r.file, r.start, r.end, r.signal);
  const plan = planCuts({ words: r.words, start: r.start, end: r.end, settings, audio, pcm, loudness: r.loudness });
  return {
    tighten: {
      enabled: r.enabled ?? true,
      cuts: plan.cuts,
      settings,
      engine: TIGHTEN_ENGINE,
      basis: plan.report.basis,
      range: [r.start, r.end],
      ...(plan.retakes.length ? { retakes: plan.retakes } : {}),
    },
    report: plan.report,
    seconds: (performance.now() - startedAt) / 1000,
    level,
  };
}

/** Coupes du clip [start, end] (calcul partagé, un à la fois). */
export function autoTighten(r: TightenRequest): Promise<TightenResult> {
  const settings = normalizeSettings(r.settings);
  const key = keyOf(r, settings);
  let job = jobs.get(key);
  if (!job) {
    const run = queue.then(() => compute({ ...r, signal: undefined }, settings));
    queue = run.catch(() => undefined);
    job = run;
    jobs.set(key, job);
    job.catch(() => jobs.delete(key));
  }
  const shared = job;
  // Chaque demandeur garde « enabled » à sa façon ; l'annulation n'arrête que son attente.
  return new Promise<TightenResult>((resolve, reject) => {
    const onAbort = () => reject(aborted());
    if (r.signal?.aborted) return onAbort();
    r.signal?.addEventListener("abort", onAbort, { once: true });
    shared.then(
      (res) => {
        r.signal?.removeEventListener("abort", onAbort);
        resolve({ ...res, tighten: { ...res.tighten, enabled: r.enabled ?? res.tighten.enabled } });
      },
      (e) => {
        r.signal?.removeEventListener("abort", onAbort);
        reject(e);
      },
    );
  });
}

/**
 * Volume du clip [start, end] : mesure déjà faite pendant le calcul des silences (aucune nouvelle
 * lecture), sinon lecture et analyse du son (clip sans transcription), dans la même file d'attente.
 * null : le son n'a pas pu être lu (le clip est exporté sans normalisation).
 */
export function clipLevel(file: Blob, start: number, end: number, signal?: AbortSignal): Promise<LevelMeasure | null> {
  const key = levelKey(file, start, end);
  if (measured.has(key)) return Promise.resolve(measured.get(key) ?? null);
  let job = levels.get(key);
  if (!job) {
    // Le calcul des silences du même passage, s'il passe avant, fournit la mesure : pas de relecture.
    const run = queue.then(() => (measured.has(key) ? (measured.get(key) ?? null) : listen(file, start, end).then((r) => r.level)));
    queue = run.catch(() => undefined);
    job = run;
    levels.set(key, job);
    job.catch(() => levels.delete(key));
  }
  const shared = job;
  return new Promise<LevelMeasure | null>((resolve, reject) => {
    const onAbort = () => reject(aborted());
    if (signal?.aborted) return onAbort();
    signal?.addEventListener("abort", onAbort, { once: true });
    shared.then(
      (res) => {
        signal?.removeEventListener("abort", onAbort);
        resolve(res);
      },
      (e) => {
        signal?.removeEventListener("abort", onAbort);
        reject(e);
      },
    );
  });
}

