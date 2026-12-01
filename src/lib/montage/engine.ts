/**
 * Moteur de montage automatique : lecture de l'extrait (observe.ts) → diviseur de scènes
 * (moteur 1 : plans, shots.ts ; moteur 2 : scènes narratives, narrative.ts ; découpage
 * hiérarchique et contrôle qualité, structure.ts) → cadrage de chaque PLAN, calculé pour lui seul
 * (analyze.ts, decide.ts).
 *
 * - Un extrait n'est analysé qu'une fois : résultat gardé dans ce navigateur (IndexedDB) et
 *   en mémoire pendant la visite ; jamais d'analyse en double.
 * - Un seul montage calculé à la fois (le processeur reste disponible pour le reste).
 * - Gratuit : tout est calculé sur l'appareil de l'utilisateur. Seule exception, avec l'analyse
 *   approfondie : une image par vidéo pour vérifier les bords de la webcam (webcam-ai.ts).
 */
import { MONTAGE_ENGINE, type Composition, type ContentKind, type SceneSensitivity, type SceneStructure } from "../edit-plan";
import { cleanFraming, framingKey, type FramingPrefs } from "./framing";
import { loadValue, saveValue } from "../storage/transcripts";
import type { Loudness } from "../video/loudness";
import { analyze, ANALYSIS, type FoundCut, type Observation, type Traits } from "./analyze";
import { decide, type Decision } from "./decide";
import { observeClip } from "./observe";
import { compositionInPicture, pictureArea } from "./letterbox";
import { detectShots, LUMA_H, LUMA_W, type ShotDetection } from "./shots";
import { buildStructure, checkStructure, normalize } from "./structure";
import { verifyWebcam } from "./webcam-ai";

/** Montages gardés : la clé change avec la version du moteur (voir MONTAGE_ENGINE). */
const ENGINE_VERSION = MONTAGE_ENGINE;

export interface MontageResult {
  composition: Composition;
  kind: ContentKind;
  summary: Decision["summary"];
  /** Détail des notes et analyse, seulement pour un calcul fait à l'instant (diagnostic). */
  steps?: Decision["steps"];
  traits?: Traits;
  /** Détail de la détection des plans (diagnostic : coupures écartées et pourquoi, incrustations). */
  detection?: Pick<ShotDetection, "rejected" | "insets" | "fps">;
  seconds: number;
}

const keyOf = (file: File, start: number, end: number, sensitivity: SceneSensitivity = "balanced") =>
  `montage|v${ENGINE_VERSION}|${file.name}|${file.size}|${start.toFixed(2)}|${end.toFixed(2)}${sensitivity === "balanced" ? "" : `|${sensitivity}`}`;

/** Visages repérés sur un plan (moyennes), pour le regroupement en scènes. */
function facesOver(observations: readonly Observation[], start: number, end: number) {
  const inside = observations.filter((o) => o.t >= start - 1e-6 && o.t < end - 1e-6);
  if (!inside.length) return undefined;
  const valid = inside.map((o) => o.faces.filter((f) => f.score >= ANALYSIS.minFaceScore && f.h >= ANALYSIS.minFaceHeight));
  const sizes = valid.flat().map((f) => f.h).sort((a, b) => a - b);
  return { count: valid.reduce((s, f) => s + f.length, 0) / inside.length, size: sizes.length ? sizes[Math.floor(sizes.length / 2)] : 0 };
}

/**
 * Coupures données au cadrage : le début de chaque plan, et chaque changement d'une zone de
 * l'image (webcam retirée ou remise) qui peut demander un autre cadrage.
 */
function framingCuts(observations: readonly Observation[], times: { t: number; change: number }[]): FoundCut[] {
  const out = new Map<number, FoundCut>();
  for (const c of times) {
    const index = observations.findIndex((o) => o.t >= c.t - 1e-6);
    if (index <= 0) continue;
    const prev = out.get(index);
    if (!prev || c.change > (prev.change ?? 0)) out.set(index, { index, t: c.t, change: c.change });
  }
  return [...out.values()].sort((a, b) => a.index - b.index);
}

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
let manualRuns = 0;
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
      const { observations, edges, edgeFrames, frames, width, height } = await observeClip(file, start, end, {
        signal: controller.signal,
        onProgress: (p) => listeners.forEach((l) => l(p * 0.9)),
      });
      // Diviseur de scènes : moteur 1 (plans), moteur 2 (scènes narratives). Un découpage
      // corrigé à la main est gardé tel quel (seul le cadrage est recalculé).
      const sensitivity = options.sensitivity ?? options.structure?.sensitivity ?? "balanced";
      const detection = detectShots(frames, sensitivity);
      const structure = options.structure
        ? normalize(options.structure, start, end)
        : buildStructure(frames, detection, start, end, sensitivity, (a, b) => facesOver(observations, a, b));
      const issues = checkStructure(structure, start, end);
      if (issues.length) console.warn("Découpage : contrôle qualité", issues);
      // Cadrage : une coupure au début de chaque plan, et aux changements d'incrustation.
      const cuts = framingCuts(observations, [
        ...structure.shots.slice(1).map((s) => ({ t: s.start, change: Math.max(0.3, s.confidence) })),
        ...detection.insets.map((x) => ({ t: x.t, change: x.change })),
      ]);
      // Plans exacts : chaque plan reçoit son propre cadrage, calculé pour lui seul.
      const extras = { cuts, edgeFrames, exactShots: true };
      let traits = analyze(observations, width, height, options.loudness, edges ?? undefined, extras);
      // Analyse approfondie : bords de la webcam vérifiés par l'IA (une image par vidéo), puis cadrage refait avec eux.
      const webcam = traits.cam ? await verifyWebcam(file, traits, edges ?? undefined, { signal: controller.signal }) : null;
      if (webcam) traits = analyze(observations, width, height, options.loudness, edges ?? undefined, { ...extras, webcam });
      const decision = decide(traits, start, end, options.framing);
      // Bandes noires incrustées dans la source : aucun cadre ne les montre.
      const composition = compositionInPicture(decision.composition, pictureArea(frames, LUMA_W, LUMA_H));
      listeners.forEach((l) => l(1));
      return {
        composition: { ...composition, structure },
        kind: traits.kind,
        summary: decision.summary,
        steps: decision.steps,
        traits,
        detection: { rejected: detection.rejected, insets: detection.insets, fps: detection.fps },
        seconds: (performance.now() - startedAt) / 1000,
      } satisfies MontageResult;
    });
    queue = run.catch(() => undefined);
    const result = await run;
    const { steps: _steps, traits: _traits, detection: _detection, ...stored } = result;
    // Un découpage corrigé à la main n'est pas gardé comme résultat automatique.
    if (options.structure) return result;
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
  /** Sensibilité du diviseur de scènes (équilibrée par défaut). */
  sensitivity?: SceneSensitivity;
  /** Découpage à garder (corrigé à la main) : seul le cadrage est recalculé. */
  structure?: SceneStructure;
  /** Préférences de cadrage de l'utilisateur (styles exclus, style préféré) ; absentes : aucune. */
  framing?: FramingPrefs;
  /** Recalcule (ignore le résultat gardé) et renvoie aussi le détail des notes. */
  fresh?: boolean;
  signal?: AbortSignal;
  onProgress?: (p: number) => void;
}

/** Montage automatique de l'extrait [start, end] de `file`. */
export function autoMontage(file: File, start: number, end: number, options: MontageOptions = {}): Promise<MontageResult> {
  // Découpage corrigé à la main : toujours un calcul neuf, jamais partagé.
  if (options.structure) options = { ...options, fresh: true };
  // Préférences de cadrage dans la clé : un autre réglage donne un autre montage (jamais celui gardé).
  const framing = cleanFraming(options.framing);
  options = { ...options, framing };
  const key = `${keyOf(file, start, end, options.sensitivity)}${framingKey(framing)}${options.structure ? `|corrigé|${++manualRuns}` : ""}`;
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
