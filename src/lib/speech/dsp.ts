/**
 * Traitement du signal de base pour l'analyse de la parole : filtres, transformée de Fourier,
 * mesures trame par trame (toutes les 10 ms). Fonctions « pures » (tests/speech.test.ts).
 *
 * Chaque trame décrit 10 ms de son :
 * - niveau sonore (dB) et niveau par bandes de fréquences (graves, voix, aigus, sifflantes) ;
 * - « platitude » du spectre (0 : son tonal comme une voyelle ; 1 : souffle, bruit) ;
 * - variation du spectre d'une trame à l'autre (une voyelle tenue, comme « euh », varie peu) ;
 * - voisement (la voix vibre : 0 à 1) et hauteur de la voix (F0, en Hz).
 */

/** Durée d'une trame d'analyse, en secondes. */
export const HOP = 0.01;
/** Niveau plancher (dB) : en dessous, c'est le silence numérique. */
export const FLOOR_DB = -110;

/** Bandes de fréquences mesurées (Hz) : graves, voix, aigus, sifflantes. */
export const BANDS: readonly [number, number][] = [
  [70, 350],
  [350, 1200],
  [1200, 3500],
  [3500, 8000],
];

export interface Frames {
  /** Instant (vidéo source) du début de la trame 0, en secondes. */
  t0: number;
  /** Durée d'une trame (HOP). */
  hop: number;
  count: number;
  /** Niveau de la trame (son débarrassé des graves < 70 Hz), dB. */
  db: Float32Array;
  /** Niveau par bande (BANDS), dB. */
  bands: Float32Array[];
  /** Platitude du spectre entre 300 et 6 000 Hz (0 à 1). */
  flatness: Float32Array;
  /** Variation du spectre par rapport à la trame précédente (dB moyens par bande). */
  flux: Float32Array;
  /** Voisement : corrélation de la voix avec elle-même à une période près (0 à 1). */
  voicing: Float32Array;
  /** Hauteur de la voix (Hz), 0 si la trame n'est pas voisée. */
  f0: Float32Array;
}

const toDb = (power: number) => Math.max(FLOOR_DB, 10 * Math.log10(power + 1e-14));

// ---------- Filtres ----------

/** Passe-haut du 2e ordre (Butterworth) : retire le grondement et le ronflement très grave. */
export function highPass(input: Float32Array, sampleRate: number, cutoff = 70): Float32Array {
  const w = Math.tan((Math.PI * cutoff) / sampleRate);
  const q = Math.SQRT1_2;
  const norm = 1 / (1 + w / q + w * w);
  const b0 = norm;
  const b1 = -2 * norm;
  const b2 = norm;
  const a1 = 2 * (w * w - 1) * norm;
  const a2 = (1 - w / q + w * w) * norm;
  const out = new Float32Array(input.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < input.length; i++) {
    const x = input[i];
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    out[i] = y;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
  }
  return out;
}

/** Passe-bas rapide (Butterworth d'ordre 4, deux cellules) puis un échantillon sur `factor`. */
export function lowPassDecimate(input: Float32Array, sampleRate: number, factor: number, cutoff: number): Float32Array {
  const n = Math.floor(input.length / factor);
  const out = new Float32Array(n);
  const w = Math.tan((Math.PI * cutoff) / sampleRate);
  const sections = [0.5412, 1.3066].map((q) => {
    const norm = 1 / (1 + w / q + w * w);
    return { b0: w * w * norm, b1: 2 * w * w * norm, b2: w * w * norm, a1: 2 * (w * w - 1) * norm, a2: (1 - w / q + w * w) * norm, x1: 0, x2: 0, y1: 0, y2: 0 };
  });
  for (let i = 0; i < n * factor; i++) {
    let v = input[i];
    for (const s of sections) {
      const y = s.b0 * v + s.b1 * s.x1 + s.b2 * s.x2 - s.a1 * s.y1 - s.a2 * s.y2;
      s.x2 = s.x1;
      s.x1 = v;
      s.y2 = s.y1;
      s.y1 = y;
      v = y;
    }
    if (i % factor === 0) out[i / factor] = v;
  }
  return out;
}

// ---------- Transformée de Fourier (radix 2) ----------

interface FftPlan {
  n: number;
  cos: Float64Array;
  sin: Float64Array;
  rev: Uint32Array;
}
const plans = new Map<number, FftPlan>();

function fftPlan(n: number): FftPlan {
  let plan = plans.get(n);
  if (plan) return plan;
  const cos = new Float64Array(n / 2);
  const sin = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / n);
    sin[i] = -Math.sin((2 * Math.PI * i) / n);
  }
  const rev = new Uint32Array(n);
  const bits = Math.round(Math.log2(n));
  for (let i = 0; i < n; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
    rev[i] = r;
  }
  plan = { n, cos, sin, rev };
  plans.set(n, plan);
  return plan;
}

/** Transformée en place (re, im de longueur n, puissance de 2). */
export function fft(re: Float64Array, im: Float64Array): void {
  const { n, cos, sin, rev } = fftPlan(re.length);
  for (let i = 0; i < n; i++) {
    const j = rev[i];
    if (j > i) {
      let t = re[i];
      re[i] = re[j];
      re[j] = t;
      t = im[i];
      im[i] = im[j];
      im[j] = t;
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const step = n / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < half; k++) {
        const wr = cos[k * step];
        const wi = sin[k * step];
        const a = start + k;
        const b = a + half;
        const tr = re[b] * wr - im[b] * wi;
        const ti = re[b] * wi + im[b] * wr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
    }
  }
}

// ---------- Mesures trame par trame ----------

/** Bandes « perceptives » (espacées comme l'oreille) pour mesurer la variation du spectre. */
function fluxBands(sampleRate: number, n: number): [number, number][] {
  const mel = (f: number) => 2595 * Math.log10(1 + f / 700);
  const hz = (m: number) => 700 * (10 ** (m / 2595) - 1);
  const lo = mel(250);
  const hi = mel(Math.min(5000, sampleRate / 2 - 100));
  const count = 20;
  const out: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    const a = Math.floor((hz(lo + ((hi - lo) * i) / count) * n) / sampleRate);
    const b = Math.max(a + 1, Math.floor((hz(lo + ((hi - lo) * (i + 1)) / count) * n) / sampleRate));
    out.push([a, b]);
  }
  return out;
}

/**
 * Mesures toutes les 10 ms d'un son mono (`data`, échantillons entre -1 et 1) qui commence à
 * l'instant `t0` de la vidéo source.
 */
export function measureFrames(data: Float32Array, sampleRate: number, t0: number): Frames {
  const filtered = highPass(data, sampleRate, 70);
  const hopSamples = Math.round(HOP * sampleRate);
  const count = Math.floor(filtered.length / hopSamples);
  const db = new Float32Array(count);
  const bands = BANDS.map(() => new Float32Array(count));
  const flatness = new Float32Array(count);
  const flux = new Float32Array(count);
  const voicing = new Float32Array(count);
  const f0 = new Float32Array(count);

  // Niveau : énergie de chaque tranche de 10 ms (frontières nettes).
  for (let k = 0; k < count; k++) {
    let e = 0;
    const from = k * hopSamples;
    for (let i = from; i < from + hopSamples; i++) e += filtered[i] * filtered[i];
    db[k] = toDb(e / hopSamples);
  }

  // Spectre : fenêtre de 20 ms centrée sur la trame.
  const win = Math.round(0.02 * sampleRate);
  let n = 1;
  while (n < win) n <<= 1;
  const hann = new Float64Array(win);
  for (let i = 0; i < win; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (win - 1));
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  const binHz = sampleRate / n;
  const bandBins = BANDS.map(([a, b]) => [Math.max(1, Math.round(a / binHz)), Math.min(n / 2, Math.round(Math.min(b, sampleRate / 2) / binHz))] as const);
  const flatFrom = Math.round(300 / binHz);
  const flatTo = Math.min(n / 2, Math.round(Math.min(6000, sampleRate / 2 - 200) / binHz));
  const fb = fluxBands(sampleRate, n);
  let prevShape: Float64Array | null = null;
  const shape = new Float64Array(fb.length);
  for (let k = 0; k < count; k++) {
    const center = k * hopSamples + hopSamples / 2;
    const from = Math.round(center - win / 2);
    for (let i = 0; i < n; i++) {
      const j = from + i;
      re[i] = i < win && j >= 0 && j < filtered.length ? filtered[j] * hann[i] : 0;
      im[i] = 0;
    }
    fft(re, im);
    // Puissance par case (re² + im²), réutilise re.
    for (let i = 0; i <= n / 2; i++) re[i] = re[i] * re[i] + im[i] * im[i];
    const scale = 1 / (win * 0.375);
    for (let b = 0; b < bandBins.length; b++) {
      let s = 0;
      for (let i = bandBins[b][0]; i < bandBins[b][1]; i++) s += re[i];
      bands[b][k] = toDb((s * scale) / Math.max(1, bandBins[b][1] - bandBins[b][0]));
    }
    let logSum = 0;
    let sum = 0;
    for (let i = flatFrom; i < flatTo; i++) {
      logSum += Math.log(re[i] + 1e-12);
      sum += re[i];
    }
    const m = Math.max(1, flatTo - flatFrom);
    flatness[k] = sum > 0 ? Math.min(1, Math.exp(logSum / m) / (sum / m + 1e-12)) : 1;
    let mean = 0;
    for (let b = 0; b < fb.length; b++) {
      let s = 0;
      for (let i = fb[b][0]; i < fb[b][1]; i++) s += re[i];
      shape[b] = 10 * Math.log10(s / (fb[b][1] - fb[b][0]) + 1e-12);
      mean += shape[b];
    }
    mean /= fb.length;
    for (let b = 0; b < fb.length; b++) shape[b] -= mean;
    if (prevShape) {
      let d = 0;
      for (let b = 0; b < fb.length; b++) d += Math.abs(shape[b] - prevShape[b]);
      flux[k] = d / fb.length;
    } else {
      prevShape = new Float64Array(fb.length);
    }
    prevShape.set(shape);
  }

  // Voisement et hauteur : son filtré sous 1 kHz, ramené vers 4 kHz, autocorrélation normalisée.
  const factor = Math.max(1, Math.round(sampleRate / 4000));
  const rate = sampleRate / factor;
  const low = lowPassDecimate(filtered, sampleRate, factor, 1000);
  const r = new Float64Array(Math.ceil(rate / 60) + 2);
  const span = Math.round(0.03 * rate);
  const minLag = Math.floor(rate / 420);
  const maxLag = Math.ceil(rate / 60);
  const quiet = percentile(db, 0.1) + 3;
  for (let k = 0; k < count; k++) {
    if (db[k] < quiet) continue;
    const center = Math.round(((k + 0.5) * hopSamples) / factor);
    const from = center - Math.round((span + maxLag) / 2);
    if (from < 0 || from + span + maxLag >= low.length) continue;
    let e0 = 0;
    for (let i = 0; i < span; i++) e0 += low[from + i] * low[from + i];
    if (e0 <= 1e-10) continue;
    let best = 0;
    let bestLag = 0;
    r.fill(0);
    // Énergie de la fenêtre décalée, mise à jour au fil des décalages.
    let e1 = 0;
    for (let i = 0; i < span; i++) e1 += low[from + minLag + i] * low[from + minLag + i];
    for (let lag = minLag; lag <= maxLag; lag++) {
      if (lag > minLag) {
        const out = low[from + lag - 1];
        const inn = low[from + lag + span - 1];
        e1 += inn * inn - out * out;
      }
      let c = 0;
      for (let i = 0; i < span; i++) c += low[from + i] * low[from + i + lag];
      const v = c / Math.sqrt(e0 * Math.max(e1, 1e-12));
      r[lag] = v;
      if (v > best) {
        best = v;
        bestLag = lag;
      }
    }
    // Évite les erreurs d'octave : la plus petite période presque aussi bonne.
    for (let lag = minLag + 1; lag < bestLag; lag++) {
      if (r[lag] >= 0.92 * best && r[lag] >= r[lag - 1] && r[lag] >= r[lag + 1]) {
        bestLag = lag;
        break;
      }
    }
    voicing[k] = Math.max(0, best);
    if (best >= 0.5 && bestLag > minLag && bestLag < maxLag) {
      const a = r[bestLag - 1];
      const b = r[bestLag];
      const c = r[bestLag + 1];
      const den = a - 2 * b + c;
      const shift = den !== 0 ? (0.5 * (a - c)) / den : 0;
      f0[k] = rate / (bestLag + Math.max(-0.5, Math.min(0.5, shift)));
    }
  }

  return { t0, hop: HOP, count, db, bands, flatness, flux, voicing, f0 };
}

// ---------- Petits outils statistiques ----------

/** Quantile `q` (0 à 1) d'une liste de valeurs. */
export function percentile(values: ArrayLike<number>, q: number): number {
  const n = values.length;
  if (!n) return FLOOR_DB;
  const sorted = Float64Array.from(values as ArrayLike<number>).sort();
  return sorted[Math.min(n - 1, Math.max(0, Math.floor(q * (n - 1))))];
}

export function median(values: ArrayLike<number>): number {
  return percentile(values, 0.5);
}

/** Mélange les canaux en un seul (moyenne). */
export function mixToMono(channels: readonly Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0];
  const n = Math.min(...channels.map((c) => c.length));
  const out = new Float32Array(n);
  for (const c of channels) for (let i = 0; i < n; i++) out[i] += c[i];
  for (let i = 0; i < n; i++) out[i] /= channels.length;
  return out;
}
