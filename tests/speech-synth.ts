/**
 * Sons de synthèse pour les tests (pas de fichier audio dans le dépôt) : parole imitée (voyelles qui
 * changent, intonation, consonnes sifflantes), « euh » (voyelle tenue, hauteur stable), respiration
 * (souffle doux), bruit de fond et ronflement électrique. Tirages pseudo-aléatoires reproductibles.
 */

export const SR = 16000;

/** Générateur pseudo-aléatoire reproductible. */
export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export class Track {
  data: Float32Array;
  private rand: () => number;
  constructor(public seconds: number, seed = 7) {
    this.data = new Float32Array(Math.round(seconds * SR));
    this.rand = rng(seed);
  }

  private noise() {
    return this.rand() * 2 - 1;
  }

  /** Bruit de fond (souffle doux) et, au besoin, ronflement électrique à 50 Hz. */
  background(level = 0.002, hum = 0) {
    let b = 0;
    for (let i = 0; i < this.data.length; i++) {
      b = 0.97 * b + 0.03 * this.noise();
      this.data[i] += level * (this.noise() * 0.5 + b * 3) + hum * Math.sin((2 * Math.PI * 50 * i) / SR) + (hum / 2) * Math.sin((2 * Math.PI * 150 * i) / SR);
    }
    return this;
  }

  /**
   * Parole imitée de `start` à `end` : syllabes de ~0,18 s (voyelles différentes, intonation qui
   * bouge), avec une consonne sifflante entre certaines syllabes.
   */
  speech(start: number, end: number, f0 = 150, level = 0.25) {
    const a = Math.round(start * SR);
    const b = Math.round(end * SR);
    const vowels = [
      [1, 0.9, 0.2, 0.5, 0.1],
      [1, 0.3, 0.8, 0.2, 0.4],
      [0.6, 1, 0.4, 0.1, 0.6],
      [1, 0.5, 0.1, 0.7, 0.2],
    ];
    let phase = 0;
    for (let i = a; i < b && i < this.data.length; i++) {
      const t = (i - a) / SR;
      const syl = Math.floor(t / 0.18);
      const u = (t % 0.18) / 0.18;
      const env = Math.sin(Math.PI * Math.min(1, u * 1.15)) ** 0.6;
      const f = f0 * (1 + 0.12 * Math.sin(2 * Math.PI * 0.9 * t + syl) + 0.05 * Math.sin(2 * Math.PI * 4 * t));
      phase += f / SR;
      // Le timbre glisse d'une voyelle à la suivante pendant la syllabe (comme dans la vraie parole).
      const w0 = vowels[syl % vowels.length];
      const w1 = vowels[(syl + 1) % vowels.length];
      const g = u * u;
      let v = 0;
      for (let k = 1; k <= 12; k++) {
        const wk = w0[(k - 1) % w0.length] * (1 - g) + w1[(k * 3 - 1) % w1.length] * g;
        v += (wk * (1 + 0.6 * Math.sin(2 * Math.PI * (3 + k) * t))) / k * Math.sin(2 * Math.PI * k * phase);
      }
      // Consonne sifflante au début d'une syllabe sur trois.
      const fric = syl % 3 === 1 && u < 0.18 ? this.noise() * 0.35 * Math.sin((Math.PI * u) / 0.18) : 0;
      // Attaque et chute de la phrase (10 ms) : pas de départ sec.
      const edge = Math.min(1, (i - a) / (0.01 * SR), (b - i) / (0.01 * SR));
      this.data[i] += level * edge * (env * v * 0.5 + fric);
    }
    return this;
  }

  /** « Euh » : voyelle tenue, hauteur stable (qui descend à peine), timbre immobile. */
  filler(start: number, end: number, f0 = 140, level = 0.22) {
    const a = Math.round(start * SR);
    const b = Math.round(end * SR);
    let phase = 0;
    for (let i = a; i < b && i < this.data.length; i++) {
      const u = (i - a) / (b - a);
      const env = Math.min(1, u / 0.12, (1 - u) / 0.2);
      phase += (f0 * (1 - 0.05 * u)) / SR;
      let v = 0;
      for (let k = 1; k <= 12; k++) v += ([1, 0.7, 0.45, 0.3][(k - 1) % 4] / k) * Math.sin(2 * Math.PI * k * phase);
      this.data[i] += level * env * v * 0.5;
    }
    return this;
  }

  /** Respiration : souffle filtré, montée et descente douces. */
  breath(start: number, end: number, level = 0.02) {
    const a = Math.round(start * SR);
    const b = Math.round(end * SR);
    let lp = 0;
    let prev = 0;
    for (let i = a; i < b && i < this.data.length; i++) {
      const u = (i - a) / (b - a);
      const env = Math.sin(Math.PI * u) ** 1.5;
      const x = this.noise();
      lp = 0.6 * lp + 0.4 * x;
      const hp = lp - prev;
      prev = lp;
      this.data[i] += level * env * (hp * 2 + lp * 0.5);
    }
    return this;
  }
}

/** Niveau (dB) de [a, b) secondes. */
export function levelDb(x: Float32Array, a: number, b: number, sr = SR): number {
  let e = 0;
  const i0 = Math.max(0, Math.round(a * sr));
  const i1 = Math.min(x.length, Math.round(b * sr));
  for (let i = i0; i < i1; i++) e += x[i] * x[i];
  return 10 * Math.log10(e / Math.max(1, i1 - i0) + 1e-12);
}

/** Mots « façon transcription » d'un passage de parole : un mot toutes les ~0,3 s. */
export function wordsFor(start: number, end: number, texts: string[]): { text: string; start: number; end: number }[] {
  const n = texts.length;
  const step = (end - start) / n;
  return texts.map((text, i) => ({ text, start: start + i * step, end: start + (i + 1) * step - 0.02 }));
}
