/**
 * Volume harmonisé : mesure de la sonie d'un clip et gain à lui appliquer, dans le navigateur.
 *
 * Pourquoi : deux clips n'ont jamais le même volume (micro, distance, vidéo d'origine). Un clip trop
 * faible se fait zapper, un passage trop fort fait sursauter. TikTok, Reels et Shorts ramènent
 * eux-mêmes les vidéos trop fortes vers environ -14 LUFS, mais ne remontent pas les trop faibles.
 *
 * Moteur 1 (16 novembre 2026) :
 * 1. Mesure, pendant l'analyse du son du clip déjà faite pour les silences (même lecture du
 *    fichier : aucun décodage, aucun envoi, aucun appel d'IA en plus) : sonie pondérée K de chaque
 *    canal (ITU-R BS.1770), par blocs de 100 ms, et crêtes des échantillons (`LevelMeter`).
 * 2. Sonie de la VOIX : seuls les passages que l'analyse des silences reconnaît comme de la parole
 *    (lib/speech/acoustics.ts) comptent ; pauses, respirations et bruits ne faussent pas la mesure.
 *    Sans parole reconnue (musique, ambiance) : sonie intégrée BS.1770 classique (portes -70 / -10).
 * 3. Un gain FIXE pour tout le clip, pour atteindre -14 LUFS (`planGain`). Il est réduit si :
 *    - le bruit de fond passerait au-dessus de -45 LUFS (sans empêcher d'atteindre -20 LUFS) ;
 *    - le limiteur devrait écraser plus que les crêtes isolées de la voix ;
 *    - le clip est presque muet (rien n'est gonflé) ; jamais plus de +18 dB.
 *    Un gain fixe garde toute la dynamique : chuchotement, rire, respiration, emphase gardent leur
 *    écart avec le reste.
 * 4. Correction lente, seulement pour un passage NETTEMENT plus fort ou plus faible que le reste du
 *    clip (plus de 4 LU d'écart sur 3 s avec le niveau habituel de la voix : quelqu'un qui crie, un invité loin du micro) : l'écart en
 *    trop est réduit de moitié, au plus -6 / +3 dB, à 3 dB/s au plus. Mesurée sur la parole seule ;
 *    dans les pauses le gain ne bouge pas plus vite (le bruit de fond ne « pompe » pas).
 * 5. Limiteur à anticipation (lib/audio/limiter.ts) : aucune crête au-dessus de -1,5 dBFS, sans
 *    écrêtage ni distorsion.
 *
 * Instants : secondes de la vidéo source. Fonctions pures (tests/level.test.ts).
 */
import type { AudioAnalysis } from "../speech/acoustics";

/**
 * Version du calcul. La changer quand il s'améliore : les mesures d'une version précédente sont
 * refaites (le clip est joué et exporté sans normalisation en attendant).
 */
export const LEVEL_ENGINE = 1;
/** Sonie visée (LUFS) : celle des plateformes de vidéos courtes. */
export const TARGET_LUFS = -14;
/** Crête maximale des échantillons après limiteur (dBFS) ; ≈ -1 dBTP après encodage AAC. */
export const LIMIT_DB = -1.5;
/** Normalisation activée par défaut (décidé d'après la comparaison du 16/11/2026, bench/audio-level). */
export const NORMALIZE_DEFAULT = true;

/** Durée d'un bloc de mesure (s). */
export const BLOCK = 0.1;
/** Blocs par fenêtre « momentanée » de 400 ms (BS.1770). */
const MOMENTARY = 4;
const ABS_GATE = -70;
const REL_GATE = 10;

const MAX_BOOST = 18;
const MAX_CUT = 24;
/** Sonie en dessous de laquelle il n'y a rien à remonter (bruit de pièce, clip muet). */
const QUIET_LUFS = -50;
/** Bruit de fond à ne pas dépasser après gain (LUFS)… */
const NOISE_MAX = -38;
/** … sauf pour atteindre au moins cette sonie (un clip bruyant reste audible). */
const NOISE_REACH = -18;
/** Crêtes : le 95e centile des crêtes de la voix ne dépasse le plafond que de ceci (dB)… */
const PEAK95_EXCESS = 3;
/** … et la plus forte crête de ceci (dB). */
const PEAK_MAX_EXCESS = 8;
/** Parole minimale (s) pour mesurer la voix seule. */
const MIN_SPEECH = 3;

const RIDE_WINDOW = 3;
const RIDE_DEADBAND = 4;
const RIDE_RATIO = 0.5;
const RIDE_MAX_CUT = 6;
const RIDE_MAX_BOOST = 3;
/** Vitesse de variation maximale de la correction lente (dB/s). */
const RIDE_SLEW = 3;

const lufsOf = (power: number) => (power > 0 ? -0.691 + 10 * Math.log10(power) : -Infinity);
const round1 = (v: number) => Math.round(v * 10) / 10;

// ---------- Mesure (pendant la lecture du son) ----------

interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

/** Filtres de la pondération K (ITU-R BS.1770-4) pour une fréquence d'échantillonnage. */
export function kWeighting(rate: number): [Biquad, Biquad] {
  // 1. Plateau haut (+4 dB au-dessus d'≈ 1,7 kHz : effet de la tête).
  let f0 = 1681.974450955533;
  const G = 3.999843853973347;
  let Q = 0.7071752369554196;
  let K = Math.tan((Math.PI * f0) / rate);
  const Vh = 10 ** (G / 20);
  const Vb = Vh ** 0.4996667741545416;
  let a0 = 1 + K / Q + K * K;
  const shelf = {
    b0: (Vh + (Vb * K) / Q + K * K) / a0,
    b1: (2 * (K * K - Vh)) / a0,
    b2: (Vh - (Vb * K) / Q + K * K) / a0,
    a1: (2 * (K * K - 1)) / a0,
    a2: (1 - K / Q + K * K) / a0,
  };
  // 2. Passe-haut (≈ 38 Hz : les graves inaudibles ne comptent pas).
  f0 = 38.13547087602444;
  Q = 0.5003270373238773;
  K = Math.tan((Math.PI * f0) / rate);
  a0 = 1 + K / Q + K * K;
  const highPass = { b0: 1, b1: -2, b2: 1, a1: (2 * (K * K - 1)) / a0, a2: (1 - K / Q + K * K) / a0 };
  return [shelf, highPass];
}

/** Mesures brutes d'un passage, par blocs de 100 ms depuis `start`. */
export interface LevelBlocks {
  start: number;
  step: number;
  /** Puissance pondérée K de chaque bloc (somme des canaux, BS.1770). */
  power: Float64Array;
  /** Crête de chaque bloc (valeur absolue maximale, tous canaux, sans pondération). */
  peak: Float32Array;
  /** Échantillons mesurés dans chaque bloc (0 : pas de son). */
  count: Uint32Array;
  /** Nombre de canaux. */
  channels: number;
}

/**
 * Mesure en continu, au fil du décodage (lib/speech/clip-audio.ts). Le son lu avant `start` (marge
 * de l'analyse) sert à amorcer les filtres, sans compter.
 */
export class LevelMeter {
  readonly blocks: number;
  private rate = 0;
  private filters: [Biquad, Biquad] | null = null;
  private states: Float64Array[] = [];
  private sums: Float64Array[] = [];
  private counts: Uint32Array[] = [];
  private peaks: Float32Array;

  constructor(
    readonly start: number,
    readonly end: number,
  ) {
    this.blocks = Math.max(0, Math.ceil((end - start) / BLOCK - 1e-6));
    this.peaks = new Float32Array(this.blocks);
  }

  /** Échantillons d'un canal ; `time` : instant du premier (secondes de la source). */
  add(channel: number, time: number, data: Float32Array, n: number, rate: number): void {
    if (!this.filters || rate !== this.rate) {
      this.rate = rate;
      this.filters = kWeighting(rate);
      this.states = [];
    }
    const [s, h] = this.filters;
    const z = (this.states[channel] ??= new Float64Array(4));
    const sums = (this.sums[channel] ??= new Float64Array(this.blocks));
    const counts = (this.counts[channel] ??= new Uint32Array(this.blocks));
    const per = BLOCK * rate;
    const first = Math.round((time - this.start) * rate);
    let z0 = z[0];
    let z1 = z[1];
    let z2 = z[2];
    let z3 = z[3];
    for (let i = 0; i < n; i++) {
      const x = data[i];
      // Deux biquads en forme directe II transposée.
      const y = s.b0 * x + z0;
      z0 = s.b1 * x - s.a1 * y + z1;
      z1 = s.b2 * x - s.a2 * y;
      const w = h.b0 * y + z2;
      z2 = h.b1 * y - h.a1 * w + z3;
      z3 = h.b2 * y - h.a2 * w;
      const at = first + i;
      if (at < 0) continue;
      const b = Math.floor(at / per);
      if (b >= this.blocks) continue;
      sums[b] += w * w;
      counts[b]++;
      const a = x < 0 ? -x : x;
      if (a > this.peaks[b]) this.peaks[b] = a;
    }
    z[0] = z0;
    z[1] = z1;
    z[2] = z2;
    z[3] = z3;
  }

  result(): LevelBlocks {
    const power = new Float64Array(this.blocks);
    const count = new Uint32Array(this.blocks);
    for (let c = 0; c < this.sums.length; c++) {
      const sums = this.sums[c];
      const counts = this.counts[c];
      if (!sums) continue;
      for (let b = 0; b < this.blocks; b++) {
        if (!counts[b]) continue;
        power[b] += sums[b] / counts[b];
        count[b] = Math.max(count[b], counts[b]);
      }
    }
    return { start: this.start, step: BLOCK, power, peak: this.peaks, count, channels: this.sums.filter(Boolean).length };
  }
}

// ---------- Résumé enregistré avec le clip ----------

/** Mesure du son d'un clip, enregistrée avec lui (quelques nombres). */
export interface LevelMeasure {
  /** Version du calcul (LEVEL_ENGINE). */
  engine: number;
  /** Bornes mesurées (secondes de la source). */
  range: [number, number];
  /** Sonie mesurée (LUFS) ; null : pas de son exploitable. */
  lufs: number | null;
  /** Ce qui a été mesuré : la voix seule, ou tout le son (pas assez de parole reconnue). */
  basis: "speech" | "program";
  /** Bruit de fond (LUFS, pondéré K). */
  noise: number;
  /** Crêtes des échantillons (dBFS) : 95e centile des blocs utiles de 100 ms, et maximum. */
  peak95: number;
  peakMax: number;
  /** Plage de sonie (LU, à la manière de l'EBU Tech 3342) : la dynamique « lente » du clip. */
  lra: number;
  /**
   * Correction lente : points (instant source, dB) reliés en ligne droite, gardés tels quels avant
   * le premier et après le dernier. Vide : aucune.
   */
  ride: [number, number][];
}

/** Réglage enregistré avec le clip. */
export interface ClipLevel {
  /** Volume harmonisé à l'export (et dans l'aperçu du studio). */
  enabled: boolean;
  /** Mesure ; absente : pas encore faite (rien n'est appliqué en attendant). */
  measure?: LevelMeasure;
}

/** Part de chaque bloc reconnue comme parole par l'analyse des silences (0 à 1). */
function speechShare(analysis: AudioAnalysis | null, start: number, blocks: number, kinds: readonly string[]): Float32Array {
  const share = new Float32Array(blocks);
  if (!analysis) return share;
  for (const e of analysis.events) {
    if (!kinds.includes(e.kind)) continue;
    const from = Math.max(0, (e.start - start) / BLOCK);
    const to = Math.min(blocks, (e.end - start) / BLOCK);
    for (let b = Math.floor(from); b < to; b++) share[b] += Math.min(b + 1, to) - Math.max(b, from);
  }
  return share;
}

/** Sonie intégrée BS.1770 de fenêtres (puissances) : porte absolue puis porte relative. */
function gated(powers: readonly number[]): number | null {
  const abs = powers.filter((p) => lufsOf(p) > ABS_GATE);
  if (!abs.length) return null;
  const rel = lufsOf(abs.reduce((s, p) => s + p, 0) / abs.length) - REL_GATE;
  const kept = abs.filter((p) => lufsOf(p) > rel);
  return kept.length ? lufsOf(kept.reduce((s, p) => s + p, 0) / kept.length) : null;
}

function quantile(values: readonly number[], q: number): number {
  if (!values.length) return -Infinity;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1) + 1e-9)))];
}

/**
 * Résume les blocs mesurés : sonie (de la voix si possible), bruit, crêtes, plage de sonie et
 * correction lente. `analysis` : analyse des silences du même son (null : tout le son compte).
 */
export function summarizeLevel(blocks: LevelBlocks, analysis: AudioAnalysis | null, range: [number, number]): LevelMeasure {
  const { power, peak, count, start } = blocks;
  const n = power.length;
  const speech = speechShare(analysis, start, n, ["speech"]);

  // Fenêtres momentanées (400 ms, pas de 100 ms).
  const windows: { p: number; speech: number }[] = [];
  for (let j = 0; j + MOMENTARY <= n; j++) {
    let p = 0;
    let sp = 0;
    let filled = 0;
    for (let b = j; b < j + MOMENTARY; b++) {
      if (count[b]) filled++;
      p += power[b];
      sp += speech[b];
    }
    if (filled < MOMENTARY) continue;
    windows.push({ p: p / MOMENTARY, speech: sp / MOMENTARY });
  }
  const program = gated(windows.map((w) => w.p));
  const speechSeconds = speech.reduce((s, v) => s + v, 0) * BLOCK;
  const voiced = speechSeconds >= MIN_SPEECH ? gated(windows.filter((w) => w.speech >= 0.5).map((w) => w.p)) : null;
  const lufs = voiced ?? program;
  const basis = voiced !== null ? "speech" : "program";

  // Bruit de fond : d'après le rapport voix / bruit de l'analyse des silences (plancher de bruit
  // mesuré autour de chaque instant) ; sans analyse, les moments les plus calmes du clip.
  const noiseRaw =
    lufs !== null && analysis && Number.isFinite(analysis.snr) && analysis.snr > 0
      ? lufs - analysis.snr
      : quantile(windows.map((w) => lufsOf(w.p)), 0.1);
  const noise = Number.isFinite(noiseRaw) ? Math.max(-120, noiseRaw) : -120;

  // Crêtes des blocs utiles (au-dessus de la porte relative de la mesure).
  const useful = lufs === null ? -Infinity : lufs - REL_GATE;
  const usefulPeaks: number[] = [];
  let peakMax = 0;
  for (let b = 0; b < n; b++) {
    if (!count[b]) continue;
    peakMax = Math.max(peakMax, peak[b]);
    if (lufsOf(power[b]) > useful && (basis === "program" || speech[b] >= 0.5)) usefulPeaks.push(peak[b]);
  }
  const dbfs = (v: number) => (v > 0 ? 20 * Math.log10(v) : -120);
  const peak95 = usefulPeaks.length ? dbfs(quantile(usefulPeaks, 0.95)) : dbfs(peakMax);

  return {
    engine: LEVEL_ENGINE,
    range: [range[0], range[1]],
    lufs: lufs === null ? null : round1(lufs),
    basis,
    noise: round1(noise),
    peak95: round1(peak95),
    peakMax: round1(dbfs(peakMax)),
    lra: round1(loudnessRange(power, count)),
    // Presque muet : rien à corriger (ni gain, ni correction lente).
    ride: lufs === null || lufs < QUIET_LUFS ? [] : rideCurve(power, count, basis === "speech" ? speech : null, lufs, start),
  };
}

/** Plage de sonie : écart entre les 10e et 95e centiles de la sonie sur 3 s (portes -70 et -20). */
function loudnessRange(power: Float64Array, count: Uint32Array): number {
  const span = Math.round(3 / BLOCK);
  const st: number[] = [];
  for (let j = 0; j + span <= power.length; j += 1) {
    let p = 0;
    let ok = true;
    for (let b = j; b < j + span; b++) {
      if (!count[b]) ok = false;
      p += power[b];
    }
    if (ok) st.push(p / span);
  }
  const abs = st.filter((p) => lufsOf(p) > ABS_GATE);
  if (abs.length < 2) return 0;
  const rel = lufsOf(abs.reduce((s, p) => s + p, 0) / abs.length) - 20;
  const kept = abs.map(lufsOf).filter((l) => l > rel);
  return kept.length < 2 ? 0 : quantile(kept, 0.95) - quantile(kept, 0.1);
}

/**
 * Correction lente : sonie de la parole sur 3 s autour de chaque instant, comparée à celle du clip.
 * Seul l'écart au-delà de 4 LU du niveau habituel de la voix est corrigé (de moitié) ; la courbe,
 * lissée sur 1 s, varie de 3 dB/s au plus.
 */
function rideCurve(power: Float64Array, count: Uint32Array, speech: Float32Array | null, lufs: number, start: number): [number, number][] {
  const n = power.length;
  const half = Math.round(RIDE_WINDOW / BLOCK / 2);
  const gate = lufs - REL_GATE;
  const short = new Float64Array(n).fill(Number.NaN);
  for (let i = 0; i < n; i++) {
    let p = 0;
    let k = 0;
    for (let b = Math.max(0, i - half); b < Math.min(n, i + half); b++) {
      if (!count[b] || lufsOf(power[b]) <= gate) continue;
      if (speech && speech[b] < 0.5) continue;
      p += power[b];
      k++;
    }
    // Au moins 0,8 s de son utile dans la fenêtre, sinon l'instant suit ses voisins.
    if (k >= 8) short[i] = lufsOf(p / k);
  }
  // Référence : le niveau HABITUEL de la voix (médiane), pas la moyenne qu'un passage fort tire vers lui.
  const usual = quantile([...short].filter((v) => !Number.isNaN(v)), 0.5);
  const target = short.map((v) => {
    if (Number.isNaN(v)) return Number.NaN;
    const d = v - usual;
    if (d > RIDE_DEADBAND) return -Math.min(RIDE_MAX_CUT, (d - RIDE_DEADBAND) * RIDE_RATIO);
    if (d < -RIDE_DEADBAND) return Math.min(RIDE_MAX_BOOST, (-d - RIDE_DEADBAND) * RIDE_RATIO);
    return 0;
  });
  // Instants sans mesure : interpolés entre leurs voisins (tenus aux extrémités).
  const known: number[] = [];
  for (let i = 0; i < n; i++) if (!Number.isNaN(target[i])) known.push(i);
  if (!known.length) return [];
  const curve = new Float64Array(n);
  for (let i = 0, k = 0; i < n; i++) {
    while (k + 1 < known.length && known[k + 1] <= i) k++;
    const a = known[k];
    const b = known[Math.min(k + 1, known.length - 1)];
    curve[i] = i <= a || a === b ? target[a] : i >= b ? target[b] : target[a] + ((target[b] - target[a]) * (i - a)) / (b - a);
  }
  // Lissée sur 1 s (pas de petites oscillations), puis vitesse limitée dans les deux sens (la
  // correction commence avant un passage fort).
  const smooth = Math.round(0.5 / BLOCK);
  const raw = curve.slice();
  for (let i = 0; i < n; i++) {
    let sum = 0;
    let k = 0;
    for (let j = Math.max(0, i - smooth); j <= Math.min(n - 1, i + smooth); j++, k++) sum += raw[j];
    curve[i] = sum / k;
  }
  const slew = RIDE_SLEW * BLOCK;
  for (let i = 1; i < n; i++) curve[i] = Math.min(curve[i - 1] + slew, Math.max(curve[i - 1] - slew, curve[i]));
  for (let i = n - 2; i >= 0; i--) curve[i] = Math.min(curve[i + 1] + slew, Math.max(curve[i + 1] - slew, curve[i]));
  if (curve.every((v) => Math.abs(v) < 0.25)) return [];
  // Points utiles seulement (ligne brisée à 0,2 dB près).
  const pts: [number, number][] = [];
  const time = (i: number) => Math.round((start + (i + 0.5) * BLOCK) * 100) / 100;
  simplify(curve, 0, n - 1, 0.2, pts, time);
  pts.push([time(n - 1), round1(curve[n - 1])]);
  return pts;
}

/** Ligne brisée de `values` entre `a` et `b` (Douglas-Peucker) ; ajoute les points de a (inclus) à b (exclu). */
function simplify(values: Float64Array, a: number, b: number, tolerance: number, out: [number, number][], time: (i: number) => number) {
  let worst = -1;
  let far = tolerance;
  for (let i = a + 1; i < b; i++) {
    const line = values[a] + ((values[b] - values[a]) * (i - a)) / (b - a);
    const d = Math.abs(values[i] - line);
    if (d > far) {
      far = d;
      worst = i;
    }
  }
  if (worst < 0) {
    out.push([time(a), round1(values[a])]);
    return;
  }
  simplify(values, a, worst, tolerance, out, time);
  simplify(values, worst, b, tolerance, out, time);
}

/** Mesure d'un clip dont le son n'a pas pu être lu : rien n'est appliqué (son d'origine). */
export function unreadableLevel(range: [number, number]): LevelMeasure {
  return { engine: LEVEL_ENGINE, range: [range[0], range[1]], lufs: null, basis: "program", noise: -120, peak95: -120, peakMax: -120, lra: 0, ride: [] };
}

// ---------- Gain à appliquer ----------

export interface GainPlan {
  /** Gain fixe de tout le clip (dB). */
  gain: number;
  /** Ce qui a empêché d'atteindre exactement la cible (null : rien). */
  limitedBy: null | "quiet" | "noise" | "peaks" | "max";
  /** Sonie prévue après traitement (LUFS) ; null si inconnue. */
  result: number | null;
}

/** Gain fixe pour amener le clip à -14 LUFS, sans gonfler le bruit ni écraser la voix. */
export function planGain(m: LevelMeasure): GainPlan {
  if (m.lufs === null || m.lufs < QUIET_LUFS) return { gain: 0, limitedBy: "quiet", result: m.lufs };
  const wanted = TARGET_LUFS - m.lufs;
  if (wanted <= 0) {
    const gain = round1(Math.max(-MAX_CUT, wanted));
    return { gain, limitedBy: gain > wanted + 0.05 ? "max" : null, result: round1(m.lufs + gain) };
  }
  let gain = wanted;
  let limitedBy: GainPlan["limitedBy"] = null;
  const cap = (value: number, why: NonNullable<GainPlan["limitedBy"]>) => {
    if (value < gain - 0.05) {
      gain = Math.max(0, value);
      limitedBy = why;
    }
  };
  cap(MAX_BOOST, "max");
  // Le bruit de fond ne doit pas devenir gênant, mais un clip bruyant doit rester audible.
  cap(Math.max(NOISE_MAX - m.noise, NOISE_REACH - m.lufs), "noise");
  // Le limiteur ne doit retenir que les crêtes isolées.
  cap(Math.min(LIMIT_DB + PEAK95_EXCESS - m.peak95, LIMIT_DB + PEAK_MAX_EXCESS - m.peakMax), "peaks");
  gain = round1(gain);
  return { gain, limitedBy, result: round1(m.lufs + gain) };
}

/** Correction lente à l'instant `t` (dB). */
export function rideAt(ride: readonly [number, number][], t: number): number {
  if (!ride.length) return 0;
  if (t <= ride[0][0]) return ride[0][1];
  const last = ride[ride.length - 1];
  if (t >= last[0]) return last[1];
  let lo = 0;
  let hi = ride.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (ride[mid][0] <= t) lo = mid;
    else hi = mid;
  }
  const [t0, g0] = ride[lo];
  const [t1, g1] = ride[hi];
  return g0 + ((g1 - g0) * (t - t0)) / (t1 - t0);
}

/** Gain total (dB) à l'instant `t` : gain fixe + correction lente. */
export const levelGainAt = (m: LevelMeasure, plan: GainPlan, t: number) => plan.gain + rideAt(m.ride, t);

// ---------- Règles du clip ----------

/** La normalisation est-elle demandée pour ce clip ? (anciens clips sans réglage : valeur par défaut) */
export const levelEnabled = (clip: { level?: ClipLevel }) => clip.level?.enabled ?? NORMALIZE_DEFAULT;

/** La mesure du clip est-elle à (re)faire ? (jamais faite, ancienne version, bornes changées) */
export function needsLevel(clip: { start: number; end: number; level?: ClipLevel }): boolean {
  if (!levelEnabled(clip)) return false;
  const m = clip.level?.measure;
  if (!m || m.engine !== LEVEL_ENGINE) return true;
  return Math.abs(m.range[0] - clip.start) > 0.02 || Math.abs(m.range[1] - clip.end) > 0.02;
}

/** Mesure en vigueur (activée, à jour) ; sinon null : le son est rendu tel quel. */
export function activeLevel(clip: { start: number; end: number; level?: ClipLevel }): { measure: LevelMeasure; plan: GainPlan } | null {
  if (!levelEnabled(clip) || needsLevel(clip)) return null;
  const measure = clip.level!.measure!;
  const plan = planGain(measure);
  // Presque muet : le son est rendu tel quel.
  if (plan.limitedBy === "quiet") return null;
  return { measure, plan };
}
