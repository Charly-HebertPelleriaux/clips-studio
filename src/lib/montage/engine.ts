/**
 * Moteur de montage automatique : observation de l'extrait → analyse → décision.
 *
 * - Un extrait n'est analysé qu'une fois : résultat gardé dans ce navigateur (IndexedDB) et
 *   en mémoire pendant la visite ; jamais d'analyse en double.
 * - Un seul montage calculé à la fois (le processeur reste disponible pour le reste).
 * - Gratuit : tout est calculé sur l'ordinateur de l'utilisateur.
 */
import type { TranscriptWord } from "../ai/transcript";
import { MONTAGE_ENGINE, type Composition, type ContentKind } from "../edit-plan";
import { loadValue, saveValue } from "../storage/transcripts";
import type { Loudness } from "../video/loudness";
import { analyze, type Traits } from "./analyze";
import { decide, type Decision } from "./decide";
import { observeClip } from "./observe";

/** Montages gardés : la clé change avec la version du moteur (voir MONTAGE_ENGINE). */
const ENGINE_VERSION = MONTAGE_ENGINE;

export interface MontageResult {
  composition: Composition;
  kind: ContentKind;
  summary: Decision["summary"];
  /** Détail des notes et analyse, seulement pour un calcul fait à l'instant (diagnostic). */
  steps?: Decision["steps"];
  traits?: Traits;
  seconds: number;
}

/** Pauses de la voix (milieu des silences de plus d'une demi-seconde) : bons moments pour changer. */
export function speechPauses(words: TranscriptWord[] | undefined, start: number, end: number): number[] {
  if (!words?.length) return [];
  const out: number[] = [];
  for (let i = 1; i < words.length; i++) {
    const gap = words[i].start - words[i - 1].end;
    const mid = words[i - 1].end + gap / 2;
    if (gap >= 0.5 && mid > start && mid < end) out.push(mid);
  }
  return out;
}

const keyOf = (file: File, start: number, end: number) =>
  `montage|v${ENGINE_VERSION}|${file.name}|${file.size}|${start.toFixed(2)}|${end.toFixed(2)}`;

/**
 * Calcul en cours ou terminé, partagé par tous ceux qui demandent le même extrait (page Résultats,
 * éditeur, export) : un seul calcul, et l'annulation par l'un ne fait pas échouer les autres.
 * Le calcul n'est arrêté que si TOUS ceux qui l'attendent ont annulé.
 */
interface Job {
  promise: Promise<MontageResult>;
  controller: AbortController;
  waiting: number;
  listeners: Set<(p: number) => void>;
}
const jobs = new Map<string, Job>();
let queue: Promise<unknown> = Promise.resolve();

const aborted = () => new DOMException("Analyse annulée", "AbortError");

function startJob(key: string, file: File, start: number, end: number, options: MontageOptions): Job {
  const controller = new AbortController();
  const listeners = new Set<(p: number) => void>();
  const promise = (async () => {
    if (!options.fresh) {
      const saved = await loadValue<MontageResult>(key);
      if (saved?.composition) return saved;
    }
    // Un montage à la fois.
    const run = queue.then(async () => {
      if (controller.signal.aborted) throw aborted();
      const startedAt = performance.now();
      const { observations, edges, width, height } = await observeClip(file, start, end, {
        signal: controller.signal,
        onProgress: (p) => listeners.forEach((l) => l(p)),
      });
      const traits = analyze(observations, width, height, options.loudness, edges ?? undefined);
      const decision = decide(traits, start, end, { pauses: speechPauses(options.words, start, end) });
      return {
        composition: decision.composition,
        kind: traits.kind,
        summary: decision.summary,
        steps: decision.steps,
        traits,
        seconds: (performance.now() - startedAt) / 1000,
      } satisfies MontageResult;
    });
    queue = run.catch(() => undefined);
    const result = await run;
    const { steps: _steps, traits: _traits, ...stored } = result;
    void saveValue(key, stored);
    return result;
  })();
  const job: Job = { promise, controller, waiting: 0, listeners };
  // Échec ou annulation : on oublie le calcul, la prochaine demande recommence.
  promise.catch(() => {
    if (jobs.get(key) === job) jobs.delete(key);
  });
  return job;
}

export interface MontageOptions {
  loudness?: Loudness;
  words?: TranscriptWord[];
  /** Recalcule (ignore le résultat gardé) et renvoie aussi le détail des notes. */
  fresh?: boolean;
  signal?: AbortSignal;
  onProgress?: (p: number) => void;
}

/** Montage automatique de l'extrait [start, end] de `file`. */
export function autoMontage(file: File, start: number, end: number, options: MontageOptions = {}): Promise<MontageResult> {
  const key = keyOf(file, start, end);
  let job = options.fresh ? undefined : jobs.get(key);
  if (!job) {
    // « fresh » : nouveau calcul ; un calcul déjà lancé continue pour ceux qui l'attendent.
    job = startJob(key, file, start, end, options);
    jobs.set(key, job);
  }
  const current = job;
  const { signal, onProgress } = options;
  if (signal?.aborted) return Promise.reject(aborted());
  current.waiting++;
  if (onProgress) current.listeners.add(onProgress);
  return new Promise<MontageResult>((resolve, reject) => {
    let settled = false;
    const leave = () => {
      if (settled) return;
      settled = true;
      if (onProgress) current.listeners.delete(onProgress);
      signal?.removeEventListener("abort", onAbort);
      current.waiting--;
    };
    const onAbort = () => {
      leave();
      reject(aborted());
      if (current.waiting <= 0) {
        // Plus personne n'attend : on arrête le calcul et on l'oublie tout de suite, pour qu'une
        // nouvelle demande immédiate reparte d'un calcul neuf (et pas de celui qui s'arrête).
        if (jobs.get(key) === current) jobs.delete(key);
        current.controller.abort();
      }
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    current.promise.then(
      (r) => {
        if (settled) return;
        leave();
        resolve(r);
      },
      (e) => {
        if (settled) return;
        leave();
        reject(e);
      },
    );
  });
}
