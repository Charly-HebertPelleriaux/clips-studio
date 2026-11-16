/**
 * Limiteur à anticipation (« look-ahead ») du volume harmonisé (lib/audio/level.ts).
 *
 * Rôle : après le gain, aucune crête ne doit dépasser le plafond (-1,5 dBFS), sans écrêtage (qui
 * distord) ni compression de toute la voix. Il ne touche que les rares crêtes trop fortes :
 * - il « voit » 5 ms à l'avance : le gain descend en douceur AVANT la crête (pas de clic) ;
 * - il remonte lentement ensuite (constante de 100 ms) : pas d'effet de pompage audible ;
 * - le même gain pour tous les canaux : l'image stéréo ne bouge pas.
 *
 * Garantie (vérifiée par tests/level.test.ts) : |sortie| ≤ plafond pour chaque échantillon.
 * Construction : minimum glissant du gain nécessaire sur 5 ms à venir, retour lent, puis moyenne
 * sur 5 ms : chaque valeur moyennée est déjà sous le gain nécessaire de l'échantillon courant.
 *
 * Le son sort avec 5 ms de retard ; `createTimedLimiter` garde l'instant exact de chaque
 * échantillon (image et son restent synchrones à l'export). Fonctions pures, sans navigateur.
 */
import { LIMIT_DB } from "./level";

/** Anticipation (s). */
export const LOOKAHEAD = 0.005;
/** Retour après une crête : constante de temps (s). */
export const RELEASE = 0.06;

export interface LimiterStats {
  /** Échantillons dont le gain a été réduit (même un peu). */
  limited: number;
  /** Échantillons réduits de plus de 1 dB. */
  heavy: number;
  total: number;
  /** Plus forte réduction (dB, positive). */
  maxReduction: number;
}

export interface Limiter {
  /** Son à limiter (un tableau par canal) ; renvoie le son limité, retardé de `latency` échantillons. */
  push(planes: readonly Float32Array[]): Float32Array[];
  /** Fin du son : rend les derniers échantillons. */
  flush(): Float32Array[];
  readonly latency: number;
  stats(): LimiterStats;
}

export function createLimiter(rate: number, channels: number, ceilingDb = LIMIT_DB): Limiter {
  const ceiling = 10 ** (ceilingDb / 20);
  const L = Math.max(1, Math.round(LOOKAHEAD * rate));
  const alpha = 1 - Math.exp(-1 / (RELEASE * rate));
  const size = L + 1;
  const delay = Array.from({ length: channels }, () => new Float32Array(size));
  // File monotone (minimum glissant) : indices et valeurs, en anneau.
  const cap = L + 2;
  const qIdx = new Float64Array(cap);
  const qVal = new Float64Array(cap);
  let qHead = 0;
  let qLen = 0;
  // Gains après retour lent, sur les L derniers échantillons (moyenne glissante).
  const box = new Float64Array(L);
  let boxPos = 0;
  let boxSum = 0;
  let primed = false;
  let env = 1;
  let total = 0;
  const stats: LimiterStats = { limited: 0, heavy: 0, total: 0, maxReduction: 0 };

  /** Un échantillon d'entrée (ou un échantillon muet de fin) ; écrit la sortie retardée dans out[k]. */
  const step = (input: readonly Float32Array[] | null, i: number, out: Float32Array[], k: number): boolean => {
    const g = total++;
    let peak = 0;
    for (let c = 0; c < channels; c++) {
      const x = input ? input[c][i] : 0;
      delay[c][g % size] = x;
      const a = x < 0 ? -x : x;
      if (a > peak) peak = a;
    }
    const r = peak > ceiling ? ceiling / peak : 1;
    while (qLen && qVal[(qHead + qLen - 1) % cap] >= r) qLen--;
    qIdx[(qHead + qLen) % cap] = g;
    qVal[(qHead + qLen) % cap] = r;
    qLen++;
    const m = g - L;
    if (m < 0) return false;
    while (qIdx[qHead] < m) {
      qHead = (qHead + 1) % cap;
      qLen--;
    }
    const t = qVal[qHead];
    env = t < env ? t : env + (t - env) * alpha;
    if (!primed) {
      // Avant le début : comme le premier gain (qui couvre déjà les L premiers échantillons).
      box.fill(env);
      boxSum = env * L;
      primed = true;
    }
    boxSum += env - box[boxPos];
    box[boxPos] = env;
    boxPos = (boxPos + 1) % L;
    if (boxPos === 0) boxSum = box.reduce((s, v) => s + v, 0); // pas de dérive d'arrondi
    const gain = Math.min(1, boxSum / L);
    stats.total++;
    if (gain < 0.9999) {
      stats.limited++;
      if (gain < 0.8913) stats.heavy++;
      stats.maxReduction = Math.max(stats.maxReduction, -20 * Math.log10(gain));
    }
    for (let c = 0; c < channels; c++) {
      const y = delay[c][m % size] * gain;
      out[c][k] = y > ceiling ? ceiling : y < -ceiling ? -ceiling : y;
    }
    return true;
  };

  return {
    latency: L,
    push(planes) {
      const n = planes[0]?.length ?? 0;
      const out = Array.from({ length: channels }, () => new Float32Array(n));
      let k = 0;
      for (let i = 0; i < n; i++) if (step(planes, i, out, k)) k++;
      return k === n ? out : out.map((p) => p.slice(0, k));
    },
    flush() {
      const pending = Math.min(L, total);
      const out = Array.from({ length: channels }, () => new Float32Array(pending));
      let k = 0;
      for (let i = 0; i < L && k < pending; i++) if (step(null, 0, out, k)) k++;
      return out;
    },
    stats: () => ({ ...stats }),
  };
}

export interface TimedChunk {
  /** Instant du premier échantillon (secondes). */
  time: number;
  planes: Float32Array[];
}

/**
 * Limiteur pour un son qui arrive en morceaux datés : chaque morceau rendu porte l'instant exact de
 * son premier échantillon (les morceaux rendus suivent le découpage des morceaux reçus).
 */
export function createTimedLimiter(rate: number, channels: number, ceilingDb = LIMIT_DB) {
  const limiter = createLimiter(rate, channels, ceilingDb);
  const queue: { time: number; length: number; used: number }[] = [];
  const split = (planes: Float32Array[]): TimedChunk[] => {
    const out: TimedChunk[] = [];
    let at = 0;
    const n = planes[0]?.length ?? 0;
    while (at < n && queue.length) {
      const head = queue[0];
      const take = Math.min(n - at, head.length - head.used);
      out.push({ time: head.time + head.used / rate, planes: planes.map((p) => p.subarray(at, at + take)) });
      head.used += take;
      at += take;
      if (head.used >= head.length) queue.shift();
    }
    return out;
  };
  return {
    latency: limiter.latency,
    push(time: number, planes: Float32Array[]): TimedChunk[] {
      const n = planes[0]?.length ?? 0;
      if (!n) return [];
      queue.push({ time, length: n, used: 0 });
      return split(limiter.push(planes));
    },
    flush(): TimedChunk[] {
      return split(limiter.flush());
    },
    stats: limiter.stats,
  };
}

/** Multiplie un morceau par un gain qui passe de `from` à `to` (linéaires) d'un bout à l'autre. */
export function applyGain(planes: Float32Array[], from: number, to: number): void {
  const n = planes[0]?.length ?? 0;
  if (!n) return;
  const slope = n > 1 ? (to - from) / n : 0;
  for (const p of planes) {
    if (slope === 0) {
      if (from !== 1) for (let i = 0; i < n; i++) p[i] *= from;
    } else {
      for (let i = 0; i < n; i++) p[i] *= from + slope * i;
    }
  }
}
