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
 * - « Améliorer la voix » : le son traité du clip (lib/audio/voice-audio.ts, déjà calculé) est joué
 *   à la place de celui du lecteur, recalé sur sa position ; hors du son traité, son du lecteur.
 */
import { LIMIT_DB } from "./level";
import type { VoiceAudio } from "./voice-audio";

type Mode = "bypass" | "level" | "voice";

interface Graph {
  ctx: AudioContext;
  source: MediaElementAudioSourceNode;
  gain: GainNode;
  limiter: DynamicsCompressorNode;
  makeup: GainNode;
  mode: Mode;
  voice: { src: VoiceAudio; buffer: AudioBuffer; node: AudioBufferSourceNode | null; t0: number; o0: number; rate: number } | null;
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
    const graph: Graph = { ctx, source, gain, limiter, makeup, mode: "level", voice: null };
    graphs.set(media, graph);
    return graph;
  } catch (e) {
    console.warn("Aperçu du volume harmonisé indisponible : son d'origine.", e);
    return null;
  }
}

function route(g: Graph, mode: Mode) {
  if (g.mode === mode) return;
  g.source.disconnect();
  // "voice" : le lecteur reste débranché (muet), le son traité le remplace.
  if (mode !== "voice") {
    stopVoice(g);
    g.source.connect(mode === "bypass" ? g.ctx.destination : g.gain);
  }
  g.mode = mode;
}

function stopVoice(g: Graph) {
  const node = g.voice?.node;
  if (!node) return;
  g.voice!.node = null;
  try {
    node.stop();
  } catch {
    // déjà arrêté
  }
  node.disconnect();
}

/** Son traité joué au même instant que le lecteur (relancé s'il s'en écarte) ; false hors du son traité. */
function playVoice(g: Graph, media: HTMLMediaElement, voice: VoiceAudio): boolean {
  if (g.voice?.src !== voice) {
    stopVoice(g);
    const buffer = g.ctx.createBuffer(voice.processed.length, voice.processed[0].length, voice.rate);
    voice.processed.forEach((p, c) => buffer.copyToChannel(p as Float32Array<ArrayBuffer>, c));
    g.voice = { src: voice, buffer, node: null, t0: 0, o0: 0, rate: 1 };
  }
  const v = g.voice!;
  const at = media.currentTime - voice.start;
  if (at < 0 || at > v.buffer.duration - 0.05) return false;
  if (media.paused) {
    stopVoice(g);
    return true;
  }
  const rate = media.playbackRate;
  const pos = v.o0 + (g.ctx.currentTime - v.t0) * v.rate;
  // 0,1 s : une coupure ou un déplacement dans le clip relance le son, pas les petits écarts d'horloge.
  if (v.node && v.rate === rate && Math.abs(pos - at) < 0.1) return true;
  stopVoice(g);
  const node = g.ctx.createBufferSource();
  node.buffer = v.buffer;
  node.playbackRate.value = rate;
  node.connect(g.gain);
  node.start(0, at);
  Object.assign(v, { node, t0: g.ctx.currentTime, o0: at, rate });
  return true;
}

/**
 * Règle l'aperçu du lecteur : `gainDb` (gain à cet instant) ou null pour le son d'origine, et
 * `voice` (son traité du clip) ou null. À appeler au lancement de la lecture puis régulièrement
 * pendant la lecture (la correction lente varie avec le temps, le son traité est recalé). Ne
 * branche le lecteur que si un gain ou un son traité est demandé.
 */
export async function setPreviewLevel(media: HTMLMediaElement, gainDb: number | null, voice: VoiceAudio | null = null): Promise<void> {
  const known = graphs.get(media);
  if (!voice && known?.voice) {
    stopVoice(known);
    known.voice = null;
  }
  if (gainDb === null && !voice) {
    if (known) route(known, "bypass");
    return;
  }
  const g = await graphFor(media);
  if (!g) return;
  route(g, voice && playVoice(g, media, voice) ? "voice" : "level");
  const value = 10 ** ((gainDb ?? 0) / 20);
  // Glissement de 30 ms : pas de clic quand le gain change (interrupteur, correction lente).
  if (Math.abs(g.gain.gain.value - value) > 1e-4) g.gain.gain.setTargetAtTime(value, g.ctx.currentTime, 0.03);
}

/** Arrête le son traité (lecture arrêtée, autre lecteur). */
export function stopPreviewVoice(media: HTMLMediaElement): void {
  const g = graphs.get(media);
  if (g) stopVoice(g);
}

/** Le lecteur est-il déjà branché ? (sinon, rien à régler tant que la normalisation est coupée) */
export const previewAttached = (media: HTMLMediaElement) => graphs.has(media);
