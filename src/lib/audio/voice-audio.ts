/**
 * « Améliorer la voix » dans le navigateur : lecture du son du clip (tous les canaux, qualité
 * d'origine), débruitage (lib/audio/denoise.ts), mémoire du résultat, et écoute avant / après.
 *
 * - Rien n'est envoyé : le fichier est lu sur l'appareil (Mediabunny + WebCodecs), le son traité
 *   reste en mémoire. Aucun modèle téléchargé, aucun service extérieur.
 * - Même décodeur que l'export : les échantillons traités sont exactement ceux qui seront exportés
 *   (même nombre, mêmes instants), d'où un remplacement au sample près, sans décalage image / son.
 * - Mémoire : les 2 derniers sons traités sont gardés (≈ 20 Mo chacun pour 45 s en stéréo) ; le
 *   diagnostic du studio, la comparaison et l'export du même clip partagent donc un seul calcul.
 */
import { yieldToMain } from "../async";
import { denoise, VOICE_ENGINE, type DenoiseReport, type VoiceStrength } from "./denoise";
import { repairAacTrack } from "../video/aac-config";

/** Son du clip, d'origine et traité, à partir de `start` (secondes de la source). */
export interface VoiceAudio {
  rate: number;
  /** Instant du premier échantillon (secondes de la source). */
  start: number;
  original: Float32Array[];
  processed: Float32Array[];
  report: DenoiseReport;
  strength: VoiceStrength;
}

/** Son lu en plus avant et après le clip (s) : l'estimation du bruit voit un peu plus loin. */
const MARGIN = 1;
const CACHE_SIZE = 2;
const cache = new Map<string, Promise<VoiceAudio | null>>();

const aborted = () => new DOMException("Traitement annulé", "AbortError");

function fileKey(file: Blob): string {
  const f = file as Partial<File>;
  return `${f.name ?? "blob"}|${file.size}|${f.lastModified ?? 0}`;
}

/** Tous les canaux du son de [from, to] (secondes de la source) ; null si pas de son lisible. */
export async function readPlanes(file: Blob, from: number, to: number, signal?: AbortSignal): Promise<{ planes: Float32Array[]; rate: number; start: number } | null> {
  const m = await import("mediabunny");
  const input = new m.Input({ formats: m.ALL_FORMATS, source: new m.BlobSource(file) });
  try {
    const track = await input.getPrimaryAudioTrack();
    repairAacTrack(track);
    if (!track || !(await track.canDecode())) return null;
    const sink = new m.AudioSampleSink(track);
    let rate = 0;
    let start = 0;
    let channels = 0;
    let planes: Float32Array[] = [];
    let used = 0;
    for await (const sample of sink.samples(Math.max(0, from), to)) {
      try {
        if (signal?.aborted) throw aborted();
        if (!rate) {
          rate = sample.sampleRate;
          start = sample.timestamp;
          channels = sample.numberOfChannels;
          const size = Math.max(1, Math.ceil((to - start) * rate) + sample.numberOfFrames);
          planes = Array.from({ length: channels }, () => new Float32Array(size));
        }
        const n = sample.numberOfFrames;
        const offset = Math.round((sample.timestamp - start) * rate);
        if (offset < 0) continue;
        if (offset + n > planes[0].length) {
          planes = planes.map((p) => {
            const grown = new Float32Array(Math.max(offset + n, Math.ceil(p.length * 1.25)));
            grown.set(p);
            return grown;
          });
        }
        for (let c = 0; c < channels; c++) {
          sample.copyTo(planes[c].subarray(offset, offset + n), { planeIndex: Math.min(c, sample.numberOfChannels - 1), format: "f32-planar", frameCount: n });
        }
        used = Math.max(used, offset + n);
      } finally {
        sample.close();
      }
    }
    if (!rate || !used) return null;
    return { planes: planes.map((p) => p.slice(0, used)), rate, start };
  } finally {
    input.dispose();
  }
}

/**
 * Son traité du clip [start, end] (gardé en mémoire : un deuxième appel avec les mêmes réglages
 * rend le même résultat, sans recalcul). null : la vidéo n'a pas de son lisible.
 */
export function processedClipAudio(file: Blob, start: number, end: number, strength: VoiceStrength, signal?: AbortSignal): Promise<VoiceAudio | null> {
  const key = `${fileKey(file)}|${start.toFixed(3)}|${end.toFixed(3)}|${strength}|${VOICE_ENGINE}`;
  let job = cache.get(key);
  if (!job) {
    // Le calcul n'est pas lié à l'annulation d'un appelant (un autre peut l'attendre) ; il est
    // retiré de la mémoire s'il échoue.
    job = (async () => {
      const read = await readPlanes(file, Math.max(0, start - MARGIN), end + MARGIN);
      if (!read) return null;
      const r = await denoise(read.planes, read.rate, { strength, yieldToMain });
      return { rate: read.rate, start: read.start, original: read.planes, processed: r.planes, report: r.report, strength };
    })();
    cache.set(key, job);
    job.catch(() => cache.delete(key));
    while (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
  } else {
    // Le plus récent reste en mémoire.
    cache.delete(key);
    cache.set(key, job);
  }
  if (!signal) return job;
  return new Promise<VoiceAudio | null>((resolve, reject) => {
    if (signal.aborted) return reject(aborted());
    const abort = () => reject(aborted());
    signal.addEventListener("abort", abort, { once: true });
    job!.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

/**
 * Remplace EN PLACE les échantillons d'un morceau du son exporté (premier échantillon à l'instant
 * `at`, secondes de la source) par leur version traitée. Remplacer, et non traiter : appliquer deux
 * fois la même fonction au même morceau donne le même son (le débruitage n'est jamais cumulé).
 * Échantillons hors du son traité : laissés tels quels.
 */
export function fillProcessed(voice: VoiceAudio, planes: Float32Array[], at: number): void {
  const first = Math.round((at - voice.start) * voice.rate);
  const n = planes[0]?.length ?? 0;
  const total = voice.processed[0].length;
  const from = Math.max(0, -first);
  const to = Math.min(n, total - first);
  if (to <= from) return;
  for (let c = 0; c < planes.length; c++) {
    const src = voice.processed[Math.min(c, voice.processed.length - 1)];
    planes[c].set(src.subarray(first + from, first + to), from);
  }
}

// ---------- Écoute avant / après ----------

/**
 * Lecteur de comparaison : le son d'origine et le son traité du clip démarrent ensemble ; on passe
 * de l'un à l'autre sans arrêter la lecture (fondu de 30 ms). Le son traité est remis au niveau de
 * la voix d'origine : on compare le bruit, pas le volume.
 */
export class VoiceComparison {
  private ctx: AudioContext | null = null;
  private buffers: { before: AudioBuffer; after: AudioBuffer } | null = null;
  private nodes: { sources: AudioBufferSourceNode[]; before: GainNode; after: GainNode } | null = null;
  private startedAt = 0;
  private offset = 0;
  private showAfter = true;
  readonly duration: number;
  onEnded: (() => void) | null = null;

  constructor(
    private readonly voice: VoiceAudio,
    private readonly from: number,
    private readonly to: number,
  ) {
    this.duration = Math.max(0, to - from);
  }

  private setup(): AudioContext {
    if (this.ctx && this.buffers) return this.ctx;
    const ctx = new AudioContext({ latencyHint: "playback" });
    const v = this.voice;
    const a = Math.max(0, Math.round((this.from - v.start) * v.rate));
    const b = Math.min(v.original[0].length, Math.round((this.to - v.start) * v.rate));
    const make = (planes: Float32Array[]) => {
      const buf = ctx.createBuffer(planes.length, Math.max(1, b - a), v.rate);
      planes.forEach((p, c) => buf.copyToChannel(p.subarray(a, b) as Float32Array<ArrayBuffer>, c));
      return buf;
    };
    this.buffers = { before: make(v.original), after: make(v.processed) };
    this.ctx = ctx;
    return ctx;
  }

  get playing(): boolean {
    return this.nodes !== null;
  }

  /** Position de lecture (s depuis le début du clip). */
  get position(): number {
    if (!this.ctx || !this.nodes) return this.offset;
    return Math.min(this.duration, this.offset + this.ctx.currentTime - this.startedAt);
  }

  get after(): boolean {
    return this.showAfter;
  }

  async play(): Promise<void> {
    const ctx = this.setup();
    if (ctx.state !== "running") await ctx.resume();
    this.stopNodes();
    if (this.offset >= this.duration - 0.05) this.offset = 0;
    const before = ctx.createGain();
    const after = ctx.createGain();
    const match = 10 ** (-Math.max(-3, Math.min(1, this.voice.report.speechChange)) / 20);
    before.gain.value = this.showAfter ? 0 : 1;
    after.gain.value = this.showAfter ? match : 0;
    before.connect(ctx.destination);
    after.connect(ctx.destination);
    const sources = [this.buffers!.before, this.buffers!.after].map((buffer, i) => {
      const s = ctx.createBufferSource();
      s.buffer = buffer;
      s.connect(i === 0 ? before : after);
      return s;
    });
    const when = ctx.currentTime + 0.03;
    for (const s of sources) s.start(when, this.offset);
    this.startedAt = when;
    sources[0].onended = () => {
      if (this.nodes?.sources[0] !== sources[0]) return;
      this.offset = this.duration;
      this.nodes = null;
      this.onEnded?.();
    };
    this.nodes = { sources, before, after };
  }

  pause(): void {
    if (!this.nodes) return;
    this.offset = this.position;
    this.stopNodes();
  }

  /** Passe au son traité (true) ou d'origine (false), sans couper la lecture. */
  setAfter(after: boolean): void {
    this.showAfter = after;
    if (!this.nodes || !this.ctx) return;
    const now = this.ctx.currentTime;
    const match = 10 ** (-Math.max(-3, Math.min(1, this.voice.report.speechChange)) / 20);
    this.nodes.before.gain.setTargetAtTime(after ? 0 : 1, now, 0.01);
    this.nodes.after.gain.setTargetAtTime(after ? match : 0, now, 0.01);
  }

  seek(seconds: number): void {
    const playing = this.playing;
    this.pause();
    this.offset = Math.max(0, Math.min(this.duration, seconds));
    if (playing) void this.play();
  }

  private stopNodes() {
    if (!this.nodes) return;
    const { sources } = this.nodes;
    this.nodes = null;
    for (const s of sources) {
      s.onended = null;
      try {
        s.stop();
      } catch {
        // déjà arrêté
      }
    }
  }

  dispose(): void {
    this.stopNodes();
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.buffers = null;
  }
}
