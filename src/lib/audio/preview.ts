/**
 * Aperçu du volume harmonisé dans le studio, avec la Web Audio API : le son du lecteur passe par
 * un gain (le même que l'export : gain fixe + correction lente, lib/audio/level.ts) puis par un
 * limiteur du navigateur (DynamicsCompressorNode réglé en limiteur au même plafond).
 *
 * - Tout se passe dans la page : rien n'est décodé en plus, rien n'est envoyé.
 * - Le lecteur n'est branché sur la Web Audio API que si un clip normalisé est joué ; normalisation
 *   coupée ensuite : le son repasse tel quel (le branchement, lui, ne peut pas être défait).
 * - Prudence : si le navigateur refuse de démarrer le son de la page (règles de lecture
 *   automatique), le lecteur n'est pas branché et joue le son d'origine (jamais de silence).
 * - L'export reste la référence (limiteur exact de lib/audio/limiter.ts) ; l'écart d'aperçu est
 *   d'une fraction de dB sur les crêtes.
 */
import { LIMIT_DB } from "./level";

interface Graph {
  ctx: AudioContext;
  source: MediaElementAudioSourceNode;
  gain: GainNode;
  limiter: DynamicsCompressorNode;
  makeup: GainNode;
  bypassed: boolean;
}

const graphs = new WeakMap<HTMLMediaElement, Graph>();
let shared: AudioContext | null = null;

const RATIO = 20;
/**
 * Le compresseur du navigateur ajoute de lui-même un gain de compensation (spécification Web Audio :
 * (1 / gain à 0 dBFS)^0,6). Il est retiré ici pour que l'aperçu ait le même volume que l'export.
 */
const MAKEUP_DB = 0.6 * (LIMIT_DB - LIMIT_DB / RATIO);

/** Contexte audio démarré, ou null si le navigateur ne l'autorise pas (encore). */
async function runningContext(): Promise<AudioContext | null> {
  if (typeof window === "undefined" || !("AudioContext" in window)) return null;
  try {
    shared ??= new AudioContext({ latencyHint: "playback" });
    if (shared.state !== "running") {
      // resume() peut rester en attente sans geste de l'utilisateur : on n'attend pas plus de 0,3 s.
      await Promise.race([shared.resume(), new Promise((r) => setTimeout(r, 300))]);
    }
    return shared.state === "running" ? shared : null;
  } catch {
    return null;
  }
}

async function graphFor(media: HTMLMediaElement): Promise<Graph | null> {
  const known = graphs.get(media);
  if (known) {
    if (known.ctx.state !== "running") await runningContext();
    return known;
  }
  // Une vidéo d'une autre origine serait muette une fois branchée : jamais le cas ici (fichier local).
  if (media.currentSrc && !media.currentSrc.startsWith("blob:") && !media.currentSrc.startsWith(location.origin)) return null;
  const ctx = await runningContext();
  if (!ctx || graphs.get(media)) return graphs.get(media) ?? null;
  try {
    const source = ctx.createMediaElementSource(media);
    const gain = ctx.createGain();
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = LIMIT_DB;
    limiter.knee.value = 0;
    limiter.ratio.value = RATIO;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.06;
    const makeup = ctx.createGain();
    makeup.gain.value = 10 ** (MAKEUP_DB / 20);
    gain.connect(limiter).connect(makeup).connect(ctx.destination);
    source.connect(gain);
    const graph: Graph = { ctx, source, gain, limiter, makeup, bypassed: false };
    graphs.set(media, graph);
    return graph;
  } catch (e) {
    console.warn("Aperçu du volume harmonisé indisponible : son d'origine.", e);
    return null;
  }
}

function route(g: Graph, bypass: boolean) {
  if (g.bypassed === bypass) return;
  g.source.disconnect();
  g.source.connect(bypass ? g.ctx.destination : g.gain);
  g.bypassed = bypass;
}

/**
 * Règle l'aperçu du lecteur : `gainDb` (gain à cet instant) ou null pour le son d'origine.
 * À appeler au lancement de la lecture puis régulièrement pendant la lecture (la correction lente
 * varie avec le temps). Ne branche le lecteur que si un gain est demandé.
 */
export async function setPreviewLevel(media: HTMLMediaElement, gainDb: number | null): Promise<void> {
  if (gainDb === null) {
    const g = graphs.get(media);
    if (g) route(g, true);
    return;
  }
  const g = await graphFor(media);
  if (!g) return;
  route(g, false);
  const value = 10 ** (gainDb / 20);
  // Glissement de 30 ms : pas de clic quand le gain change (interrupteur, correction lente).
  if (Math.abs(g.gain.gain.value - value) > 1e-4) g.gain.gain.setTargetAtTime(value, g.ctx.currentTime, 0.03);
}

/** Le lecteur est-il déjà branché ? (sinon, rien à régler tant que la normalisation est coupée) */
export const previewAttached = (media: HTMLMediaElement) => graphs.has(media);
