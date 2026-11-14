/**
 * Ancien découpage (moteur 12), sur 3 images par seconde seulement. Depuis le moteur 13, les
 * plans et les scènes viennent du diviseur de scènes (shots.ts, narrative.ts), qui lit toutes
 * les images. Ce module reste : empreinte des images (signatureOf, utilisée par l'analyse) et repli
 * de analyze() quand aucune coupure n'est fournie (observations simulées des tests). L'audit du
 * 14 novembre 2026 (bench/) a mesuré ses limites : seuil fixe, mouvements et lumière pris pour des
 * coupures, plans courts manqués.
 *
 * Description d'origine :
 * On ne regarde ici que l'IMAGE (pas les visages) : une scène commence à chaque fois que l'image
 * change d'un coup et durablement (coupure franche ou fondu court), par exemple quand le streamer
 * passe en plein écran, revient à sa webcam, retire sa webcam, ou change de jeu.
 *
 * Mesure : l'empreinte de chaque image analysée (3 par seconde) =
 * - la couleur moyenne de chaque case d'une grille 16 × 9 (où sont les choses),
 * - la répartition des couleurs de toute l'image (quelles couleurs, où qu'elles soient : un jeu
 *   qui défile garde à peu près les mêmes couleurs, une autre scène non).
 * Un changement de scène = l'empreinte « juste après » (2 images) est très différente de
 * l'empreinte « juste avant » (2 images), nettement plus que les variations habituelles autour
 * (un jeu agité change beaucoup d'une image à l'autre : le seuil s'adapte). Sur toute l'image, ou
 * sur une zone seulement : le streamer qui masque ou remet sa webcam pendant que le jeu continue
 * ne change qu'un coin de l'image (coupure locale, jugée case par case).
 *
 * Ensuite (moteur, observe.ts) l'instant exact de chaque coupure est retrouvé en relisant la vidéo
 * image par image autour d'elle : le cadrage change pile sur la coupure.
 *
 * Calcul pur (tests/scenes.test.ts).
 */

/** Grille de l'empreinte (cases) et répartition des couleurs (4 niveaux par couleur : 64 cases). */
export const SIG_COLS = 16;
export const SIG_ROWS = 9;
const HIST_LEVELS = 4;
const GRID_VALUES = SIG_COLS * SIG_ROWS * 3;
const HIST_BINS = HIST_LEVELS ** 3;
export const SIGNATURE_LENGTH = GRID_VALUES + HIST_BINS;

/** Réglages de la détection (hypothèses explicites, mesurées sur des vidéos fabriquées). */
export const CUTS = {
  /** Changement minimal entre « avant » et « après » (0 à 1). */
  minChange: 0.09,
  /** … et au moins tant de fois le changement habituel autour (jeu agité, caméra qui bouge). */
  ratio: 2.6,
  /** Changement habituel minimal pris en compte (image fixe : le moindre bruit ne compte pas). */
  floor: 0.015,
  /** Images voisines regardées de chaque côté pour le changement habituel (3 images/s : 2 s). */
  window: 6,
  /** Deux coupures sont séparées d'au moins tant d'images (on garde la plus nette). */
  separation: 2,
  /**
   * Coupure locale : au moins `regionShare` des cases de la grille changent d'un coup (écart de
   * couleur d'au moins `cellMin`, et `ratio` fois leur variation habituelle).
   */
  cellMin: 0.1,
  regionShare: 0.05,
  /** Sans empreinte (anciennes observations) : différence d'image qui signe une coupure. */
  diffCut: 0.28,
  diffSpike: 3,
  diffMin: 0.07,
};

/**
 * Empreinte d'une image RGBA de `w` × `h` pixels (plus elle est petite, plus c'est rapide ;
 * 160 × 90 suffit) : couleurs moyennes de la grille, puis répartition des couleurs (somme 1).
 */
export function signatureOf(rgba: ArrayLike<number>, w: number, h: number): Float32Array {
  const out = new Float32Array(SIGNATURE_LENGTH);
  const count = new Float32Array(SIG_COLS * SIG_ROWS);
  const level = (v: number) => Math.min(HIST_LEVELS - 1, Math.floor((v * HIST_LEVELS) / 256));
  for (let y = 0; y < h; y++) {
    const row = Math.min(SIG_ROWS - 1, Math.floor((y * SIG_ROWS) / h));
    for (let x = 0; x < w; x++) {
      const k = row * SIG_COLS + Math.min(SIG_COLS - 1, Math.floor((x * SIG_COLS) / w));
      const p = (y * w + x) * 4;
      const r = rgba[p];
      const g = rgba[p + 1];
      const b = rgba[p + 2];
      out[k * 3] += r;
      out[k * 3 + 1] += g;
      out[k * 3 + 2] += b;
      count[k]++;
      out[GRID_VALUES + (level(r) * HIST_LEVELS + level(g)) * HIST_LEVELS + level(b)]++;
    }
  }
  for (let k = 0; k < count.length; k++) {
    const n = Math.max(1, count[k]) * 255;
    out[k * 3] /= n;
    out[k * 3 + 1] /= n;
    out[k * 3 + 2] /= n;
  }
  const pixels = Math.max(1, w * h);
  for (let i = GRID_VALUES; i < SIGNATURE_LENGTH; i++) out[i] /= pixels;
  return out;
}

/** Moyenne de deux empreintes. */
function mean(a: ArrayLike<number>, b: ArrayLike<number>): Float32Array {
  const out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = (a[i] + b[i]) / 2;
  return out;
}

/**
 * Écart entre deux empreintes (0 = identiques, 1 = tout a changé) : moitié disposition (couleurs
 * de chaque case), moitié couleurs présentes (répartition).
 */
export function signatureDistance(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let grid = 0;
  for (let i = 0; i < GRID_VALUES; i++) grid += Math.abs(a[i] - b[i]);
  let hist = 0;
  for (let i = GRID_VALUES; i < SIGNATURE_LENGTH; i++) hist += Math.abs(a[i] - b[i]);
  // Disposition : écart moyen par case (0 à 1), ×3 pour qu'un vrai changement de décor (≈ 0,15 à
  // 0,3 en moyenne) compte autant que des couleurs entièrement différentes ; couleurs : 0 à 1.
  return 0.5 * Math.min(1, (grid / GRID_VALUES) * 3) + 0.5 * (hist / 2);
}

/** Ce qu'il faut savoir d'une image analysée pour trouver les coupures. */
export interface CutFrame {
  t: number;
  /** Empreinte (signatureOf) ; absente des observations simulées ou anciennes. */
  sig?: ArrayLike<number>;
  /** Différence de luminance avec l'image précédente (repli sans empreinte). */
  diff: number;
}

/**
 * Images comparées autour de l'image i : « juste avant » (2 images) et « juste après » (2 images).
 * `gap` = 1 : on saute en plus l'image de part et d'autre de la coupure, pour un fondu plus lent
 * (le changement s'étale alors sur 3 images).
 */
function sides(frames: readonly CutFrame[], i: number, gap: number) {
  const pick = (k: number) => (k >= 0 && k < frames.length ? frames[k].sig : undefined);
  return { a: pick(i - 2 - gap), b: pick(i - 1 - gap), c: pick(i + gap), d: pick(i + 1 + gap) };
}

/**
 * Changement entre « juste avant » l'image i (images i − 2 et i − 1) et « juste après » (i et
 * i + 1). Deux images de chaque côté : un fondu court (une image à moitié entre les deux scènes)
 * compte comme une coupure, et un mouvement brusque d'une seule image compte moins.
 */
export function changeAt(frames: readonly CutFrame[], i: number, gap = 0): number {
  if (i <= 0 || i >= frames.length) return 0;
  const { a, b, c, d } = sides(frames, i, gap);
  if (!b || !c) return gap ? 0 : frames[i].diff;
  return signatureDistance(a ? mean(a, b) : b, d ? mean(c, d) : c);
}

/** Changement « avant / après » de chaque case de la grille (écart de couleur moyen, 0 à 1). */
export function cellChangeAt(frames: readonly CutFrame[], i: number, gap = 0): Float32Array | null {
  if (i <= 0 || i >= frames.length) return null;
  const { a, b, c, d } = sides(frames, i, gap);
  if (!b || !c) return null;
  const out = new Float32Array(SIG_COLS * SIG_ROWS);
  for (let k = 0; k < out.length; k++) {
    let sum = 0;
    for (let ch = 0; ch < 3; ch++) {
      const j = k * 3 + ch;
      const before = a ? (a[j] + b[j]) / 2 : b[j];
      const after = d ? (c[j] + d[j]) / 2 : c[j];
      sum += Math.abs(after - before);
    }
    out[k] = sum / 3;
  }
  return out;
}

const median = (values: number[]) => {
  if (!values.length) return 0;
  const s = [...values].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};

export interface SceneCut {
  /** Première image de la nouvelle scène. */
  index: number;
  /** Force du changement (0 à 1). */
  change: number;
  /** Coupure locale : cases de la grille qui ont changé (le reste de l'image continue). */
  cells?: number[];
}

/**
 * Coupures de l'extrait : images où commence une nouvelle scène.
 * Une coupure : changement « avant / après » au moins `minChange`, au moins `ratio` fois le
 * changement habituel autour (médiane des images voisines, sans les 2 plus proches de chaque
 * côté, qui font partie du changement), et le plus fort à ± `separation` images.
 * Sans empreinte : pic de différence d'image (ou différence énorme), comme avant.
 */
export function findCuts(frames: readonly CutFrame[]): SceneCut[] {
  const n = frames.length;
  const cellCount = SIG_COLS * SIG_ROWS;
  const neighbors = (i: number) => {
    const out: number[] = [];
    for (let j = Math.max(1, i - CUTS.window); j <= Math.min(n - 1, i + CUTS.window); j++) if (Math.abs(j - i) > 2) out.push(j);
    return out;
  };
  // Deux échelles : coupure franche ou fondu court (gap 0), fondu plus lent (gap 1).
  const scales = [0, 1].map((gap) => {
    const change = frames.map((_, i) => changeAt(frames, i, gap));
    const cells = frames.map((_, i) => cellChangeAt(frames, i, gap));
    const global = change.map((c, i) => {
      if (i === 0) return false;
      const usual = median(neighbors(i).map((j) => change[j]));
      if (!frames[i - 1]?.sig || !frames[i]?.sig)
        return gap === 0 && (c >= CUTS.diffCut || (c >= CUTS.diffMin && c >= CUTS.diffSpike * Math.max(usual, 0.005)));
      return c >= CUTS.minChange && c >= CUTS.ratio * Math.max(usual, CUTS.floor);
    });
    // Cases qui changent d'un coup (coupure locale : le reste de l'image continue).
    const zone = cells.map((cc, i) => {
      if (!cc) return [];
      const around = neighbors(i).filter((j) => cells[j]);
      const out: number[] = [];
      for (let k = 0; k < cc.length; k++) {
        const usual = median(around.map((j) => cells[j]![k]));
        if (cc[k] >= CUTS.cellMin && cc[k] >= CUTS.ratio * Math.max(usual, CUTS.floor)) out.push(k);
      }
      return out;
    });
    return { change, global, zone };
  });
  const isCut = (i: number) => scales.some((s) => s.global[i] || s.zone[i].length >= CUTS.regionShare * cellCount);
  // Force : sur toute l'image ou sur la zone qui a changé ; l'échelle fine départage (pile sur la coupure).
  const strength = (i: number) => scales.reduce((sum, s, g) => sum + (g ? 0.5 : 1) * (s.change[i] + s.zone[i].length / cellCount), 0);
  const out: SceneCut[] = [];
  for (let i = 1; i < n; i++) {
    if (!isCut(i)) continue;
    // Le plus fort des changements voisins (une coupure se voit sur 2 ou 3 images de suite).
    let best = true;
    for (let j = Math.max(1, i - CUTS.separation); j <= Math.min(n - 1, i + CUTS.separation); j++)
      if (j !== i && (strength(j) > strength(i) || (strength(j) === strength(i) && j < i))) best = false;
    if (!best) continue;
    const global = scales.some((s) => s.global[i]);
    const zone = scales.map((s) => s.zone[i]).sort((x, y) => y.length - x.length)[0];
    out.push({ index: i, change: Math.max(...scales.map((s) => s.change[i])), ...(global || !zone.length ? {} : { cells: zone }) });
  }
  return out;
}

/** Écart moyen de couleur sur une zone (cases de la grille). */
function zoneShift(a: ArrayLike<number>, b: ArrayLike<number>, cells: readonly number[]): number {
  let sum = 0;
  for (const k of cells) for (let ch = 0; ch < 3; ch++) sum += Math.abs(a[k * 3 + ch] - b[k * 3 + ch]);
  return sum / Math.max(1, cells.length * 3);
}

/**
 * Relecture autour d'une coupure, pour en trouver l'instant exact : entre la dernière image de
 * l'ancienne scène et la première de la nouvelle ; plus large pour un fondu (le changement
 * s'étale sur plusieurs images). Renvoie les images analysées qui bornent la relecture.
 */
export function refineWindow(frames: readonly CutFrame[], cut: SceneCut): { from: number; to: number } {
  const i = cut.index;
  const a = frames[i - 1]?.sig;
  const b = frames[i]?.sig;
  const hard = !a || !b || (cut.cells?.length ? zoneShift(a, b, cut.cells) >= 0.75 * zoneShift(frames[i - 2]?.sig ?? a, frames[i + 1]?.sig ?? b, cut.cells) : signatureDistance(a, b) >= 0.75 * cut.change);
  return hard ? { from: i - 1, to: i } : { from: Math.max(0, i - 2), to: Math.min(frames.length - 1, i + 1) };
}

/**
 * Image relue : appartient-elle déjà à la nouvelle scène (plus proche d'elle que de l'ancienne) ?
 * Coupure locale (`cells`) : on ne compare que la zone qui a changé (le jeu continue de bouger ailleurs).
 */
export function inNewScene(sig: ArrayLike<number>, before: ArrayLike<number>, after: ArrayLike<number>, cells?: readonly number[]): boolean {
  if (!cells?.length) return signatureDistance(sig, after) < signatureDistance(sig, before);
  let toAfter = 0;
  let toBefore = 0;
  for (const k of cells)
    for (let ch = 0; ch < 3; ch++) {
      toAfter += Math.abs(sig[k * 3 + ch] - after[k * 3 + ch]);
      toBefore += Math.abs(sig[k * 3 + ch] - before[k * 3 + ch]);
    }
  return toAfter < toBefore;
}
