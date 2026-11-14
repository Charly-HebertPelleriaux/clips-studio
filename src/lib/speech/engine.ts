/**
 * Calcul des coupes d'un clip dans le navigateur : lecture du son du clip (à sa qualité d'origine),
 * analyse (lib/speech/acoustics.ts), choix des coupes avec la transcription (lib/speech/plan.ts),
 * contrôle de chaque raccord (lib/speech/quality.ts).
 *
 * - Gratuit et local : rien n'est envoyé ; environ une demi-seconde par clip.
 * - Un calcul à la fois ; un même clip (mêmes bornes, mêmes réglages) n'est calculé qu'une fois
 *   pendant la visite, même s'il est demandé par plusieurs écrans (Résultats, studio, export).
 * - Son illisible (vidéo sans son, format inconnu) : repli prudent d'après la transcription.
 */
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
}

const aborted = () => new DOMException("Analyse annulée", "AbortError");
const jobs = new Map<string, Promise<TightenResult>>();
let queue: Promise<unknown> = Promise.resolve();
const fileIds = new WeakMap<object, number>();
let nextFileId = 1;

function keyOf(r: TightenRequest, settings: TightenSettings): string {
  let id = fileIds.get(r.file);
  if (!id) fileIds.set(r.file, (id = nextFileId++));
  const inside = r.words.filter((w) => w.end > r.start - 3 && w.start < r.end + 3);
  const sig = `${inside.length}|${inside[0]?.start ?? 0}|${inside[inside.length - 1]?.end ?? 0}`;
  return `v${TIGHTEN_ENGINE}|${id}|${r.start.toFixed(3)}|${r.end.toFixed(3)}|${JSON.stringify(settings)}|${sig}`;
}

/** Laisse respirer l'interface entre deux étapes du calcul (sans minuteur : pas bridé en arrière-plan). */
const breathe = yieldToMain;

async function compute(r: TightenRequest, settings: TightenSettings): Promise<TightenResult> {
  const startedAt = performance.now();
  let pcm = null;
  try {
    pcm = await readClipAudio(r.file, r.start - MARGIN, r.end + MARGIN, r.signal);
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    console.warn("Son du clip illisible : coupes d'après la transcription seule.", e);
  }
  if (r.signal?.aborted) throw aborted();
  await breathe();
  const audio = pcm ? analyzeFrames(measureFrames(pcm.data, pcm.sampleRate, pcm.start)) : null;
  await breathe();
  if (r.signal?.aborted) throw aborted();
  const plan = planCuts({ words: r.words, start: r.start, end: r.end, settings, audio, pcm, loudness: r.loudness });
  return {
    tighten: {
      enabled: r.enabled ?? true,
      cuts: plan.cuts,
      settings,
      engine: TIGHTEN_ENGINE,
      basis: plan.report.basis,
      range: [r.start, r.end],
    },
    report: plan.report,
    seconds: (performance.now() - startedAt) / 1000,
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
