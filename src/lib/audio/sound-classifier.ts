/**
 * Reconnaissance des sons pendant l'extraction du son, dans le navigateur.
 *
 * Les échantillons qui passent déjà par la mesure du volume (lib/video/extract-audio.ts) sont
 * ramenés à 16 kHz, regroupés par blocs de 7,8 s et confiés au classeur (public/mediapipe/sound-worker.js,
 * modèle YAMNet), qui travaille à côté de la page : l'interface ne se fige pas, l'extraction
 * continue pendant le calcul. Rien n'est envoyé à un service extérieur.
 *
 * Solution de secours : si le classeur ne peut pas se charger (fichiers absents, navigateur
 * sans « worker » ni WebAssembly, erreur), la reconnaissance est simplement abandonnée pour la
 * visite et l'analyse continue comme avant (parole et volume). Elle n'est jamais bloquante :
 * le son en attente est gardé en entiers 16 bits (2 octets par échantillon) ; au-delà de 20 min
 * en attente (≈ 38 Mo), le surplus est laissé de côté ; à la fin, on attend le classement au plus 20 s.
 *
 * Mesures (temps de chargement, de calcul, attente, son laissé de côté) gardées avec la piste.
 */
import type { SampleSink } from "../video/loudness";
import { SoundTrackBuilder, YAMNET_STEP, type RawFrame, type SoundStats, type SoundTrack } from "./sound-events";

export const SOUND_FILES = {
  worker: "/mediapipe/sound-worker.js",
  bundle: "/mediapipe/audio/tasks-audio.js",
  wasm: "/mediapipe/wasm-audio",
  model: "/mediapipe/models/yamnet.tflite",
};

const RATE = 16000;
/** Une trame YAMNet : 15 600 échantillons à 16 kHz (0,975 s). */
const FRAME = 15600;
const BLOCK = FRAME * 8;
const MAX_BACKLOG_SECONDS = 1200;
const FINISH_TIMEOUT_MS = 20_000;
const INIT_TIMEOUT_MS = 30_000;

/** Raison de l'indisponibilité, pour toute la visite (évite de réessayer à chaque vidéo). */
let unavailable: string | null = null;

export function soundClassifierUnavailable(): string | null {
  return unavailable;
}

type Reply =
  | { type: "ready"; ms: number }
  | { type: "error"; message: string }
  | { type: "failed"; id: number; message: string }
  | { type: "frames"; id: number; start: number; frames: RawFrame[]; names: Record<number, string>; ms: number };

/** Collecte le son et le fait classer ; `finish()` rend la piste sonore (ou null : indisponible). */
export class SoundCollector implements SampleSink {
  private worker: Worker;
  private builder = new SoundTrackBuilder(YAMNET_STEP);
  private names: Record<number, string> = {};
  private block = new Float32Array(BLOCK);
  private filled = 0;
  /** Indice (à 16 kHz) du premier échantillon du bloc en cours, et du prochain échantillon attendu. */
  private blockStart = 0;
  private cursor = 0;
  private nextId = 0;
  private pending = new Map<number, number>();
  private pendingSeconds = 0;
  private failed: string | null = null;
  private done = false;
  private idle: (() => void) | null = null;
  private readyAt: Promise<void>;
  private stats: SoundStats = { loadMs: 0, inferenceMs: 0, audioSeconds: 0, skippedSeconds: 0, waitMs: 0 };

  constructor() {
    this.worker = new Worker(SOUND_FILES.worker);
    let resolveReady!: () => void;
    this.readyAt = new Promise<void>((r) => (resolveReady = r));
    const timer = setTimeout(() => this.fail("délai de chargement dépassé"), INIT_TIMEOUT_MS);
    this.worker.onmessage = (e: MessageEvent<Reply>) => {
      const msg = e.data;
      if (msg.type === "ready") {
        clearTimeout(timer);
        this.stats.loadMs = Math.round(msg.ms);
        resolveReady();
      } else if (msg.type === "error") {
        clearTimeout(timer);
        this.fail(msg.message);
        resolveReady();
      } else if (msg.type === "failed") {
        this.fail(msg.message);
      } else if (msg.type === "frames") {
        Object.assign(this.names, msg.names);
        this.builder.add(msg.frames, this.names);
        this.stats.inferenceMs += msg.ms;
        this.settle(msg.id);
      }
    };
    this.worker.onerror = (e) => {
      clearTimeout(timer);
      e.preventDefault?.();
      this.fail(e.message || "le classeur n'a pas pu démarrer");
      resolveReady();
    };
    this.worker.postMessage({ type: "init", ...SOUND_FILES });
  }

  private fail(reason: string) {
    if (this.failed) return;
    this.failed = reason;
    unavailable = reason;
    console.warn(`Reconnaissance des sons indisponible (${reason}) : analyse au volume et à la parole seulement.`);
    this.worker.terminate();
    this.pending.clear();
    this.pendingSeconds = 0;
    this.idle?.();
  }

  private settle(id: number) {
    const seconds = this.pending.get(id);
    if (seconds === undefined) return;
    this.pending.delete(id);
    this.pendingSeconds -= seconds;
    this.stats.audioSeconds += seconds;
    if (this.pending.size === 0) this.idle?.();
  }

  /** Échantillons mono (-1 à 1) ; `time` : instant du premier dans la vidéo. */
  add(time: number, samples: Float32Array, sampleRate: number): void {
    if (this.failed || this.done || !samples.length || !(sampleRate > 0)) return;
    const ratio = sampleRate / RATE;
    const first = Math.ceil(time * RATE - 1e-6);
    const last = Math.floor((time + samples.length / sampleRate) * RATE - 1e-6);
    // Trou (rare) : complété par du silence pour garder les instants justes.
    while (this.cursor < first) this.push(0);
    // Chevauchement entre tranches d'extraction (2 s) : déjà classé, ignoré (jamais compté deux fois).
    for (let j = Math.max(this.cursor, first); j <= last; j++) {
      const pos = (j / RATE - time) * sampleRate;
      let value: number;
      if (ratio <= 1) {
        value = samples[Math.min(samples.length - 1, Math.max(0, Math.round(pos)))];
      } else {
        // Moyenne des échantillons couverts : évite le repliement en ramenant à 16 kHz.
        const from = Math.max(0, Math.floor(pos - ratio / 2));
        const to = Math.min(samples.length, Math.ceil(pos + ratio / 2));
        let sum = 0;
        for (let k = from; k < to; k++) sum += samples[k];
        value = to > from ? sum / (to - from) : 0;
      }
      this.push(value);
    }
  }

  private push(value: number) {
    this.block[this.filled++] = value;
    this.cursor++;
    if (this.filled === BLOCK) this.flush(BLOCK);
  }

  private flush(length: number) {
    const start = this.blockStart / RATE;
    // Entiers 16 bits : deux fois moins de mémoire en attente, sans perte utile pour le modèle.
    const samples = new Int16Array(length);
    for (let k = 0; k < length; k++) samples[k] = Math.max(-32768, Math.min(32767, Math.round(this.block[k] * 32767)));
    const seconds = length / RATE;
    this.blockStart += this.filled;
    this.filled = 0;
    if (this.failed) return;
    if (this.pendingSeconds + seconds > MAX_BACKLOG_SECONDS) {
      // Classeur trop lent pour ce navigateur : ce morceau est laissé de côté (pas de mémoire qui gonfle).
      this.stats.skippedSeconds += seconds;
      return;
    }
    const id = this.nextId++;
    this.pending.set(id, seconds);
    this.pendingSeconds += seconds;
    this.worker.postMessage({ type: "classify", id, start, samples }, [samples.buffer]);
  }

  /**
   * Fin de l'extraction : classe le dernier morceau, attend la fin du calcul (20 s au plus) et
   * rend la piste sonore ; null si la reconnaissance est indisponible.
   */
  async finish(): Promise<SoundTrack | null> {
    if (this.done) return null;
    this.done = true;
    const waitFrom = performance.now();
    if (!this.failed && this.filled > RATE * 0.3) {
      // Dernier morceau complété par du silence jusqu'à une trame entière.
      const length = Math.ceil(this.filled / FRAME) * FRAME;
      this.block.fill(0, this.filled, length);
      this.flush(length);
    }
    await this.readyAt;
    if (!this.failed && this.pending.size > 0) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, FINISH_TIMEOUT_MS);
        this.idle = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    }
    this.stats.skippedSeconds += this.pendingSeconds;
    this.stats.waitMs = Math.round(performance.now() - waitFrom);
    this.stats.inferenceMs = Math.round(this.stats.inferenceMs);
    this.stats.audioSeconds = Math.round(this.stats.audioSeconds * 10) / 10;
    this.stats.skippedSeconds = Math.round(this.stats.skippedSeconds * 10) / 10;
    this.worker.terminate();
    if (this.failed || this.builder.frames === 0) return null;
    return this.builder.build(this.stats);
  }

  /** Abandon (analyse annulée ou en échec) : libère le classeur. */
  cancel(): void {
    this.done = true;
    this.worker.terminate();
    this.idle?.();
  }
}

/**
 * Nouveau collecteur, ou null quand la reconnaissance est impossible ici (rendu côté serveur,
 * tests, navigateur sans « worker » ou sans WebAssembly, ou déjà indisponible pendant cette visite).
 */
export function createSoundCollector(): SoundCollector | null {
  if (unavailable) return null;
  if (typeof window === "undefined" || typeof Worker === "undefined" || typeof WebAssembly === "undefined") return null;
  try {
    return new SoundCollector();
  } catch (e) {
    unavailable = e instanceof Error ? e.message : "worker impossible";
    return null;
  }
}

/** Reconnaissance possible dans ce navigateur, pendant cette visite (sans rien charger). */
export function soundRecognitionPossible(): boolean {
  return !unavailable && typeof window !== "undefined" && typeof Worker !== "undefined" && typeof WebAssembly !== "undefined";
}

let filesCheck: Promise<boolean> | null = null;

/**
 * Les fichiers du classeur sont-ils servis par le site ? (vérification légère, une fois par visite)
 * Évite une extraction du son pour rien quand la reconnaissance des sons n'est pas installée.
 */
export function soundFilesPresent(): Promise<boolean> {
  if (!soundRecognitionPossible()) return Promise.resolve(false);
  filesCheck ??= Promise.all(
    [SOUND_FILES.worker, SOUND_FILES.bundle, SOUND_FILES.model].map((url) =>
      fetch(url, { method: "HEAD" }).then((r) => r.ok, () => false),
    ),
  ).then((all) => {
    const ok = all.every(Boolean);
    if (!ok) unavailable = "fichiers de la reconnaissance des sons absents";
    return ok;
  });
  return filesCheck;
}

/** Réessayer à la prochaine vidéo (banc de mesure, après une installation). */
export function resetSoundClassifier(): void {
  unavailable = null;
  filesCheck = null;
}
