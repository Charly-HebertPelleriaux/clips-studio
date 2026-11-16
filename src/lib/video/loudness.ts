/**
 * Volume sonore de la vidéo, mesuré pendant l'extraction du son (aucun travail en plus pour le
 * navigateur : les échantillons passent déjà par là). Sert au moteur éditorial : intensité de la voix,
 * pics d'émotion ou de tension, son trop faible.
 *
 * Une valeur toutes les 0,5 s, en décibels (0 = volume maximal, -100 = silence).
 * Les fonctions de calcul sont « pures » (tests/editorial.test.ts).
 */

export interface Loudness {
  /** Pas entre deux valeurs, en secondes. */
  step: number;
  /** Volume moyen de chaque pas, en dB (entiers, de -100 à 0). */
  db: number[];
}

/** Ce qui reçoit les échantillons pendant l'extraction (mesure du volume, reconnaissance des sons). */
export interface SampleSink {
  /** `samples` : un canal, valeurs entre -1 et 1 ; `time` : instant du premier échantillon. */
  add(time: number, samples: Float32Array, sampleRate: number): void;
}

/** Plusieurs destinataires pour les mêmes échantillons (lus, jamais modifiés). */
export function teeSinks(...sinks: (SampleSink | null | undefined)[]): SampleSink {
  const list = sinks.filter((s): s is SampleSink => Boolean(s));
  return { add: (time, samples, rate) => list.forEach((s) => s.add(time, samples, rate)) };
}

export const LOUDNESS_STEP = 0.5;
const FLOOR_DB = -100;
/** En dessous : silence ou bruit de fond (pas de voix). */
const VOICE_DB = -55;

/** Accumule l'énergie des échantillons par tranches de 0,5 s (instants de la vidéo source). */
export class LoudnessMeter implements SampleSink {
  private sum: number[] = [];
  private count: number[] = [];

  /** `samples` : un canal, valeurs entre -1 et 1 ; `time` : instant du premier échantillon. */
  add(time: number, samples: Float32Array, sampleRate: number): void {
    let i = 0;
    while (i < samples.length) {
      const t = time + i / sampleRate;
      const bin = Math.floor(t / LOUDNESS_STEP + 1e-9);
      const binEnd = (bin + 1) * LOUDNESS_STEP;
      const n = Math.min(samples.length - i, Math.max(1, Math.ceil((binEnd - t) * sampleRate - 1e-9)));
      let energy = 0;
      for (let k = i; k < i + n; k++) energy += samples[k] * samples[k];
      if (bin >= 0) {
        this.sum[bin] = (this.sum[bin] ?? 0) + energy;
        this.count[bin] = (this.count[bin] ?? 0) + n;
      }
      i += n;
    }
  }

  envelope(): Loudness {
    const db = Array.from({ length: this.sum.length }, (_, b) => {
      const n = this.count[b] ?? 0;
      if (!n) return FLOOR_DB;
      const mean = (this.sum[b] ?? 0) / n;
      return Math.max(FLOOR_DB, Math.min(0, Math.round(10 * Math.log10(mean + 1e-12))));
    });
    return { step: LOUDNESS_STEP, db };
  }
}

export interface LoudnessStats {
  /** Volume moyen quand quelqu'un parle, en dB. */
  meanDb: number;
  /** Écart entre passages forts et faibles de la voix (dB) : une voix vivante varie. */
  rangeDb: number;
  /** Nombre de pics nets d'intensité (voix qui monte : emphase, rire, tension…). */
  peaks: number;
}

/** Mesures du volume entre `start` et `end` ; null si la mesure manque ou s'il n'y a presque pas de voix. */
export function loudnessStats(l: Loudness | undefined, start: number, end: number): LoudnessStats | null {
  if (!l || !l.db.length) return null;
  const from = Math.max(0, Math.floor(start / l.step));
  const to = Math.min(l.db.length, Math.ceil(end / l.step));
  const voiced = l.db.slice(from, to).filter((v) => v > VOICE_DB);
  if (voiced.length < 4) return null;
  const sorted = [...voiced].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  const median = at(0.5);
  const mean = voiced.reduce((s, v) => s + v, 0) / voiced.length;
  // Un pic = la voix passe nettement au-dessus de son niveau habituel (6 dB), compté une fois par montée.
  let peaks = 0;
  let above = false;
  for (let b = from; b < to; b++) {
    const high = l.db[b] >= median + 6;
    if (high && !above) peaks++;
    above = high;
  }
  return { meanDb: Math.round(mean), rangeDb: at(0.9) - at(0.1), peaks };
}
