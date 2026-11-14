/**
 * Analyse acoustique d'un passage de parole : où la personne parle, où elle se tait, où elle
 * respire, et quels sons ressemblent à une hésitation (« euh » : voyelle tenue, voix stable).
 *
 * Tout est relatif à l'enregistrement lui-même (seuils adaptatifs) :
 * - plancher de bruit mesuré localement (bruit de fond, souffle, ventilation…), qui peut varier ;
 * - niveau habituel de la voix ;
 * - seuils de parole placés entre les deux, selon le rapport signal/bruit.
 * Une consonne faible (« s », « f », « ch ») compte comme de la parole grâce à la bande des
 * sifflantes, et tout son voisé (voix, rire, musique) est protégé.
 *
 * Fonctions pures (tests/speech.test.ts).
 */
import { BANDS, median, percentile, type Frames } from "./dsp";

/** Morceau de son repéré entre deux silences. */
export interface SoundEvent {
  /** Indices de trames [from, to). */
  from: number;
  to: number;
  start: number;
  end: number;
  /**
   * speech : parole (ou son voisé : rire, musique) — toujours gardée ;
   * breath : respiration ; click : petit bruit isolé (bouche, choc) ; noise : autre bruit gardé.
   */
  kind: "speech" | "breath" | "click" | "noise";
  /** Niveau le plus fort (dB). */
  peakDb: number;
  /** Niveau du début (400 premières ms) : une phrase lancée plus fort que d'habitude se repère ici. */
  onsetDb: number;
  /** Part des trames voisées. */
  voiced: number;
  /** Hauteur médiane de la voix (Hz), 0 si non voisé. */
  f0: number;
  /** Ressemblance avec une hésitation sonore (« euh », « hmm ») : 0 à 1. */
  filler: number;
}

export interface AudioAnalysis {
  frames: Frames;
  /** Plancher de bruit, trame par trame (dB). */
  floor: Float32Array;
  /** Plancher de la bande des sifflantes (dB). */
  hissFloor: Float32Array;
  /** Niveau habituel de la voix (dB). */
  voiceDb: number;
  /** Rapport voix / bruit (dB). */
  snr: number;
  /** Trame « calme » : ni parole, ni respiration, ni bruit notable (bord de coupe possible). */
  quiet: Uint8Array;
  events: SoundEvent[];
  /** Variation habituelle du spectre pendant la parole (sert à reconnaître une voyelle tenue). */
  speechFlux: number;
  /** Hauteur habituelle de la voix (Hz), 0 si inconnue. */
  voiceF0: number;
}

const VOICED = 0.55;

/** Trame voisée : la voix (ou un son tonal) vibre à une hauteur nette ; un souffle filtré ne compte pas. */
export const isVoiced = (f: Frames, k: number) => f.voicing[k] >= VOICED && f.f0[k] > 0 && f.flatness[k] < 0.3;

/** Quantile glissant (fenêtre de ±`radius` trames), calculé toutes les `step` trames puis interpolé. */
function slidingPercentile(values: Float32Array, radius: number, q: number, step = 20): Float32Array {
  const n = values.length;
  const out = new Float32Array(n);
  if (!n) return out;
  const anchors: number[] = [];
  const levels: number[] = [];
  for (let c = 0; c < n; c += step) {
    const from = Math.max(0, c - radius);
    const to = Math.min(n, c + radius + 1);
    anchors.push(c);
    levels.push(percentile(values.subarray(from, to), q));
  }
  if (anchors[anchors.length - 1] !== n - 1) {
    anchors.push(n - 1);
    levels.push(levels[levels.length - 1]);
  }
  let j = 0;
  for (let k = 0; k < n; k++) {
    while (j < anchors.length - 2 && anchors[j + 1] < k) j++;
    const a = anchors[j];
    const b = anchors[j + 1] ?? a;
    const p = b > a ? (k - a) / (b - a) : 0;
    out[k] = levels[j] + (levels[j + 1] ?? levels[j]) * p - levels[j] * p;
  }
  return out;
}

/** Écart-type des valeurs autour d'une droite (stabilité de la hauteur d'un « euh »). */
function detrendedSpread(values: number[]): { spread: number; slope: number } {
  const n = values.length;
  if (n < 3) return { spread: 99, slope: 0 };
  const mx = (n - 1) / 2;
  const my = values.reduce((s, v) => s + v, 0) / n;
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < n; i++) {
    sxy += (i - mx) * (values[i] - my);
    sxx += (i - mx) * (i - mx);
  }
  const slope = sxx ? sxy / sxx : 0;
  let ss = 0;
  for (let i = 0; i < n; i++) {
    const r = values[i] - (my + slope * (i - mx));
    ss += r * r;
  }
  return { spread: Math.sqrt(ss / n), slope };
}

/**
 * Analyse les trames d'un passage. Les trames voisées fortes définissent la voix ; le plancher
 * de bruit est le niveau des moments les plus calmes autour de chaque instant (4 s).
 */
export function analyzeFrames(frames: Frames): AudioAnalysis {
  const { db, bands, count } = frames;
  const hiss = bands[BANDS.length - 1];
  // Plancher local (bruit qui varie), jamais au-dessus du calme général du passage.
  const globalCalm = percentile(db, 0.2);
  const floor = slidingPercentile(db, 200, 0.06);
  const hissFloor = slidingPercentile(hiss, 200, 0.06);
  const hissCalm = percentile(hiss, 0.2);
  for (let k = 0; k < count; k++) {
    floor[k] = Math.min(floor[k], globalCalm);
    hissFloor[k] = Math.min(hissFloor[k], hissCalm);
  }

  // Voix : trames voisées nettement au-dessus du bruit.
  const voicedLevels: number[] = [];
  const voicedF0: number[] = [];
  for (let k = 0; k < count; k++) {
    if (isVoiced(frames, k) && db[k] > floor[k] + 10) {
      voicedLevels.push(db[k]);
      if (frames.f0[k] > 0) voicedF0.push(frames.f0[k]);
    }
  }
  const voiceDb = voicedLevels.length >= 10 ? percentile(voicedLevels, 0.6) : percentile(db, 0.9);
  const floorRef = median(floor);
  const snr = Math.max(0, voiceDb - floorRef);
  const voiceF0 = voicedF0.length >= 10 ? median(voicedF0) : 0;

  // Activité : au-dessus du bruit (marge selon le rapport signal/bruit) ou sifflante nette.
  const margin = Math.max(4.5, Math.min(10, 0.25 * snr));
  const hissMargin = Math.max(6, Math.min(12, 0.3 * snr));
  const active = new Uint8Array(count);
  for (let k = 0; k < count; k++) {
    const loud = db[k] > floor[k] + margin;
    const hissy = hiss[k] > hissFloor[k] + hissMargin && db[k] > floor[k] + 2;
    const voiced = isVoiced(frames, k) && db[k] > floor[k] + 3;
    active[k] = loud || hissy || voiced ? 1 : 0;
  }
  // Trous de 30 ms ou moins comblés (consonnes, occlusions).
  for (let k = 0; k < count; ) {
    if (active[k]) {
      k++;
      continue;
    }
    let j = k;
    while (j < count && !active[j]) j++;
    if (k > 0 && j < count && j - k <= 3) for (let i = k; i < j; i++) active[i] = 1;
    k = j;
  }

  // Évènements : suites de trames actives.
  const raw: { from: number; to: number }[] = [];
  for (let k = 0; k < count; ) {
    if (!active[k]) {
      k++;
      continue;
    }
    let j = k;
    while (j < count && active[j]) j++;
    raw.push({ from: k, to: j });
    k = j;
  }

  const speechFluxValues: number[] = [];
  for (let k = 1; k < count; k++) if (isVoiced(frames, k) && db[k] > floor[k] + 10) speechFluxValues.push(frames.flux[k]);
  const speechFlux = speechFluxValues.length >= 10 ? median(speechFluxValues) : 3;

  const time = (k: number) => frames.t0 + k * frames.hop;
  const events: SoundEvent[] = raw.map(({ from, to }) => {
    let peak = -Infinity;
    let voicedCount = 0;
    let flat = 0;
    const f0s: number[] = [];
    for (let k = from; k < to; k++) {
      peak = Math.max(peak, db[k]);
      if (isVoiced(frames, k)) {
        voicedCount++;
        f0s.push(frames.f0[k]);
      }
      flat += frames.flatness[k];
    }
    const length = to - from;
    const voiced = voicedCount / length;
    flat /= length;
    const duration = length * frames.hop;
    let kind: SoundEvent["kind"] = "speech";
    // Non voisé (moins de 15 % de trames voisées : un souffle peut en compter quelques-unes).
    if (voicedCount < Math.max(3, Math.min(6, 0.15 * length)) && peak < voiceDb - 6) {
      const local = floor[Math.min(count - 1, (from + to) >> 1)];
      if (duration >= 0.1 && duration <= 1.1 && flat >= 0.2 && peak >= local + 8) kind = "breath";
      // Petit bruit discret (bouche, frottement, ambiance) : fait partie du « silence ».
      else if (duration < 0.08 || (peak < voiceDb - 18 && duration <= 1.2)) kind = "click";
      else kind = "noise";
    }
    const head = Array.from(db.subarray(from, Math.min(to, from + 40)));
    return {
      from,
      to,
      start: time(from),
      end: time(to),
      kind,
      peakDb: peak,
      onsetDb: percentile(head, 0.9),
      voiced,
      f0: f0s.length ? median(f0s) : 0,
      filler: 0,
    };
  });

  // Un bruit bref proche de la parole en fait partie : explosion d'un « p », « t » ou « k » (jusqu'à
  // 80 ms avant le mot, 150 ms après sa voyelle), souffle ou sifflante collés au mot (40 ms).
  // Une vraie respiration, elle, est séparée des mots.
  // (Distances mesurées à la parole d'origine : un bruit rattaché n'en rattache pas un autre.)
  const speaking = events.filter((e) => e.kind === "speech").map((e) => [e.start, e.end] as const);
  for (const e of events) {
    if (e.kind === "speech") continue;
    const brief = e.end - e.start < 0.08;
    let after = Infinity;
    let before = Infinity;
    for (const [s, en] of speaking) {
      if (en <= e.start + 1e-9) after = Math.min(after, e.start - en);
      if (s >= e.end - 1e-9) before = Math.min(before, s - e.end);
    }
    if (after <= (brief ? 0.15 : 0.04) + 1e-6 || before <= (brief ? 0.08 : 0.04) + 1e-6) e.kind = "speech";
  }

  // Bords de la parole retrouvés avec un seuil plus bas (attaques et fins de mots faibles :
  // consonnes, souffle de fin de phrase) : jusqu'à 100 ms avant et 150 ms après.
  // Seuil bas juste au-dessus des variations normales du bruit de fond (mesurées dans les moments
  // sans activité) : une ambiance qui fluctue ne doit pas passer pour la fin d'un mot.
  const calmDb: number[] = [];
  const calmHiss: number[] = [];
  for (let k = 0; k < count; k++) {
    if (active[k]) continue;
    calmDb.push(db[k] - floor[k]);
    calmHiss.push(hiss[k] - hissFloor[k]);
  }
  const low = Math.min(margin - 1, Math.max(2.5, (calmDb.length > 20 ? percentile(calmDb, 0.9) : 0) + 1.5));
  const lowHiss = Math.min(hissMargin - 1, Math.max(3, (calmHiss.length > 20 ? percentile(calmHiss, 0.9) : 0) + 2));
  const faint = (k: number) => db[k] > floor[k] + low || hiss[k] > hissFloor[k] + lowHiss;
  // Respirations et autres sons gardés : leurs bords faibles aussi (une respiration n'est jamais
  // coupée en deux, même dans sa partie la plus douce).
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.kind === "click") continue;
    const prevEnd = i > 0 ? events[i - 1].to : 0;
    const nextStart = i + 1 < events.length ? events[i + 1].from : count;
    const back = e.kind === "speech" ? 10 : 12;
    const ahead = e.kind === "speech" ? 15 : 12;
    let from = e.from;
    while (from > prevEnd && e.from - from < back && faint(from - 1)) from--;
    let to = e.to;
    while (to < nextStart && to - e.to < ahead && faint(to)) to++;
    e.from = from;
    e.to = to;
    e.start = time(from);
    e.end = time(to);
  }
  for (let k = 0; k < count; k++) active[k] = 0;
  for (const e of events) for (let k = e.from; k < e.to; k++) active[k] = 1;

  for (const e of events) if (e.kind === "speech") e.filler = fillerLikeness(frames, e, speechFlux);

  // Calme : ni activité, ni à moins de 10 ms d'une activité.
  const quiet = new Uint8Array(count);
  for (let k = 0; k < count; k++) quiet[k] = active[k] || (k > 0 && active[k - 1]) || (k + 1 < count && active[k + 1]) ? 0 : 1;

  return { frames, floor, hissFloor, voiceDb, snr, quiet, events, speechFlux, voiceF0 };
}

/**
 * Ressemblance avec une hésitation sonore (« euh », « heu », « hmm ») : une seule syllabe voisée,
 * tenue, à hauteur stable (ou qui descend doucement), au spectre presque immobile, sans sifflante.
 * 0 : rien à voir ; 1 : hésitation typique. Un mot normal change de timbre en permanence.
 */
export function fillerLikeness(frames: Frames, e: Pick<SoundEvent, "from" | "to">, speechFlux: number): number {
  // Partie forte et voisée du son (un petit bruit collé avant ou après ne compte pas).
  let peak = -Infinity;
  for (let k = e.from; k < e.to; k++) peak = Math.max(peak, frames.db[k]);
  let first = -1;
  let last = -1;
  for (let k = e.from; k < e.to; k++) {
    if (frames.db[k] >= peak - 15 && isVoiced(frames, k)) {
      if (first < 0) first = k;
      last = k + 1;
    }
  }
  if (first < 0) return 0;
  // En dehors de cette partie, rien de fort (sinon c'est une autre syllabe collée).
  for (let k = e.from; k < e.to; k++) if ((k < first || k >= last) && frames.db[k] >= peak - 12) return 0;
  const duration = (last - first) * frames.hop;
  if (duration < 0.16 || duration > 1.6) return 0;
  // Cœur du son : sans les 30 ms d'attaque et de chute.
  const from = first + 3;
  const to = last - 3;
  if (to - from < 8) return 0;
  const semis: number[] = [];
  let voicedCount = 0;
  let fluxSum = 0;
  let hissy = 0;
  for (let k = from; k < to; k++) {
    if (isVoiced(frames, k)) {
      voicedCount++;
      semis.push(12 * Math.log2(frames.f0[k] / 100));
    }
    fluxSum += frames.flux[k];
    if (frames.bands[3][k] > frames.bands[1][k] - 6) hissy++;
  }
  const n = to - from;
  if (voicedCount / n < 0.8 || hissy / n > 0.05) return 0;
  // Une seule syllabe : pas de creux de plus de 8 dB entre deux parties fortes (l'attaque et la
  // chute du son ne comptent pas).
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  for (let i = 0, m = -Infinity; i < n; i++) left[i] = m = Math.max(m, frames.db[from + i]);
  for (let i = n - 1, m = -Infinity; i >= 0; i--) right[i] = m = Math.max(m, frames.db[from + i]);
  let dips = 0;
  for (let i = 0; i < n; i++) if (Math.min(left[i], right[i]) - frames.db[from + i] > 8) dips++;
  if (dips > 2) return 0;
  const { spread, slope } = detrendedSpread(semis);
  const slopePerSecond = slope / frames.hop;
  const flux = fluxSum / n;
  // Notes : hauteur stable, pente douce, spectre immobile (par rapport à la parole de la personne).
  const pitch = Math.max(0, 1 - Math.max(0, spread - 0.35) / 0.9);
  const glide = Math.max(0, 1 - Math.max(0, Math.abs(slopePerSecond) - 3) / 6);
  const still = Math.max(0, Math.min(1, (0.85 - flux / Math.max(0.5, speechFlux)) / 0.4));
  const long = Math.min(1, (duration - 0.16) / 0.14);
  return Math.round(pitch * glide * still * long * 100) / 100;
}

/** Trame (indice) de l'instant `t`, bornée au passage. */
export const frameAt = (a: AudioAnalysis, t: number) =>
  Math.max(0, Math.min(a.frames.count - 1, Math.floor((t - a.frames.t0) / a.frames.hop + 1e-6)));

/** Instant du début de la trame `k`. */
export const timeOf = (a: AudioAnalysis, k: number) => a.frames.t0 + k * a.frames.hop;

/** Niveau médian (dB) des trames calmes de [start, end] ; null s'il n'y en a pas. */
export function quietLevel(a: AudioAnalysis, start: number, end: number): number | null {
  const values: number[] = [];
  for (let k = frameAt(a, start); k < frameAt(a, end); k++) if (a.quiet[k]) values.push(a.frames.db[k]);
  return values.length ? median(values) : null;
}

/** Profil du bruit de fond (niveau par bande) des trames calmes de [start, end]. */
export function quietProfile(a: AudioAnalysis, start: number, end: number): number[] | null {
  const ks: number[] = [];
  for (let k = frameAt(a, start); k < frameAt(a, end); k++) if (a.quiet[k]) ks.push(k);
  if (ks.length < 3) return null;
  return a.frames.bands.map((b) => median(ks.map((k) => b[k])));
}
