/**
 * Amélioration de la qualité dans le navigateur : carte graphique (une seule par page), mesure de la
 * source (quelques images du clip, à la taille réelle), vitesse mesurée de l'IA, moteurs prêts.
 * Rien n'est calculé tant que l'utilisateur n'a pas activé l'amélioration.
 */
import type { Clip } from "../edit-plan";
import { blockiness, blurMetric, bitsPerPixel, combineFrames, decide, estimateSeconds, lumaOf, noiseSigma, type DecideOptions, type EnhancePlan, type SourceMetrics } from "./analyze";
import { clipScale } from "./frame";
import { Enhancer, requestEnhanceDevice } from "./gpu";
import { loadWeights } from "./weights";

type Device = NonNullable<Awaited<ReturnType<typeof requestEnhanceDevice>>>;

let device: Promise<Device | null> | null = null;

/** Carte graphique (WebGPU), demandée une fois ; null si le navigateur n'en donne pas. */
export function gpuDevice(): Promise<Device | null> {
  device ??= requestEnhanceDevice().then((d) => {
    // Carte perdue (pilote réinitialisé, mise en veille…) : une nouvelle sera demandée la prochaine fois.
    d?.device.lost.then(() => (device = null));
    return d;
  });
  return device;
}

export async function hasGpu(): Promise<boolean> {
  return Boolean(await gpuDevice());
}

/**
 * Moteur pour un plan ; l'IA charge ses poids (4,9 Mo, une fois, servis seulement aux offres Pro
 * et Ultra). Modèle indisponible : netteté HD à la place (le moteur renvoyé dit ce qu'il fait).
 * null : pas de carte graphique.
 */
export async function createEnhancer(plan: EnhancePlan): Promise<Enhancer | null> {
  const d = await gpuDevice();
  if (!d || plan.method === "none") return null;
  let weights = null;
  if (plan.method === "ai") {
    try {
      weights = await loadWeights(plan.denoise);
    } catch (e) {
      console.warn("Amélioration IA indisponible : netteté HD.", e);
      plan = { ...plan, method: "classic" };
    }
  }
  const e = new Enhancer(d.device, plan, weights, { half: d.half });
  await e.checkOutput();
  return e;
}

let speed: Promise<number> | null = null;

/** Débit de l'IA sur cette carte (pixels source par seconde), mesuré une fois par visite. */
export function aiSpeed(): Promise<number> {
  speed ??= (async () => {
    const e = await createEnhancer({ method: "ai", scale: 2, sigma: 2, temporal: false, sharpen: 0, beta: 1, backproject: false, denoise: 1, reasons: [], degraded: false });
    if (!e) return 0;
    try {
      return await e.benchmark(128, 2);
    } finally {
      e.dispose();
    }
  })().catch(() => {
    speed = null;
    return 0;
  });
  return speed;
}

export interface SourceAnalysis {
  metrics: Omit<SourceMetrics, "scale">;
  fps: number;
}

const analyses = new Map<string, Promise<SourceAnalysis>>();

/** Mesures de la source sur le passage du clip (gardées pour la visite). */
export function analyzeSource(file: File, clip: Pick<Clip, "start" | "end">): Promise<SourceAnalysis> {
  const key = `${file.name}|${file.size}|${file.lastModified}|${clip.start.toFixed(2)}|${clip.end.toFixed(2)}`;
  let p = analyses.get(key);
  if (!p) {
    p = measure(file, clip.start, clip.end).catch((e) => {
      analyses.delete(key);
      throw e;
    });
    analyses.set(key, p);
  }
  return p;
}

async function measure(file: File, start: number, end: number): Promise<SourceAnalysis> {
  const m = await import("mediabunny");
  const input = new m.Input({ formats: m.ALL_FORMATS, source: new m.BlobSource(file) });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error("no video track");
    const [width, height, stats] = await Promise.all([track.getDisplayWidth(), track.getDisplayHeight(), track.computePacketStats(240)]);
    const fps = stats.averagePacketRate > 1 ? stats.averagePacketRate : 30;
    const bpp = bitsPerPixel(stats.averageBitrate / 8, 1, width, height, fps);
    // Quelques images du passage, à la taille réelle (un rééchantillonnage fausserait bruit et blocs).
    const sink = new m.CanvasSink(track, { poolSize: 1 });
    const frames: { noise: number; blockiness: number; blur: number }[] = [];
    const cw = Math.min(width, 640) & ~7;
    const ch = Math.min(height, 360) & ~7;
    const x0 = Math.floor((width - cw) / 16) * 8;
    const y0 = Math.floor((height - ch) / 16) * 8;
    const probe = new OffscreenCanvas(cw, ch);
    const pctx = probe.getContext("2d", { willReadFrequently: true })!;
    const times = [0.15, 0.35, 0.5, 0.65, 0.85].map((f) => start + f * (end - start));
    for await (const wrapped of sink.canvasesAtTimestamps(times)) {
      if (!wrapped) continue;
      pctx.drawImage(wrapped.canvas as CanvasImageSource, x0, y0, cw, ch, 0, 0, cw, ch);
      const Y = lumaOf(pctx.getImageData(0, 0, cw, ch).data, cw, ch);
      frames.push({ noise: noiseSigma(Y, cw, ch), blockiness: blockiness(Y, cw, ch), blur: blurMetric(Y, cw, ch) });
    }
    return { metrics: { width, height, bpp, ...combineFrames(frames) }, fps };
  } finally {
    input.dispose();
  }
}

export interface EnhanceDiagnosis {
  plan: EnhancePlan;
  metrics: SourceMetrics;
  /** Temps estimé du traitement (secondes), d'après la vitesse mesurée de cette carte. */
  seconds: number | null;
  /** Temps qu'aurait pris l'IA (secondes), quand elle a été envisagée. */
  aiSeconds?: number | null;
}

/** Analyse + décision pour un clip (sans rien traiter). */
export async function diagnose(file: File, clip: Clip, options: Omit<DecideOptions, "gpu">, withEstimate = true): Promise<EnhanceDiagnosis> {
  const [{ metrics, fps }, gpu] = await Promise.all([analyzeSource(file, clip), hasGpu()]);
  const { scale, pixels } = clipScale(clip, metrics.width, metrics.height);
  const full: SourceMetrics = { ...metrics, scale };
  const frames = Math.round((clip.end - clip.start) * fps);
  let plan = decide(full, { ...options, gpu });
  let seconds: number | null = null;
  let aiSeconds: number | null = null;
  if (plan.method === "ai" && (withEstimate || options.choice === "auto")) {
    const pps = await aiSpeed();
    aiSeconds = pps > 0 ? estimateSeconds(plan, frames, pixels, pps) : null;
    // Automatique : l'IA seulement si elle reste raisonnable sur cet appareil.
    if (options.choice === "auto" && aiSeconds !== null) plan = decide(full, { ...options, gpu, aiSeconds });
  }
  if (withEstimate && plan.method !== "none") seconds = plan.method === "ai" ? aiSeconds : estimateSeconds(plan, frames, pixels, 1);
  return { plan, metrics: full, seconds, aiSeconds };
}
