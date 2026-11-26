/**
 * Améliorer la voix : réduction PRUDENTE du bruit autour de la parole, dans le navigateur.
 *
 * Moteur 1 (17 novembre 2026). Traitement du signal classique, sans modèle d'IA à télécharger
 * (0 octet en plus pour le site), sans dépendance, en JavaScript : la vidéo ne quitte jamais
 * l'appareil. Choix et comparaison avec RNNoise / DeepFilterNet : bench/voice/README.md.
 *
 * Principe (« soustraction » douce du bruit dans le spectre, à la manière de l'OM-LSA de Cohen) :
 * 1. Le son est découpé en tranches de 21 ms (pas de 5,3 ms) et passé en fréquences (FFT).
 * 2. Bruit de fond estimé fréquence par fréquence, en suivant ses MINIMUMS sur ±1,1 s
 *    (« statistiques des minimums ») : ce qui reste quand personne ne parle. Il suit un bruit qui
 *    évolue lentement (ventilation qui démarre, voiture qui passe) mais pas la voix.
 * 3. Pour chaque fréquence et chaque instant : rapport voix / bruit et probabilité de parole.
 *    Gain « log-spectral » (Ephraim et Malah) : il retire surtout ce qui ressemble au bruit et
 *    laisse la voix telle quelle. Rapport estimé dans les DEUX sens du temps (le clip entier est
 *    connu) : le début des mots et les consonnes ne sont pas rognés, la fin des phrases non plus.
 * 4. Garde-fous contre un traitement trop fort :
 *    - le bruit n'est jamais retiré à plus de 8 dB (léger), 13 dB (normal) ou 20 dB (fort) : il reste un fond
 *      naturel, aucun « vide » entre les mots ;
 *    - rien n'est retiré sous un plancher inaudible (-66 dBFS) : un clip propre reste intact ;
 *    - gain lissé là où il n'y a que du bruit (pas de « gazouillis » métalliques), montée rapide
 *      avant un mot et descente lente après (35 dB/s) : pas de coupure dans les phrases.
 * 5. Bruits particuliers :
 *    - vent et souffle dans le micro (bouffées de graves) : graves sous 300 Hz atténués pendant
 *      la bouffée seulement, jamais les aigus (consonnes) ni la voix au-dessus de 300 Hz ;
 *    - grondement sous 60 Hz (aucune voix humaine) : ramené au niveau du bruit ;
 *    - petits parasites (clics, craquements de moins de 2 ms) : bouchés par prédiction du son
 *      d'avant et d'après (modèle autorégressif), les consonnes ne sont pas touchées.
 * 6. Le même gain est appliqué à tous les canaux (l'image stéréo ne bouge pas). Gain à 1 : son
 *    reconstruit à l'identique (à 1e-6 près). Aucun retard : chaque échantillon garde son instant.
 *
 * Fonctions pures (tests/voice.test.ts) ; `denoise` rend la main au navigateur pendant le calcul.
 */

/**
 * Version du calcul. La changer quand il s'améliore : le diagnostic gardé avec le clip est refait.
 */
export const VOICE_ENGINE = 1;

export type VoiceStrength = "light" | "normal" | "strong";

/** Baisse maximale du bruit (dB) selon l'intensité choisie. */
export const MAX_REDUCTION: Record<VoiceStrength, number> = { light: 8, normal: 13, strong: 20 };
/** Le bruit n'est jamais descendu sous ce niveau (dBFS) : inutile, et un silence total sonne faux. */
const FLOOR_DBFS = -66;

/** Atténuation des graves pendant une bouffée de vent (dB) selon l'intensité. */
const WIND_DB: Record<VoiceStrength, number> = { light: 9, normal: 14, strong: 20 };
/** Graves concernés par le vent (Hz) : atténuation pleine sous WIND_LOW, nulle au-dessus de WIND_HIGH. */
const WIND_LOW = 300;
const WIND_HIGH = 500;
/** Grondement : rien de la voix sous RUMBLE_LOW (Hz), voix intacte au-dessus de RUMBLE_HIGH. */
const RUMBLE_LOW = 55;
const RUMBLE_HIGH = 85;

/** Rapport voix / bruit a priori : lissage dans le temps (« decision-directed »). */
const DD_ALPHA = 0.97;
const XI_MIN = 10 ** (-25 / 10);
/**
 * Probabilité a priori d'absence de parole, estimée case par case (à la manière de l'OM-LSA de
 * Cohen) d'après le rapport a priori lissé sur les fréquences voisines (3 cases) et sur une large
 * bande (≈ 31 cases) : absence certaine sous Q_LOW, présence au-dessus de Q_HIGH (dB).
 */
const Q_LOW = -10;
const Q_HIGH = -5;
const Q_MAX = 0.95;
/** Montée du gain avant un mot et descente après (dB/s). */
const ATTACK_DB_S = 150;
/** Forte : descente plus rapide, le bruit baisse aussi dans les courtes pauses entre les mots. */
const RELEASE_DB_S: Record<VoiceStrength, number> = { light: 35, normal: 35, strong: 100 };

/** Bruit : blocs de 0,25 s, minimum cherché sur ±4 blocs (≈ ±1,1 s). */
const BLOCK_S = 0.25;
const BLOCK_SPAN = 4;
/** Part des tranches les plus calmes d'un bloc dont on fait la moyenne. */
const BLOCK_LOW = 0.3;
/**
 * Correction du biais de l'estimateur (le minimum d'un bruit est plus bas que sa moyenne).
 * Étalonnée sur du bruit blanc et rose (bench/voice : rapport moyenne / estimation = 1,00 ± 0,05).
 */
const NOISE_BIAS = 2.05;
/** Le bruit local ne peut dépasser le bruit habituel du clip que de ceci (dB). */
const LOCAL_ABOVE_GLOBAL = 9;

// ---------- FFT réelle (taille puissance de 2) ----------

class RealFft {
  readonly half: number;
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;
  private readonly rev: Uint32Array;
  private readonly twr: Float64Array;
  private readonly twi: Float64Array;
  private readonly zr: Float64Array;
  private readonly zi: Float64Array;

  constructor(readonly n: number) {
    const m = n / 2;
    this.half = m;
    this.cos = new Float64Array(m / 2);
    this.sin = new Float64Array(m / 2);
    for (let i = 0; i < m / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / m);
      this.sin[i] = -Math.sin((2 * Math.PI * i) / m);
    }
    this.rev = new Uint32Array(m);
    const bits = Math.log2(m);
    for (let i = 0; i < m; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.rev[i] = r;
    }
    this.twr = new Float64Array(m + 1);
    this.twi = new Float64Array(m + 1);
    for (let k = 0; k <= m; k++) {
      this.twr[k] = Math.cos((2 * Math.PI * k) / n);
      this.twi[k] = -Math.sin((2 * Math.PI * k) / n);
    }
    this.zr = new Float64Array(m);
    this.zi = new Float64Array(m);
  }

  /** FFT complexe en place de taille n/2 (sens direct, ou inverse sans division). */
  private complex(re: Float64Array, im: Float64Array, inverse: boolean) {
    const m = this.half;
    const { rev, cos, sin } = this;
    for (let i = 0; i < m; i++) {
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
    const sign = inverse ? -1 : 1;
    for (let size = 2; size <= m; size <<= 1) {
      const halfSize = size >> 1;
      const step = m / size;
      for (let start = 0; start < m; start += size) {
        for (let j = 0, k = 0; j < halfSize; j++, k += step) {
          const wr = cos[k];
          const wi = sign * sin[k];
          const a = start + j;
          const b = a + halfSize;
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

  /** Spectre de `x` (n valeurs réelles) : `re`, `im` de n/2 + 1 cases. */
  forward(x: Float64Array, re: Float64Array, im: Float64Array): void {
    const m = this.half;
    const { zr, zi, twr, twi } = this;
    for (let i = 0; i < m; i++) {
      zr[i] = x[2 * i];
      zi[i] = x[2 * i + 1];
    }
    this.complex(zr, zi, false);
    for (let k = 0; k <= m; k++) {
      const a = k % m;
      const b = (m - k) % m;
      const er = (zr[a] + zr[b]) / 2;
      const ei = (zi[a] - zi[b]) / 2;
      // (Z[k] - conj Z[m-k]) / 2i
      const orr = (zi[a] + zi[b]) / 2;
      const oi = -(zr[a] - zr[b]) / 2;
      re[k] = er + twr[k] * orr - twi[k] * oi;
      im[k] = ei + twr[k] * oi + twi[k] * orr;
    }
  }

  /** Inverse de `forward` : n valeurs réelles dans `out`. */
  inverse(re: Float64Array, im: Float64Array, out: Float64Array): void {
    const m = this.half;
    const { zr, zi, twr, twi } = this;
    for (let k = 0; k < m; k++) {
      const b = m - k;
      const er = (re[k] + re[b]) / 2;
      const ei = (im[k] - im[b]) / 2;
      const dr = (re[k] - re[b]) / 2;
      const di = (im[k] + im[b]) / 2;
      // Fo = d · e^{+2πik/n}
      const orr = dr * twr[k] + di * twi[k];
      const oi = di * twr[k] - dr * twi[k];
      zr[k] = er - oi;
      zi[k] = ei + orr;
    }
    this.complex(zr, zi, true);
    for (let i = 0; i < m; i++) {
      out[2 * i] = zr[i] / m;
      out[2 * i + 1] = zi[i] / m;
    }
  }
}

const ffts = new Map<number, RealFft>();
const fftOf = (n: number) => {
  let f = ffts.get(n);
  if (!f) ffts.set(n, (f = new RealFft(n)));
  return f;
};

/** Spectre réel (pour les tests). */
export function realSpectrum(x: Float64Array): { re: Float64Array; im: Float64Array } {
  const f = fftOf(x.length);
  const re = new Float64Array(x.length / 2 + 1);
  const im = new Float64Array(x.length / 2 + 1);
  f.forward(x, re, im);
  return { re, im };
}

/** Taille de tranche : ≈ 21 ms (1 024 échantillons à 44,1 ou 48 kHz). */
export function frameSize(rate: number): number {
  return rate >= 32000 ? 1024 : rate >= 16000 ? 512 : 256;
}

function hann(n: number): Float64Array {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
  return w;
}

// ---------- Outils ----------

/** Intégrale exponentielle E1(v), v > 0 (Abramowitz et Stegun 5.1.11 et 5.1.56). */
export function expint(v: number): number {
  if (v <= 0) return 40;
  if (v < 1) {
    return -0.5772156649 - Math.log(v) + v - (v * v) / 4 + (v * v * v) / 18 - (v * v * v * v) / 96 + (v * v * v * v * v) / 600;
  }
  return (Math.exp(-v) / v) * ((v * v + 2.334733 * v + 0.250621) / (v * v + 3.330657 * v + 1.681534));
}

const db = (power: number) => (power > 1e-20 ? 10 * Math.log10(power) : -200);

/**
 * Gain log-spectral (Ephraim et Malah), selon le rapport a priori ξ et le rapport a posteriori γ : précalculés sur une grille (log ξ, log γ) puis interpolés (8 fois plus
 * rapide qu'un calcul direct ; écart < 0,05 dB).
 */
const T_XI = [-2.6, 3.4] as const;
const T_GA = [-3, 4] as const;
const T_N = 160;
let table: { gain2: Float32Array; gainDb: Float32Array } | null = null;

function lsaTable() {
  if (table) return table;
  const gain2 = new Float32Array(T_N * T_N);
  const gainDb = new Float32Array(T_N * T_N);
  for (let i = 0; i < T_N; i++) {
    const xi = 10 ** (T_XI[0] + ((T_XI[1] - T_XI[0]) * i) / (T_N - 1));
    for (let j = 0; j < T_N; j++) {
      const gamma = 10 ** (T_GA[0] + ((T_GA[1] - T_GA[0]) * j) / (T_N - 1));
      const v = (xi * gamma) / (1 + xi);
      const g = Math.min(1, (xi / (1 + xi)) * Math.exp(0.5 * expint(v)));
      gain2[i * T_N + j] = g * g;
      gainDb[i * T_N + j] = 20 * Math.log10(g);
    }
  }
  return (table = { gain2, gainDb });
}

const LN10 = Math.LN10;
/** Passage de ln ξ (ou ln γ) à une position fractionnaire dans la grille. */
const XI_A = T_XI[0] * LN10;
const XI_S = (T_N - 1) / ((T_XI[1] - T_XI[0]) * LN10);
const GA_A = T_GA[0] * LN10;
const GA_S = (T_N - 1) / ((T_GA[1] - T_GA[0]) * LN10);
const T_MAX = T_N - 1.000001;

/** Position (case et fractions) d'un couple (ln ξ, position de γ) dans la grille. */
function cell(lnXi: number, cj: number, out: Float64Array) {
  const fi = (lnXi - XI_A) * XI_S;
  const ci = fi < 0 ? 0 : fi > T_MAX ? T_MAX : fi;
  const i = ci | 0;
  const j = cj | 0;
  out[0] = i * T_N + j;
  out[1] = ci - i;
  out[2] = cj - j;
}

/** Position de γ dans la grille (une fois par case, servie aux deux recherches). */
function gammaPos(gamma: number): number {
  const fj = (Math.log(gamma > 1e-6 ? gamma : 1e-6) - GA_A) * GA_S;
  return fj < 0 ? 0 : fj > T_MAX ? T_MAX : fj;
}

function lookup(t: Float32Array, c: Float64Array): number {
  const o = c[0];
  const a = c[1];
  const b = c[2];
  return (t[o] * (1 - b) + t[o + 1] * b) * (1 - a) + (t[o + T_N] * (1 - b) + t[o + T_N + 1] * b) * a;
}

/** Réglages du calcul. */
export interface DenoiseOptions {
  strength: VoiceStrength;
  /** Rendre la main au navigateur (appelé au plus toutes les ~40 ms de calcul). */
  yieldToMain?: () => Promise<void>;
  signal?: AbortSignal;
}

/** Ce que le diagnostic a reconnu. */
export type NoiseKind = "steady" | "hiss" | "hum" | "wind" | "clicks" | "variable";

/** Compte rendu d'un débruitage (affiché dans le studio, et pour le volume harmonisé). */
export interface DenoiseReport {
  /** Bruit de fond (dBFS, toutes fréquences), avant traitement. */
  noise: number;
  /** Niveau de la voix (dBFS, moyenne des passages parlés) ; null : pas de parole reconnue. */
  speech: number | null;
  /** Rapport voix / bruit (dB) ; null : pas de parole reconnue. */
  snr: number | null;
  /** Bruits reconnus (les plus gênants d'abord). */
  kinds: NoiseKind[];
  /** Baisse du bruit obtenue entre les mots (dB, ≥ 0). */
  reduction: number;
  /** Variation du niveau de la voix (dB, proche de 0). */
  speechChange: number;
  /** Parasites bouchés. */
  clicks: number;
  /** Part du temps avec une bouffée de vent (0 à 1). */
  windShare: number;
}

// ---------- Parasites (clics) ----------

/**
 * Repère les clics : pointes de moins de 2 ms, plus de 20 dB au-dessus du son qui les entoure,
 * dans les aigus (différence seconde du signal). Les consonnes (5 à 50 ms de bruit) ne sont pas
 * concernées. Rend les zones à réparer [début, fin[ en échantillons.
 */
export function detectClicks(x: Float32Array, rate: number): [number, number][] {
  const n = x.length;
  if (n < rate * 0.05) return [];
  const d = new Float32Array(n);
  for (let i = 2; i < n; i++) d[i] = x[i] - 2 * x[i - 1] + x[i - 2];
  const W = Math.max(64, Math.round(0.02 * rate));
  const half = W >> 1;
  // Somme glissante des carrés (fenêtre centrée de 20 ms).
  const cum = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) cum[i + 1] = cum[i] + d[i] * d[i];
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(x[i]));
  const absMin = Math.max(2e-3, peak * 0.01);
  const candidates: number[] = [];
  for (let i = 2; i < n; i++) {
    const a = Math.abs(d[i]);
    if (a < absMin) continue;
    const lo = Math.max(0, i - half);
    const hi = Math.min(n, i + half);
    const rms = Math.sqrt((cum[hi] - cum[lo]) / (hi - lo));
    if (a > 10 * rms) candidates.push(i);
  }
  const events: [number, number][] = [];
  const join = Math.round(0.0005 * rate);
  const maxLen = Math.round(0.002 * rate);
  for (let i = 0; i < candidates.length; ) {
    let j = i;
    while (j + 1 < candidates.length && candidates[j + 1] - candidates[j] <= join) j++;
    const s = candidates[i];
    const e = candidates[j] + 1;
    if (e - s <= maxLen) {
      const from = Math.max(0, s - Math.round(0.0004 * rate));
      const to = Math.min(n, e + Math.round(0.0008 * rate));
      // Bord : il faut du son de part et d'autre pour reconstruire.
      if (from > 0.01 * rate && to < n - 0.01 * rate) events.push([from, to]);
    }
    i = j + 1;
  }
  // Beaucoup de « clics » serrés : ce n'est pas un parasite isolé (grésillement, texture) : on n'y touche pas.
  const dense: [number, number][] = [];
  for (let i = 0; i < events.length; i++) {
    let near = 0;
    for (let j = i - 1; j >= 0 && events[i][0] - events[j][0] < 0.02 * rate; j--) near++;
    for (let j = i + 1; j < events.length && events[j][0] - events[i][0] < 0.02 * rate; j++) near++;
    if (near < 3) dense.push(events[i]);
  }
  return dense;
}

/** Coefficients d'un modèle autorégressif (méthode des autocorrélations, Levinson). */
function arModel(x: Float32Array, from: number, to: number, order: number, reverse: boolean): Float64Array | null {
  const len = to - from;
  if (len < order * 3) return null;
  const s = new Float64Array(len);
  for (let i = 0; i < len; i++) {
    const v = reverse ? x[to - 1 - i] : x[from + i];
    s[i] = v * (0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / len));
  }
  const r = new Float64Array(order + 1);
  for (let k = 0; k <= order; k++) {
    let sum = 0;
    for (let i = k; i < len; i++) sum += s[i] * s[i - k];
    r[k] = sum;
  }
  if (r[0] <= 1e-12) return null;
  r[0] *= 1 + 1e-6;
  const a = new Float64Array(order + 1);
  const tmp = new Float64Array(order + 1);
  a[0] = 1;
  let err = r[0];
  for (let i = 1; i <= order; i++) {
    let acc = r[i];
    for (let j = 1; j < i; j++) acc += a[j] * r[i - j];
    const k = -acc / err;
    tmp.set(a);
    for (let j = 1; j < i; j++) a[j] = tmp[j] + k * tmp[i - j];
    a[i] = k;
    err *= 1 - k * k;
    if (err <= 0) return null;
  }
  return a;
}

/**
 * Bouche chaque zone par le son prédit depuis avant (modèle sur les 8 ms précédentes) et depuis
 * après (8 ms suivantes), fondus l'un dans l'autre. En place.
 */
export function repairClicks(x: Float32Array, events: readonly [number, number][], rate: number): void {
  const order = 16;
  const ctx = Math.round(0.008 * rate);
  for (const [s, e] of events) {
    const len = e - s;
    const left = arModel(x, Math.max(0, s - ctx), s, order, false);
    const right = arModel(x, e, Math.min(x.length, e + ctx), order, true);
    if (!left || !right) continue;
    const fwd = new Float64Array(len);
    const hist = new Float64Array(order);
    for (let i = 0; i < order; i++) hist[i] = x[s - 1 - i];
    for (let i = 0; i < len; i++) {
      let v = 0;
      for (let j = 1; j <= order; j++) v -= left[j] * hist[j - 1];
      fwd[i] = v;
      hist.copyWithin(1, 0, order - 1);
      hist[0] = v;
    }
    const bwd = new Float64Array(len);
    for (let i = 0; i < order; i++) hist[i] = x[e + i];
    for (let i = len - 1; i >= 0; i--) {
      let v = 0;
      for (let j = 1; j <= order; j++) v -= right[j] * hist[j - 1];
      bwd[i] = v;
      hist.copyWithin(1, 0, order - 1);
      hist[0] = v;
    }
    // Sécurité : une prédiction qui s'emballe (modèle instable) n'est pas utilisée.
    let lim = 0;
    for (let i = Math.max(0, s - ctx); i < s; i++) lim = Math.max(lim, Math.abs(x[i]));
    for (let i = e; i < Math.min(x.length, e + ctx); i++) lim = Math.max(lim, Math.abs(x[i]));
    let ok = true;
    for (let i = 0; i < len; i++) if (!(Math.abs(fwd[i]) <= 2 * lim + 1e-6 && Math.abs(bwd[i]) <= 2 * lim + 1e-6)) ok = false;
    if (!ok) continue;
    for (let i = 0; i < len; i++) {
      const w = 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / len);
      x[s + i] = (1 - w) * fwd[i] + w * bwd[i];
    }
  }
}

// ---------- Vent ----------

/**
 * Bouffées de vent et souffle dans la capsule du micro, instant par instant (0 à 1).
 * Analyse plus fine des graves (tranches de 85 ms, 12 Hz de précision) : le vent met beaucoup
 * d'énergie SOUS 55 Hz, là où une voix (même très grave : 75 Hz au plus bas) n'en met presque pas ;
 * ses graves dominent les médiums ; et il souffle par bouffées, au-dessus du fond habituel.
 * Une voix grave, un « mmm » ou une note basse ne déclenchent donc rien.
 */
export async function windEnvelope(
  mono: Float32Array,
  rate: number,
  frames: number,
  centerOf: (t: number) => number,
  pause: () => Promise<void> = async () => {},
): Promise<Float32Array> {
  const N = frameSize(rate) * 4;
  const H = N / 4;
  const K = N / 2 + 1;
  const length = mono.length;
  const fft = fftOf(N);
  const win = hann(N);
  const buf = new Float64Array(N);
  const re = new Float64Array(K);
  const im = new Float64Array(K);
  const binHz = rate / N;
  const bin = (hz: number) => Math.max(1, Math.min(K - 1, Math.round(hz / binHz)));
  const subLo = bin(20);
  // Jusqu'à 55 Hz : même une voix très grave (fondamentale à 75 Hz) n'y déborde pas.
  const subHi = Math.max(subLo + 1, Math.floor(55 / binHz));
  const lowHi = bin(300);
  const midHi = bin(2500);
  const count = Math.max(1, Math.ceil(length / H) + 1);
  const sub = new Float64Array(count);
  const subLow = new Float32Array(count);
  const lowMid = new Float32Array(count);
  for (let w = 0; w < count; w++) {
    const s = w * H - N / 2;
    for (let i = 0; i < N; i++) {
      const j = s + i;
      buf[i] = j >= 0 && j < length ? mono[j] * win[i] : 0;
    }
    fft.forward(buf, re, im);
    let a = 0;
    let b = 0;
    let c = 0;
    for (let k = subLo; k <= subHi; k++) a += re[k] * re[k] + im[k] * im[k];
    for (let k = subHi + 1; k <= lowHi; k++) b += re[k] * re[k] + im[k] * im[k];
    for (let k = lowHi + 1; k <= midHi; k++) c += re[k] * re[k] + im[k] * im[k];
    sub[w] = a;
    subLow[w] = db(a) - db(b + 1e-30);
    lowMid[w] = db(a + b) - db(c + 1e-30);
    if ((w & 127) === 0) await pause();
  }
  // Fond habituel des très graves (20e centile) : le vent souffle par bouffées au-dessus.
  const sorted = Float64Array.from(sub).sort();
  const floor = sorted[Math.floor(0.2 * (count - 1))];
  const score = new Float32Array(count);
  for (let w = 0; w < count; w++) {
    // Bouffée : nettement au-dessus du fond (un bruit régulier fluctue de ±4 dB d'une tranche à l'autre).
    const burst = Math.max(0, Math.min(1, (db(sub[w]) - db(floor + 1e-30) - 8) / 6));
    if (!burst) continue;
    const a = Math.max(0, Math.min(1, (subLow[w] + 6) / 6));
    const b = Math.max(0, Math.min(1, (lowMid[w] - 3) / 6));
    score[w] = burst * a * b;
  }
  const out = new Float32Array(frames);
  for (let t = 0; t < frames; t++) {
    const pos = centerOf(t) / H;
    const w0 = Math.max(0, Math.min(count - 1, Math.floor(pos)));
    const w1 = Math.min(count - 1, w0 + 1);
    const f = Math.max(0, Math.min(1, pos - w0));
    out[t] = score[w0] * (1 - f) + score[w1] * f;
  }
  // Tenue : descente en 150 ms, anticipation de 20 ms (pas de « trou » en fin de bouffée).
  const step = (frameSize(rate) / 4) / rate;
  const rel = step / 0.15;
  for (let t = 1; t < frames; t++) out[t] = Math.max(out[t], out[t - 1] - rel);
  const att = step / 0.02;
  for (let t = frames - 2; t >= 0; t--) out[t] = Math.max(out[t], out[t + 1] - att);
  return out;
}

// ---------- Débruitage ----------

/** Résultat : son traité (mêmes canaux, même longueur, même instant) et compte rendu. */
export interface DenoiseResult {
  planes: Float32Array[];
  report: DenoiseReport;
}

const aborted = () => new DOMException("Traitement annulé", "AbortError");

/**
 * Débruite un son (un tableau par canal, même longueur). L'entrée n'est pas modifiée.
 * Le calcul se fait sur le mélange des canaux ; le même gain est appliqué à chaque canal.
 */
export async function denoise(planes: readonly Float32Array[], rate: number, options: DenoiseOptions): Promise<DenoiseResult> {
  const channels = planes.length;
  const length = planes[0]?.length ?? 0;
  const strength = options.strength;
  let lastYield = typeof performance !== "undefined" ? performance.now() : 0;
  const pause = async () => {
    if (options.signal?.aborted) throw aborted();
    if (!options.yieldToMain) return;
    const now = performance.now();
    if (now - lastYield < 40) return;
    await options.yieldToMain();
    lastYield = performance.now();
    if (options.signal?.aborted) throw aborted();
  };

  const N = frameSize(rate);
  const H = N / 4;
  const K = N / 2 + 1;
  const frames = length > 0 ? Math.floor((length - 1 + N - H) / H) + 1 : 0;
  const empty: DenoiseReport = { noise: -120, speech: null, snr: null, kinds: [], reduction: 0, speechChange: 0, clicks: 0, windShare: 0 };
  if (frames < 8 || channels === 0) return { planes: planes.map((p) => p.slice()), report: empty };

  // 0. Parasites : repérés sur le mélange, bouchés dans chaque canal (copies).
  const mono = new Float32Array(length);
  for (const p of planes) for (let i = 0; i < length; i++) mono[i] += p[i] / channels;
  const clicks = detectClicks(mono, rate);
  const work = planes.map((p) => {
    const c = p.slice();
    if (clicks.length) repairClicks(c, clicks, rate);
    return c;
  });
  if (clicks.length) {
    mono.fill(0);
    for (const p of work) for (let i = 0; i < length; i++) mono[i] += p[i] / channels;
  }
  await pause();

  const fft = fftOf(N);
  const win = hann(N);
  const frameBuf = new Float64Array(N);
  const re = new Float64Array(K);
  const im = new Float64Array(K);
  const startOf = (t: number) => t * H - (N - H);
  const load = (src: Float32Array, t: number) => {
    const s = startOf(t);
    for (let i = 0; i < N; i++) {
      const j = s + i;
      frameBuf[i] = j >= 0 && j < length ? src[j] * win[i] : 0;
    }
  };

  // 1. Puissance de chaque case (tranche × fréquence) du mélange.
  const P = new Float32Array(frames * K);
  for (let t = 0; t < frames; t++) {
    load(mono, t);
    fft.forward(frameBuf, re, im);
    const o = t * K;
    for (let k = 0; k < K; k++) P[o + k] = re[k] * re[k] + im[k] * im[k];
    if ((t & 255) === 0) await pause();
  }

  const binHz = rate / N;
  const binOf = (hz: number) => Math.max(0, Math.min(K - 1, Math.round(hz / binHz)));
  const scale = 1 / (N * ((3 * N) / 8));

  // 2. Bruit de fond : minimums par blocs, puis plus petit bloc sur ±1,1 s.
  const B = Math.max(4, Math.round((BLOCK_S * rate) / H));
  const blocks = Math.ceil(frames / B);
  const blockLow = new Float32Array(blocks * K);
  const vals = new Float32Array(B);
  const smooth = (t: number, k: number) => {
    // Lissage 3 × 3 (temps et fréquence) avant de chercher les minimums.
    let sum = 0;
    let w = 0;
    for (let dt = -1; dt <= 1; dt++) {
      const tt = t + dt;
      if (tt < 0 || tt >= frames) continue;
      for (let dk = -1; dk <= 1; dk++) {
        const kk = k + dk;
        if (kk < 0 || kk >= K) continue;
        const c = (dt === 0 ? 2 : 1) * (dk === 0 ? 2 : 1);
        sum += c * P[tt * K + kk];
        w += c;
      }
    }
    return sum / w;
  };
  for (let b = 0; b < blocks; b++) {
    const t0 = b * B;
    const t1 = Math.min(frames, t0 + B);
    const count = t1 - t0;
    const keep = Math.max(1, Math.round(count * BLOCK_LOW));
    for (let k = 0; k < K; k++) {
      for (let t = t0; t < t1; t++) vals[t - t0] = smooth(t, k);
      const sorted = vals.subarray(0, count).sort();
      let sum = 0;
      for (let i = 0; i < keep; i++) sum += sorted[i];
      blockLow[b * K + k] = sum / keep;
    }
    await pause();
  }
  // Bruit habituel du clip : 25e centile des blocs ; bruit local : plus petit bloc voisin.
  const global = new Float64Array(K);
  const col = new Float32Array(blocks);
  for (let k = 0; k < K; k++) {
    for (let b = 0; b < blocks; b++) col[b] = blockLow[b * K + k];
    const sorted = col.slice().sort();
    global[k] = sorted[Math.min(blocks - 1, Math.floor(0.25 * (blocks - 1)))] * NOISE_BIAS;
  }
  const local = new Float32Array(blocks * K);
  const cap = 10 ** (LOCAL_ABOVE_GLOBAL / 10);
  for (let b = 0; b < blocks; b++) {
    for (let k = 0; k < K; k++) {
      let m = Infinity;
      for (let j = Math.max(0, b - BLOCK_SPAN); j <= Math.min(blocks - 1, b + BLOCK_SPAN); j++) m = Math.min(m, blockLow[j * K + k]);
      local[b * K + k] = Math.min(m * NOISE_BIAS, global[k] * cap);
    }
  }
  // Lissage en fréquence du bruit (5 cases).
  const tmpK = new Float64Array(K);
  for (let b = 0; b < blocks; b++) {
    const o = b * K;
    for (let k = 0; k < K; k++) {
      let s = 0;
      let w = 0;
      for (let d = -2; d <= 2; d++) {
        const kk = k + d;
        if (kk < 0 || kk >= K) continue;
        s += local[o + kk];
        w++;
      }
      tmpK[k] = s / w;
    }
    for (let k = 0; k < K; k++) local[o + k] = tmpK[k];
  }
  const lambda = new Float64Array(K);
  const noiseAt = (t: number) => {
    // Interpolation linéaire entre centres de blocs.
    const pos = (t + 0.5) / B - 0.5;
    const b0 = Math.max(0, Math.min(blocks - 1, Math.floor(pos)));
    const b1 = Math.min(blocks - 1, b0 + 1);
    const f = Math.max(0, Math.min(1, pos - b0));
    for (let k = 0; k < K; k++) lambda[k] = Math.max(1e-20, local[b0 * K + k] * (1 - f) + local[b1 * K + k] * f);
    return lambda;
  };

  // Niveaux : puissance moyenne d'un bruit de densité λ (fenêtre de Hann, Parseval).
  const totalPower = (spec: ArrayLike<number>, from = 0, to = K) => {
    let s = 0;
    for (let k = from; k < to; k++) s += (k === 0 || k === K - 1 ? 1 : 2) * spec[k];
    return s * scale;
  };
  const noiseDb = db(totalPower(global));

  const wind = await windEnvelope(mono, rate, frames, (t) => startOf(t) + N / 2, pause);

  // Gain plancher : jamais plus bas que l'intensité choisie, ni sous le plancher inaudible.
  const gMin = Math.max(10 ** (-MAX_REDUCTION[strength] / 20), Math.min(1, 10 ** ((FLOOR_DBFS - noiseDb) / 20)));

  // 3. Rapport voix / bruit a priori, dans les deux sens du temps, puis gain.
  const { gain2, gainDb } = lsaTable();
  const at = new Float64Array(3);
  const xiF = new Float32Array(frames * K);
  {
    const prev = new Float64Array(K);
    for (let t = 0; t < frames; t++) {
      const lam = noiseAt(t);
      const o = t * K;
      for (let k = 0; k < K; k++) {
        const gamma = Math.min(1e4, P[o + k] / lam[k]);
        const xi = Math.max(XI_MIN, t === 0 ? Math.max(gamma - 1, 0) : DD_ALPHA * prev[k] + (1 - DD_ALPHA) * Math.max(gamma - 1, 0));
        xiF[o + k] = xi;
        cell(Math.log(xi), gammaPos(gamma), at);
        prev[k] = lookup(gain2, at) * gamma;
      }
      if ((t & 255) === 0) await pause();
    }
  }
  // Gain en dB (dans xiF une fois lu) et probabilité de parole (dans P une fois lu).
  const G = xiF;
  const SPP = P;
  const gMinDb = 20 * Math.log10(gMin);
  {
    const prev = new Float64Array(K);
    const xiRow = new Float64Array(K);
    const gamRow = new Float64Array(K);
    const cum = new Float64Array(K + 1);
    const presence = (xiDb: number) => (xiDb <= Q_LOW ? 0 : xiDb >= Q_HIGH ? 1 : (xiDb - Q_LOW) / (Q_HIGH - Q_LOW));
    for (let t = frames - 1; t >= 0; t--) {
      const lam = noiseAt(t);
      const o = t * K;
      for (let k = 0; k < K; k++) {
        const gamma = Math.min(1e4, P[o + k] / lam[k]);
        const xiB = Math.max(XI_MIN, t === frames - 1 ? Math.max(gamma - 1, 0) : DD_ALPHA * prev[k] + (1 - DD_ALPHA) * Math.max(gamma - 1, 0));
        cell(Math.log(xiB), gammaPos(gamma), at);
        prev[k] = lookup(gain2, at) * gamma;
        // Le plus favorable à la voix des deux sens : débuts et fins de mots protégés.
        xiRow[k] = Math.max(xiB, G[o + k]);
        gamRow[k] = gamma;
      }
      cum[0] = 0;
      for (let k = 0; k < K; k++) cum[k + 1] = cum[k] + xiRow[k];
      const mean = (k: number, h: number) => {
        const lo = Math.max(0, k - h);
        const hi = Math.min(K, k + h + 1);
        return (cum[hi] - cum[lo]) / (hi - lo);
      };
      for (let k = 0; k < K; k++) {
        const xi = xiRow[k];
        const gamma = gamRow[k];
        // Absence de parole a priori : rapport faible ici ET sur toute la bande voisine.
        const q = Math.min(Q_MAX, 1 - presence(10 * Math.log10(mean(k, 1))) * presence(10 * Math.log10(mean(k, 15))));
        const v = (xi * gamma) / (1 + xi);
        const p = q <= 0 ? 1 : 1 / (1 + (q / (1 - q)) * (1 + xi) * Math.exp(-Math.min(v, 50)));
        cell(Math.log(xi), gammaPos(gamma), at);
        // Gain = G_H1^p · Gmin^(1-p), en dB.
        G[o + k] = Math.max(gMinDb, p * lookup(gainDb, at) + (1 - p) * gMinDb);
        SPP[o + k] = p;
      }
      if ((t & 255) === 0) await pause();
    }
  }

  // 4. Lissage là où il n'y a que du bruit (pas de « gazouillis »), précision gardée sur la voix.
  const Gs = new Float32Array(frames * K);
  {
    const widths = new Int32Array(K);
    for (let k = 0; k < K; k++) widths[k] = Math.max(1, Math.round(k * 0.05));
    const cumF = new Float64Array(K + 1);
    const rowT = new Float64Array(K);
    for (let t = 0; t < frames; t++) {
      // Moyenne sur ±2 tranches…
      rowT.fill(0);
      let n = 0;
      for (let dt = -2; dt <= 2; dt++) {
        const tt = t + dt;
        if (tt < 0 || tt >= frames) continue;
        const o = tt * K;
        for (let k = 0; k < K; k++) rowT[k] += G[o + k];
        n++;
      }
      // … puis sur une largeur proportionnelle à la fréquence (≈ bandes de l'oreille).
      cumF[0] = 0;
      for (let k = 0; k < K; k++) cumF[k + 1] = cumF[k] + rowT[k] / n;
      const o = t * K;
      for (let k = 0; k < K; k++) {
        const lo = Math.max(0, k - widths[k]);
        const hi = Math.min(K, k + widths[k] + 1);
        const s = (cumF[hi] - cumF[lo]) / (hi - lo);
        const p = SPP[o + k];
        Gs[o + k] = p * G[o + k] + (1 - p) * s;
      }
      if ((t & 255) === 0) await pause();
    }
  }
  // 5. Montée avant les mots et descente lente après : aucune syllabe ni fin de phrase coupée.
  {
    const attack = (ATTACK_DB_S * H) / rate;
    const release = (RELEASE_DB_S[strength] * H) / rate;
    for (let k = 0; k < K; k++) {
      for (let t = 1; t < frames; t++) {
        const o = t * K + k;
        Gs[o] = Math.max(Gs[o], Gs[o - K] - release);
      }
      for (let t = frames - 2; t >= 0; t--) {
        const o = t * K + k;
        Gs[o] = Math.max(Gs[o], Gs[o + K] - attack);
      }
    }
  }
  await pause();

  // 6. Grondement sous 60 Hz et vent (calculé plus haut) : appliqués aux graves seulement.
  const windTaper = new Float32Array(K);
  const rumble = new Float32Array(K);
  for (let k = 0; k < K; k++) {
    const hz = k * binHz;
    windTaper[k] = hz <= WIND_LOW ? 1 : hz >= WIND_HIGH ? 0 : 0.5 + 0.5 * Math.cos((Math.PI * (hz - WIND_LOW)) / (WIND_HIGH - WIND_LOW));
    rumble[k] = hz <= RUMBLE_LOW ? 1 : hz >= RUMBLE_HIGH ? 0 : 0.5 + 0.5 * Math.cos((Math.PI * (hz - RUMBLE_LOW)) / (RUMBLE_HIGH - RUMBLE_LOW));
  }

  // 7. Gain final (linéaire) de chaque case.
  const gainLin = Gs; // réutilisé : dB → linéaire
  let windFrames = 0;
  for (let t = 0; t < frames; t++) {
    const o = t * K;
    const w = wind[t] * WIND_DB[strength];
    if (wind[t] > 0.3) windFrames++;
    for (let k = 0; k < K; k++) {
      let gdb = Gs[o + k];
      if (rumble[k] > 0) gdb = Math.min(gdb, gdb * (1 - rumble[k]) + gMinDb * rumble[k]);
      if (w > 0 && windTaper[k] > 0) gdb -= w * windTaper[k];
      gainLin[o + k] = Math.exp(Math.max(-30, Math.min(0, gdb)) * 0.11512925464970229);
    }
    if ((t & 511) === 0) await pause();
  }

  // 8. Synthèse de chaque canal (même gain), addition des tranches qui se chevauchent. Énergie de
  // chaque tranche avant / après, pour le compte rendu.
  const out = work.map(() => new Float32Array(length));
  const norm = 1 / 1.5;
  const eIn = new Float64Array(frames);
  const eOut = new Float64Array(frames);
  for (let c = 0; c < channels; c++) {
    const src = work[c];
    const dst = out[c];
    for (let t = 0; t < frames; t++) {
      load(src, t);
      fft.forward(frameBuf, re, im);
      const o = t * K;
      let ein = 0;
      let eout = 0;
      for (let k = 0; k < K; k++) {
        const g = gainLin[o + k];
        const e = (k === 0 || k === K - 1 ? 1 : 2) * (re[k] * re[k] + im[k] * im[k]);
        ein += e;
        eout += e * g * g;
        re[k] *= g;
        im[k] *= g;
      }
      eIn[t] += ein / channels;
      eOut[t] += eout / channels;
      fft.inverse(re, im, frameBuf);
      const s = startOf(t);
      for (let i = 0; i < N; i++) {
        const j = s + i;
        if (j >= 0 && j < length) dst[j] += frameBuf[i] * win[i] * norm;
      }
      if ((t & 255) === 0) await pause();
    }
  }
  const speechFrom = binOf(300);
  const speechTo = binOf(4000);
  let speechIn = 0;
  let speechOut = 0;
  let speechFrames = 0;
  let noiseIn = 0;
  let noiseOut = 0;
  let noiseFrames = 0;
  let variable = 0;
  for (let t = 0; t < frames; t++) {
    const o = t * K;
    let p = 0;
    for (let k = speechFrom; k <= speechTo; k++) p += SPP[o + k];
    p /= speechTo - speechFrom + 1;
    if (p > 0.6) {
      speechIn += eIn[t];
      speechOut += eOut[t];
      speechFrames++;
    } else if (p < 0.15) {
      noiseIn += eIn[t];
      noiseOut += eOut[t];
      noiseFrames++;
      // Bruit variable : tranche sans parole bien au-dessus du bruit habituel.
      if (eIn[t] * scale > 4 * 10 ** (noiseDb / 10)) variable++;
    }
  }

  // Compte rendu.
  const speechLevel = speechFrames >= 20 ? db((speechIn * scale) / speechFrames) : null;
  const kinds: NoiseKind[] = [];
  const windShare = windFrames / frames;
  if (windShare > 0.01) kinds.push("wind");
  if (noiseFrames >= 20 && variable / noiseFrames > 0.15) kinds.push("variable");
  // Forme du bruit habituel : souffle (aigus aussi forts que les graves), fond (graves), ronflement.
  const density = (lo: number, hi: number) => totalPower(global, binOf(lo), binOf(hi) + 1) / Math.max(1, hi - lo);
  const loudEnough = noiseDb > -70 && (speechLevel === null || speechLevel - noiseDb < 45);
  if (loudEnough) {
    const nyq = rate / 2;
    const tilt = db(density(3000, Math.min(12000, nyq * 0.9))) - db(density(80, 600));
    kinds.push(tilt > -9 ? "hiss" : "steady");
    let humPeaks = 0;
    for (const base of [50, 60]) {
      let peaks = 0;
      for (let h = 1; h <= 4; h++) {
        const k = binOf(base * h);
        const around = (global[Math.max(0, k - 4)] + global[Math.min(K - 1, k + 4)]) / 2;
        if (global[k] > around * 10) peaks++;
      }
      humPeaks = Math.max(humPeaks, peaks);
    }
    if (humPeaks >= 2) kinds.push("hum");
  }
  if (clicks.length / (length / rate) > 0.05) kinds.push("clicks");

  const report: DenoiseReport = {
    noise: Math.round(noiseDb * 10) / 10,
    speech: speechLevel === null ? null : Math.round(speechLevel * 10) / 10,
    snr: speechLevel === null ? null : Math.round((speechLevel - noiseDb) * 10) / 10,
    kinds,
    reduction: noiseFrames >= 10 && noiseOut > 0 ? Math.round(Math.max(0, db(noiseIn) - db(noiseOut)) * 10) / 10 : 0,
    speechChange: speechFrames >= 10 && speechIn > 0 ? Math.round((db(speechOut) - db(speechIn)) * 10) / 10 : 0,
    clicks: clicks.length,
    windShare: Math.round(windShare * 1000) / 1000,
  };
  return { planes: out, report };
}
