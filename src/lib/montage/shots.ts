/**
 * Diviseur de scènes, MOTEUR 1 : détection des PLANS (changements de plan).
 *
 * Il regarde TOUTES les images de l'extrait, chacune à son instant de présentation réel (PTS :
 * juste même quand la fréquence d'images varie), réduites à 160 × 90 pixels. Il trouve :
 * - les coupures franches (« cut ») ;
 * - les fondus au noir, au blanc ou à une couleur unie (l'image passe par un aplat) ;
 * - les fondus enchaînés (deux images mélangées) et les transitions progressives (volet, cercle…) ;
 * et il ne coupe PAS pour : un mouvement de caméra (panoramique, zoom, caméra tremblée), une
 * personne qui bouge, un changement de lumière (baisse, extinction, flash, balance des blancs),
 * une mise au point, une image manquante.
 *
 * Comment :
 * 1. Chaque image est comparée à la précédente PAR BLOCS (4 × 3 blocs), chaque bloc étant
 *    recherché à ± quelques pixels dans l'image précédente (compensation du mouvement) et comparé
 *    par corrélation normalisée (insensible à la luminosité et au contraste : la lumière qui
 *    change ne compte pas). Résultat : la part de l'image « inexpliquée » par la précédente.
 * 2. Une coupure franche = un pic de changement inexpliqué, nettement au-dessus du changement
 *    habituel autour (seuil ADAPTATIF : médiane et dispersion sur ± 1 s), qui DURE (l'image
 *    d'après reste différente de celle d'avant : un flash, une main passant devant l'objectif
 *    reviennent à l'image d'avant et sont écartés).
 * 3. Un fondu passe par un aplat (image unie) : repéré à l'écart type de la luminance.
 * 4. Un fondu enchaîné : l'image du milieu est un mélange des images de part et d'autre (modèle
 *    de mélange, bloc par bloc), bien mieux expliquée par ce mélange que par un mouvement de
 *    l'une ou l'autre. Les transitions spatiales (volet, cercle) : mélange différent selon les blocs.
 * 5. Changements d'une ZONE seulement (webcam incrustée retirée, fenêtre qui change pendant que le
 *    reste continue) : rendus à part (« incrustations »), ce ne sont pas des plans, mais le cadrage
 *    automatique s'en sert.
 *
 * Trois sensibilités (faible, équilibrée par défaut, élevée) ; jamais de plan de quelques images
 * sans preuve forte. Calcul pur (tests/shots.test.ts, banc d'essai bench/).
 */

/** Taille des images analysées (pixels). */
export const FEATURE_W = 160;
export const FEATURE_H = 90;
/** Luminance réduite (moyenne de 2 × 2 pixels). */
export const LUMA_W = 80;
export const LUMA_H = 45;
/** Grille de couleurs (16 × 9 cases) : incrustations et descripteurs des plans. */
export const GRID_COLS = 16;
export const GRID_ROWS = 9;
const GRID_CELLS = GRID_COLS * GRID_ROWS;
/** Histogramme teinte × saturation (insensible à la luminosité) : 12 teintes × 3 saturations + gris. */
const HUE_BINS = 12;
const SAT_BINS = 3;
export const HS_BINS = HUE_BINS * SAT_BINS + 1;
/** Blocs comparés d'une image à l'autre. */
const BLOCK_COLS = 4;
const BLOCK_ROWS = 3;
export const BLOCKS = BLOCK_COLS * BLOCK_ROWS;

/** Ce que le moteur garde de chaque image (≈ 6 Ko). */
export interface FrameFeatures {
  /** Instant de présentation (s). */
  t: number;
  /** Luminance 80 × 45 (0 à 255). */
  lum: Uint8Array;
  /** Histogramme teinte × saturation (somme 1). */
  hs: Float32Array;
  /** Couleur moyenne de chaque case de la grille 16 × 9 (r, g, b de 0 à 1). */
  grid: Float32Array;
  /** Luminance moyenne et écart type (0 à 1). */
  mean: number;
  std: number;
}

/** Caractéristiques d'une image RGBA de `w` × `h` pixels (160 × 90 conseillé). */
export function frameFeatures(rgba: ArrayLike<number>, t: number, w = FEATURE_W, h = FEATURE_H): FrameFeatures {
  const lumSum = new Float32Array(LUMA_W * LUMA_H);
  const lumCount = new Float32Array(LUMA_W * LUMA_H);
  const grid = new Float32Array(GRID_CELLS * 3);
  const gridCount = new Float32Array(GRID_CELLS);
  const hs = new Float32Array(HS_BINS);
  let sum = 0;
  let sumSq = 0;
  for (let y = 0; y < h; y++) {
    const ly = Math.min(LUMA_H - 1, Math.floor((y * LUMA_H) / h));
    const gy = Math.min(GRID_ROWS - 1, Math.floor((y * GRID_ROWS) / h));
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      const r = rgba[p];
      const g = rgba[p + 1];
      const b = rgba[p + 2];
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      sum += l;
      sumSq += l * l;
      const li = ly * LUMA_W + Math.min(LUMA_W - 1, Math.floor((x * LUMA_W) / w));
      lumSum[li] += l;
      lumCount[li]++;
      const gi = gy * GRID_COLS + Math.min(GRID_COLS - 1, Math.floor((x * GRID_COLS) / w));
      grid[gi * 3] += r;
      grid[gi * 3 + 1] += g;
      grid[gi * 3 + 2] += b;
      gridCount[gi]++;
      // Teinte et saturation (les pixels presque gris ou très sombres vont dans la case « gris »).
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const sat = max > 0 ? (max - min) / max : 0;
      if (max < 30 || sat < 0.15) hs[HS_BINS - 1]++;
      else {
        let hue: number;
        const d = max - min;
        if (max === r) hue = ((g - b) / d + 6) % 6;
        else if (max === g) hue = (b - r) / d + 2;
        else hue = (r - g) / d + 4;
        const hb = Math.min(HUE_BINS - 1, Math.floor((hue / 6) * HUE_BINS));
        const sb = sat < 0.4 ? 0 : sat < 0.7 ? 1 : 2;
        hs[hb * SAT_BINS + sb]++;
      }
    }
  }
  const lum = new Uint8Array(LUMA_W * LUMA_H);
  for (let i = 0; i < lum.length; i++) lum[i] = Math.round(lumSum[i] / Math.max(1, lumCount[i]));
  for (let k = 0; k < GRID_CELLS; k++) {
    const n = Math.max(1, gridCount[k]) * 255;
    grid[k * 3] /= n;
    grid[k * 3 + 1] /= n;
    grid[k * 3 + 2] /= n;
  }
  const pixels = Math.max(1, w * h);
  for (let i = 0; i < HS_BINS; i++) hs[i] /= pixels;
  const mean = sum / pixels;
  const std = Math.sqrt(Math.max(0, sumSq / pixels - mean * mean));
  return { t, lum, hs, grid, mean: mean / 255, std: std / 255 };
}

// ---------------------------------------------------------------------------------------------
// Comparaison de deux images, bloc par bloc, avec compensation du mouvement.
// ---------------------------------------------------------------------------------------------

const BW = LUMA_W / BLOCK_COLS;
const BH = LUMA_H / BLOCK_ROWS;
/** En dessous de cet écart type (0 à 255), un bloc est un aplat (pas de structure à comparer). */
const FLAT = 5;
/** Au-dessus, un bloc a assez de structure pour peser pleinement. */
const TEXTURED = 14;

export interface BlockMatch {
  /** Changement inexpliqué de chaque bloc (0 = retrouvé tel quel, 1 = rien à voir). */
  d: Float32Array;
  /** Poids de chaque bloc (les blocs sans structure comptent moins). */
  w: Float32Array;
  /** Décalage retenu pour chaque bloc (pixels de la luminance 80 × 45). */
  dx: Int8Array;
  dy: Int8Array;
  /** Écart type (0 à 255) du bloc de `a` retenu et de celui de `b`. */
  stdA: Float32Array;
  stdB: Float32Array;
  /** Changement inexpliqué de l'image (moyenne pondérée des blocs). */
  u: number;
  /** Même chose sans les 4 blocs les plus changés (insensible à un objet qui bouge). */
  uLow: number;
}

/**
 * Compare l'image `b` à l'image `a` : chaque bloc de `b` est cherché dans `a` à ± `search` pixels
 * (corrélation normalisée : insensible à la luminosité et au contraste du bloc). Au-delà de
 * ± 4 pixels, recherche grossière (un pixel sur deux) puis affinée autour du meilleur.
 * (`cx`, `cy`) : centre de la recherche (mouvement de caméra déjà en cours) ; le décalage nul est
 * toujours essayé.
 */
export function matchBlocks(a: Uint8Array, b: Uint8Array, search = 4, cx = 0, cy = 0): BlockMatch {
  const d = new Float32Array(BLOCKS);
  const wt = new Float32Array(BLOCKS);
  const dxs = new Int8Array(BLOCKS);
  const dys = new Int8Array(BLOCKS);
  const stdAs = new Float32Array(BLOCKS);
  const stdBs = new Float32Array(BLOCKS);
  for (let by = 0; by < BLOCK_ROWS; by++)
    for (let bx = 0; bx < BLOCK_COLS; bx++) {
      const k = by * BLOCK_COLS + bx;
      const x0 = bx * BW;
      const y0 = by * BH;
      let best = -2;
      let bestStdA = 0;
      let bestStdB = 0;
      let bestMeanA = 0;
      let bestMeanB = 0;
      let bdx = 0;
      let bdy = 0;
      const tried = new Set<number>();
      const tryShift = (sx: number, sy: number) => {
        const key = (sx + 64) * 256 + sy + 64;
        if (tried.has(key)) return;
        tried.add(key);
        let n = 0;
        let sa = 0;
        let sb = 0;
        let saa = 0;
        let sbb = 0;
        let sab = 0;
        for (let y = y0; y < y0 + BH; y++) {
          const ay = y + sy;
          if (ay < 0 || ay >= LUMA_H) continue;
          const rowA = ay * LUMA_W;
          const rowB = y * LUMA_W;
          for (let x = x0; x < x0 + BW; x++) {
            const ax = x + sx;
            if (ax < 0 || ax >= LUMA_W) continue;
            const va = a[rowA + ax];
            const vb = b[rowB + x];
            n++;
            sa += va;
            sb += vb;
            saa += va * va;
            sbb += vb * vb;
            sab += va * vb;
          }
        }
        if (n < (BW * BH) / 2) return;
        const varA = (saa - (sa * sa) / n) / n;
        const varB = (sbb - (sb * sb) / n) / n;
        const stdA = Math.sqrt(Math.max(0, varA));
        const stdB = Math.sqrt(Math.max(0, varB));
        const rho = stdA > 1e-6 && stdB > 1e-6 ? (sab / n - (sa / n) * (sb / n)) / (stdA * stdB) : stdA <= 1e-6 && stdB <= 1e-6 ? 1 : 0;
        if (rho > best) {
          best = rho;
          bestStdA = stdA;
          bestStdB = stdB;
          bestMeanA = sa / n;
          bestMeanB = sb / n;
          bdx = sx;
          bdy = sy;
        }
      };
      tryShift(0, 0);
      // Contenu immobile : inutile de chercher plus loin.
      if (best < 0.985) {
        const step = search > 4 ? 2 : 1;
        for (let sy = cy - search; sy <= cy + search; sy += step) for (let sx = cx - search; sx <= cx + search; sx += step) tryShift(sx, sy);
        if (step > 1) {
          const cx = bdx;
          const cy = bdy;
          for (let sy = cy - 1; sy <= cy + 1; sy++) for (let sx = cx - 1; sx <= cx + 1; sx++) tryShift(sx, sy);
        }
      }
      const lo = Math.min(bestStdA, bestStdB);
      const hi = Math.max(bestStdA, bestStdB);
      let dk: number;
      let wk: number;
      if (lo >= FLAT) {
        dk = Math.min(1, Math.max(0, 1 - best));
        // Un bloc peu structuré (mur, ciel) est dominé par le bruit : il compte moins.
        wk = Math.min(1, lo / TEXTURED);
      } else if (hi >= TEXTURED) {
        // Un aplat devient structuré (ou l'inverse) : vrai changement… sauf si l'aplat est noir
        // ou blanc saturé (lumière éteinte, surexposition) : il compte un peu moins (la lumière
        // est vérifiée à part, voir lightingExplains).
        const flatMean = bestStdA < bestStdB ? bestMeanA : bestMeanB;
        const clipped = flatMean <= 28 || flatMean >= 228;
        dk = clipped ? 0.8 : 1;
        wk = clipped ? 0.7 : 1;
      } else {
        // Deux blocs presque unis : seule la couleur moyenne compte (avec prudence : la lumière).
        dk = Math.min(1, Math.abs(bestMeanA - bestMeanB) / 96) * 0.7;
        wk = 0.5;
      }
      d[k] = dk;
      wt[k] = wk;
      dxs[k] = bdx;
      dys[k] = bdy;
      stdAs[k] = bestStdA;
      stdBs[k] = bestStdB;
    }
  let sw = 0;
  let su = 0;
  for (let k = 0; k < BLOCKS; k++) {
    sw += wt[k];
    su += wt[k] * d[k];
  }
  const order = Array.from(d.keys()).sort((x, y) => d[x] - d[y]);
  let lw = 0;
  let lu = 0;
  for (const k of order.slice(0, BLOCKS - 4)) {
    lw += wt[k];
    lu += wt[k] * d[k];
  }
  return { d, w: wt, dx: dxs, dy: dys, stdA: stdAs, stdB: stdBs, u: sw > 0 ? su / sw : 0, uLow: lw > 0 ? lu / lw : 0 };
}

/** Écart entre deux histogrammes teinte × saturation (0 à 1). */
export function hsDistance(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s / 2;
}

/** Écart moyen de couleur entre deux grilles (0 à 1), éventuellement sur certaines cases. */
export function gridDistance(a: Float32Array, b: Float32Array, cells?: readonly number[]): number {
  let s = 0;
  if (cells) {
    for (const k of cells) for (let c = 0; c < 3; c++) s += Math.abs(a[k * 3 + c] - b[k * 3 + c]);
    return s / Math.max(1, cells.length * 3);
  }
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s / a.length;
}

// ---------------------------------------------------------------------------------------------
// Transitions progressives : chaque bloc de chaque image intermédiaire vient-il de l'image de
// départ, de l'image d'arrivée, ou d'un MÉLANGE des deux ?
// ---------------------------------------------------------------------------------------------

export interface TransitionProfile {
  /** Images examinées (numéros). */
  at: number[];
  /** Part de l'image d'arrivée dans chaque image examinée (0 = départ, 1 = arrivée). */
  alpha: number[];
  /** Part de l'image expliquée par le départ, l'arrivée ou leur mélange (0 à 1). */
  explained: number[];
  /** Part de l'image qui est un mélange (fondu enchaîné) plutôt qu'un bloc de l'une ou l'autre (volet). */
  mixed: number[];
  /** Différence entre l'image de départ et celle d'arrivée (0 à 1). */
  change: number;
  /**
   * Part (pondérée) des blocs qui passent de A à B sans jamais revenir en arrière : une transition
   * avance toujours ; un mouvement ou une action fait aller et venir les blocs.
   */
  monotone: number;
  /** Dispersion des instants où les blocs basculent (part de la durée) : grande pour un volet. */
  stagger: number;
}

/**
 * Profil de la transition entre les images A et B (numéros) : pour les images entre les deux,
 * chaque bloc qui diffère entre A et B est retrouvé (à ± 8 pixels près) dans A, dans B, ou
 * expliqué par leur mélange (corrélations avec A et avec B qui se partagent l'énergie du bloc).
 */
export function transitionProfile(frames: readonly FrameFeatures[], A: number, B: number, maxFrames = 24): TransitionProfile {
  const ab = matchBlocks(frames[A].lum, frames[B].lum, 8);
  const informative: number[] = [];
  for (let k = 0; k < BLOCKS; k++) if (ab.d[k] >= 0.3) informative.push(k);
  const out: TransitionProfile = { at: [], alpha: [], explained: [], mixed: [], change: ab.u, monotone: 0, stagger: 0 };
  const shares = new Map<number, (number | null)[]>(informative.map((k) => [k, []]));
  // Trop peu de blocs structurés qui changent : rien de mesurable (images lisses, dégradés).
  if (informative.reduce((s, k) => s + ab.w[k], 0) < 2.5) return out;
  const step = Math.max(1, Math.ceil((B - A - 1) / maxFrames));
  for (let j = A + 1; j < B; j += step) {
    const mA = matchBlocks(frames[A].lum, frames[j].lum, 8);
    const mB = matchBlocks(frames[B].lum, frames[j].lum, 8);
    let total = 0;
    let explained = 0;
    let mixed = 0;
    let share = 0;
    for (const k of informative) {
      const w = ab.w[k];
      const sA = ab.stdA[k];
      const sB = ab.stdB[k];
      const sJ = mA.stdB[k];
      const rA = 1 - mA.d[k];
      const rB = 1 - mB.d[k];
      total += w;
      let s: number | null = null;
      let mix = false;
      if (sA < FLAT && sB >= TEXTURED) {
        // D'un aplat vers une image : la structure de B apparaît progressivement.
        if (rB >= 0.6 || sJ < FLAT) s = Math.min(1, sJ / sB);
        mix = s !== null && s > 0.15 && s < 0.85;
      } else if (sB < FLAT && sA >= TEXTURED) {
        if (rA >= 0.6 || sJ < FLAT) s = 1 - Math.min(1, sJ / sA);
        mix = s !== null && s > 0.15 && s < 0.85;
      } else if (rA >= 0.75 && rA - rB >= 0.15) s = 0;
      else if (rB >= 0.75 && rB - rA >= 0.15) s = 1;
      else if (rA >= 0.25 && rB >= 0.25 && rA * rA + rB * rB >= 0.75 && rA * rA + rB * rB <= 1.15) {
        s = (rB * rB) / (rA * rA + rB * rB);
        mix = true;
      }
      shares.get(k)!.push(s);
      if (s === null) continue;
      explained += w;
      share += w * s;
      if (mix) mixed += w;
    }
    out.at.push(j);
    out.alpha.push(explained > 0 ? share / explained : 0.5);
    out.explained.push(total > 0 ? explained / total : 0);
    out.mixed.push(total > 0 ? mixed / total : 0);
  }
  // Chaque bloc : bascule-t-il une seule fois de A vers B (sans retour), et quand ?
  let wSum = 0;
  let wMono = 0;
  const flips: { at: number; w: number }[] = [];
  for (const k of informative) {
    const seq = shares.get(k)!;
    const w = ab.w[k];
    wSum += w;
    let peak = 0;
    let back = 0;
    let flip = -1;
    seq.forEach((x, j) => {
      if (x === null) return;
      if (x < peak - 0.3) back++;
      peak = Math.max(peak, x);
      if (flip < 0 && x >= 0.5) flip = j;
    });
    if (back === 0) wMono += w;
    if (flip >= 0) flips.push({ at: flip, w });
  }
  out.monotone = wSum > 0 ? wMono / wSum : 0;
  if (flips.length > 1) {
    const fw = flips.reduce((s, f) => s + f.w, 0);
    const mean = flips.reduce((s, f) => s + f.w * f.at, 0) / fw;
    const sd = Math.sqrt(flips.reduce((s, f) => s + f.w * (f.at - mean) ** 2, 0) / fw);
    out.stagger = sd / Math.max(1, out.at.length);
  }
  return out;
}

/**
 * La lumière seule explique-t-elle le passage de l'image A à l'image B ? Part de la variance de
 * l'une expliquée par une courbe de luminosité appliquée à l'autre (rapport de corrélation η²,
 * 0 à 1, dans les deux sens : une image sombre a perdu des détails). Un changement de lumière
 * (baisse, extinction, flash, exposition) garde le même dessin : chaque niveau de gris de A
 * devient un même niveau dans B ; deux plans différents, non. Chaque bloc de B est d'abord
 * recalé sur A (mouvement de caméra, `match` = matchBlocks(A, B)).
 */
export function lightingExplains(A: Uint8Array, B: Uint8Array, match?: BlockMatch): number {
  const BINS = 32;
  const eta = (forward: boolean) => {
    const n = new Float32Array(BINS);
    const s = new Float32Array(BINS);
    const ss = new Float32Array(BINS);
    let N = 0;
    let S = 0;
    let SS = 0;
    for (let k = 0; k < BLOCKS; k++) {
      const dx = match ? match.dx[k] : 0;
      const dy = match ? match.dy[k] : 0;
      const x0 = (k % BLOCK_COLS) * BW;
      const y0 = Math.floor(k / BLOCK_COLS) * BH;
      for (let y = y0; y < y0 + BH; y++) {
        const ay = y + dy;
        if (ay < 0 || ay >= LUMA_H) continue;
        for (let x = x0; x < x0 + BW; x++) {
          const ax = x + dx;
          if (ax < 0 || ax >= LUMA_W) continue;
          const a = A[ay * LUMA_W + ax];
          const b = B[y * LUMA_W + x];
          const from = forward ? a : b;
          const to = forward ? b : a;
          const bin = (from * BINS) >> 8;
          n[bin]++;
          s[bin] += to;
          ss[bin] += to * to;
          N++;
          S += to;
          SS += to * to;
        }
      }
    }
    const total = SS - (S * S) / Math.max(1, N);
    if (total <= 25 * N) return 0; // image d'arrivée presque unie : rien à expliquer (voir les fondus)
    let within = 0;
    for (let k = 0; k < BINS; k++) if (n[k] > 0) within += ss[k] - (s[k] * s[k]) / n[k];
    return Math.max(0, 1 - within / total);
  };
  return Math.max(eta(true), eta(false));
}

/**
 * Mouvement de caméra d'après les décalages des blocs : translation (médiane pondérée) et zoom
 * (les blocs s'écartent du centre ou s'en rapprochent), en pixels de la luminance 80 × 45.
 */
/** Luminance agrandie (s > 1) ou réduite (s < 1) autour du centre de l'image (bords prolongés). */
export function scaledLuma(lum: Uint8Array, s: number): Uint8Array {
  const out = new Uint8Array(lum.length);
  const cx = (LUMA_W - 1) / 2;
  const cy = (LUMA_H - 1) / 2;
  for (let y = 0; y < LUMA_H; y++) {
    const sy = Math.max(0, Math.min(LUMA_H - 1, cy + (y - cy) / s));
    const y0 = Math.floor(sy);
    const y1 = Math.min(LUMA_H - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < LUMA_W; x++) {
      const sx = Math.max(0, Math.min(LUMA_W - 1, cx + (x - cx) / s));
      const x0 = Math.floor(sx);
      const x1 = Math.min(LUMA_W - 1, x0 + 1);
      const fx = sx - x0;
      const top = lum[y0 * LUMA_W + x0] * (1 - fx) + lum[y0 * LUMA_W + x1] * fx;
      const bottom = lum[y1 * LUMA_W + x0] * (1 - fx) + lum[y1 * LUMA_W + x1] * fx;
      out[y * LUMA_W + x] = Math.round(top * (1 - fy) + bottom * fy);
    }
  }
  return out;
}

export function cameraMotion(m: BlockMatch): { tx: number; ty: number; zoom: number } {
  const ks = Array.from(m.w.keys()).filter((k) => m.w[k] >= 0.5 && m.d[k] < 0.5);
  if (ks.length < 4) return { tx: 0, ty: 0, zoom: 0 };
  const wmed = (v: (k: number) => number) => {
    const s = ks.map((k) => ({ v: v(k), w: m.w[k] })).sort((a, b) => a.v - b.v);
    const half = s.reduce((x, y) => x + y.w, 0) / 2;
    let acc = 0;
    for (const x of s) if ((acc += x.w) >= half) return x.v;
    return s[s.length - 1].v;
  };
  const x = wmed((k) => m.dx[k]);
  const y = wmed((k) => m.dy[k]);
  let num = 0;
  let den = 0;
  for (const k of ks) {
    const px = ((k % BLOCK_COLS) + 0.5) * BW - LUMA_W / 2;
    const py = (Math.floor(k / BLOCK_COLS) + 0.5) * BH - LUMA_H / 2;
    // Décalage d'un bloc = où il était dans l'image précédente : un zoom avant rapproche du centre.
    num += m.w[k] * (-(m.dx[k] - x) * px - (m.dy[k] - y) * py);
    den += m.w[k] * (px * px + py * py);
  }
  return { tx: x, ty: y, zoom: den > 0 ? num / den : 0 };
}

// ---------------------------------------------------------------------------------------------
// Détection.
// ---------------------------------------------------------------------------------------------

export type Sensitivity = "low" | "balanced" | "high";
export const SENSITIVITIES: Sensitivity[] = ["low", "balanced", "high"];

/** Réglages par sensibilité (hypothèses explicites, mesurées sur le banc d'essai bench/). */
export const PRESETS: Record<
  Sensitivity,
  {
    /** Coupure : changement inexpliqué minimal (0 à 1)… */
    cutMin: number;
    /** … au moins tant de fois le changement habituel autour… */
    cutRatio: number;
    /** … et au-dessus de lui d'au moins tant de fois sa dispersion. */
    cutZ: number;
    /**
     * Coupure discrète dans un plan calme (même cadrage, la personne a juste bougé : « jump cut ») :
     * changement minimal, s'il est au moins 6 fois le changement habituel (0 : jamais).
     */
    jumpMin: number;
    /** … et touchant au moins tant de blocs (un détail qui change dans un coin n'en est pas un). */
    jumpBlocks: number;
    /** Transition progressive : différence minimale entre l'image d'avant et celle d'après… */
    gradualMin: number;
    /** … et part minimale de l'image expliquée par l'une, l'autre ou leur mélange. */
    explainMin: number;
    /** Plan le plus court accepté (s) ; plus court seulement si ses deux coupures sont sûres. */
    minShot: number;
    /** Plan le plus court accepté même avec deux coupures sûres (s). */
    minShotStrong: number;
    /** Incrustation : part minimale de la grille qui change d'un coup. */
    insetShare: number;
  }
> = {
  low: { cutMin: 0.32, cutRatio: 3.5, cutZ: 7, jumpMin: 0, jumpBlocks: 4, gradualMin: 0.34, explainMin: 0.8, minShot: 0.8, minShotStrong: 0.4, insetShare: 0.08 },
  balanced: { cutMin: 0.22, cutRatio: 2.8, cutZ: 5, jumpMin: 0.1, jumpBlocks: 3, gradualMin: 0.26, explainMin: 0.7, minShot: 0.3, minShotStrong: 0.15, insetShare: 0.05 },
  high: { cutMin: 0.17, cutRatio: 2.4, cutZ: 4, jumpMin: 0.06, jumpBlocks: 2, gradualMin: 0.2, explainMin: 0.6, minShot: 0.2, minShotStrong: 0.12, insetShare: 0.035 },
};

/** Nature d'un changement de plan. */
export type TransitionKind = "cut" | "fade-black" | "fade-white" | "fade" | "dissolve" | "wipe";

export interface ShotBoundary {
  /** Instant (s) de la première image du nouveau plan (pour une transition : son milieu). */
  t: number;
  /** Numéro de cette image. */
  frame: number;
  kind: TransitionKind;
  /** Transition progressive : instants de sa première et de sa dernière image. */
  from?: number;
  to?: number;
  /** Confiance (0 à 1). */
  confidence: number;
  /** Mesures qui justifient la coupure (diagnostic) : changement, changement habituel, persistance, part expliquée. */
  evidence: { change: number; usual: number; persist?: number; explained?: number };
}

/** Changement d'une zone seulement (webcam incrustée, fenêtre) : pas un plan. */
export interface InsetChange {
  t: number;
  frame: number;
  /** Cases de la grille 16 × 9 qui ont changé. */
  cells: number[];
  change: number;
}

/** Changement écarté, avec sa raison (diagnostic, contrôle qualité). */
export interface Rejected {
  t: number;
  /**
   * flash : l'image revient à celle d'avant (flash, objet devant l'objectif) ;
   * motion : changement fort mais habituel autour (mouvement, action rapide) ;
   * light : la lumière seule a changé (même dessin) ;
   * stutter : image figée puis saut (saccade d'un direct) ;
   * short : plan trop court sans preuve forte ; glitch : image isolée.
   */
  reason: "flash" | "motion" | "light" | "stutter" | "short" | "glitch";
  change: number;
}

export interface ShotDetection {
  boundaries: ShotBoundary[];
  insets: InsetChange[];
  rejected: Rejected[];
  /** Fréquence d'images mesurée (médiane des écarts entre images). */
  fps: number;
  /** Changement inexpliqué de chaque image par rapport à la précédente (diagnostic, courbes). */
  change: Float32Array;
}

const medianOf = (v: ArrayLike<number>) => {
  if (!v.length) return 0;
  const s = Array.from(v).sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** Détection des plans d'une suite d'images (dans l'ordre de présentation). */
export function detectShots(frames: readonly FrameFeatures[], sensitivity: Sensitivity = "balanced"): ShotDetection {
  const P = PRESETS[sensitivity];
  const n = frames.length;
  if (n < 3) return { boundaries: [], insets: [], rejected: [], fps: 30, change: new Float32Array(n) };
  const dts: number[] = [];
  for (let i = 1; i < n; i++) if (frames[i].t > frames[i - 1].t) dts.push(frames[i].t - frames[i - 1].t);
  const dt = Math.max(1e-3, medianOf(dts));
  const fps = 1 / dt;
  const span = (seconds: number) => Math.max(1, Math.round(seconds * fps));

  // ---------- Changement inexpliqué de chaque image (compensation du mouvement) ----------
  // Un écart de temps plus grand que d'habitude (image manquante) : recherche plus large.
  const searchAt = (i: number) => Math.min(8, Math.max(4, Math.round((4 * (frames[i].t - frames[i - 1].t)) / dt)));
  const u = new Float32Array(n);
  const uLow = new Float32Array(n);
  /** Mouvement de caméra estimé d'une image à la suivante : translation (pixels) et zoom. */
  const tx = new Float32Array(n);
  const ty = new Float32Array(n);
  const zoom = new Float32Array(n);
  /** Image identique à la précédente (image répétée : source saccadée ou à fréquence réduite). */
  const repeated = new Uint8Array(n);
  /** Nombre de blocs nettement changés (une coupure touche toute l'image, un détail un seul bloc). */
  const changedBlocks = new Uint8Array(n);
  for (let i = 1; i < n; i++) {
    // Mouvement rapide en cours : recherche plus large ; panoramique éclair (même sens deux images
    // de suite) : la recherche suit le mouvement.
    let recent = 0;
    for (let j = Math.max(1, i - 3); j < i; j++) recent = Math.max(recent, Math.hypot(tx[j], ty[j]));
    const steady = i >= 3 && Math.hypot(tx[i - 1], ty[i - 1]) >= 2 && tx[i - 1] * tx[i - 2] + ty[i - 1] * ty[i - 2] > 0;
    const search = Math.min(8, Math.max(searchAt(i), 4 + Math.ceil(recent)));
    const m = matchBlocks(frames[i - 1].lum, frames[i].lum, search, steady ? Math.round(tx[i - 1]) : 0, steady ? Math.round(ty[i - 1]) : 0);
    u[i] = m.u;
    uLow[i] = m.uLow;
    for (let k = 0; k < BLOCKS; k++) if (m.d[k] >= 0.25 && m.w[k] >= 0.3) changedBlocks[i]++;
    const motion = cameraMotion(m);
    tx[i] = motion.tx;
    ty[i] = motion.ty;
    zoom[i] = motion.zoom;
    let mad = 0;
    const a = frames[i - 1].lum;
    const b = frames[i].lum;
    for (let k = 0; k < a.length; k++) mad += Math.abs(a[k] - b[k]);
    repeated[i] = mad / a.length < 0.2 ? 1 : 0;
  }
  const diff = (i: number, j: number, search = 4) => matchBlocks(frames[i].lum, frames[j].lum, search).u;
  /**
   * La lumière a changé (luminosité ou contraste nettement différents) et explique à elle seule
   * le passage de i à j (dans un sens ou dans l'autre : une image sombre a perdu des détails).
   */
  const relit = (i: number, j: number) => {
    const a = frames[i];
    const b = frames[j];
    const photometric = Math.abs(a.mean - b.mean) >= 0.04 || Math.max(a.std, b.std) / Math.max(1e-3, Math.min(a.std, b.std)) >= 1.2;
    if (!photometric) return false;
    // La lumière change toute l'image (pas un panneau qui en recouvre une partie).
    let moved = 0;
    for (let k = 0; k < a.lum.length; k++) if (Math.abs(a.lum[k] - b.lum[k]) > 10) moved++;
    if (moved < 0.6 * a.lum.length) return false;
    return lightingExplains(a.lum, b.lum, matchBlocks(a.lum, b.lum, 8)) >= 0.85;
  };
  /** Déplacement net de la caméra entre les images i et j (pixels de la luminance 80 × 45). */
  const netMotion = (i: number, j: number) => {
    let x = 0;
    let y = 0;
    let z = 0;
    for (let k = i + 1; k <= j; k++) {
      x += tx[k];
      y += ty[k];
      z += zoom[k];
    }
    return Math.max(Math.hypot(x, y), Math.abs(z) * (LUMA_W / 2));
  };
  /**
   * Ce qui reste de différent entre les images i et j une fois le déplacement net de la caméra
   * compensé (translation cumulée image par image : la recherche se centre dessus).
   */
  const residual = (i: number, j: number) => {
    let x = 0;
    let y = 0;
    let z = 0;
    for (let k = i + 1; k <= j; k++) {
      x += tx[k];
      y += ty[k];
      z += zoom[k];
    }
    const cx = Math.round(Math.max(-30, Math.min(30, x)));
    const cy = Math.round(Math.max(-20, Math.min(20, y)));
    const moved = Math.hypot(x, y) >= 6;
    let best = moved ? matchBlocks(frames[i].lum, frames[j].lum, 8, cx, cy) : matchBlocks(frames[i].lum, frames[j].lum, 6);
    // Zoom : l'image d'avant, agrandie ou réduite d'autant (dans un sens ou dans l'autre).
    if (Math.abs(z) * (LUMA_W / 2) >= 2) {
      const s = Math.exp(Math.max(-1, Math.min(1, z)));
      for (const k of [s, 1 / s]) {
        const m = matchBlocks(scaledLuma(frames[i].lum, k), frames[j].lum, 8, moved ? cx : 0, moved ? cy : 0);
        if (m.u < best.u) best = m;
      }
    }
    return best;
  };
  /**
   * Le mouvement de la caméra (panoramique, zoom) explique le changement de i à j : une fois le
   * déplacement et le zoom compensés, on retrouve l'image d'avant. Un glissé, une webcam qui
   * s'agrandit jusqu'à remplir l'écran (transition « déplacement » d'un logiciel de direct) déplacent
   * aussi l'image, mais ce qui arrive est une autre image. Au-delà d'une demi-seconde, les petites
   * erreurs de la compensation s'additionnent et le décor sort du cadre : il faut alors une image
   * d'arrivée franchement différente pour ne plus croire la caméra.
   */
  const cameraExplains = (i: number, j: number) => {
    if (netMotion(i, j) < 6) return false;
    const m = residual(i, j);
    if (frames[j].t - frames[i].t > 0.5 + 1e-6) return m.u < 0.45 || m.uLow < 0.33;
    return m.u < P.cutMin || m.uLow < P.cutMin * 0.8;
  };

  // Changement habituel autour de chaque image (± 1 s, sans les 2 images les plus proches).
  const W = Math.max(6, span(1));
  const usualAt = (i: number) => {
    const vals: number[] = [];
    for (let j = Math.max(1, i - W); j <= Math.min(n - 1, i + W); j++) if (Math.abs(j - i) > 2) vals.push(u[j]);
    const med = medianOf(vals);
    const mad = medianOf(vals.map((v) => Math.abs(v - med))) * 1.4826;
    return { med, mad };
  };

  const rejected: Rejected[] = [];
  const boundaries: ShotBoundary[] = [];

  // ---------- 1. Fondus par un aplat (noir, blanc, couleur unie) ----------
  const FLAT_STD = 0.03;
  const fades: { from: number; to: number; r0: number; r1: number }[] = [];
  for (let i = 0; i < n; ) {
    if (frames[i].std >= FLAT_STD) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < n && frames[j + 1].std < FLAT_STD) j++;
    // Aplat au tout début ou à la toute fin de l'extrait : ouverture / fermeture, pas un changement de plan.
    if (i > 0 && j < n - 1) {
      let a = i;
      // Fondu sortant : le contraste baisse progressivement (même contenu, sans coupure).
      while (a > 1 && i - a < span(3) && frames[a - 1].std > frames[a].std * 1.015 + 0.001 && u[a] < 0.5) a--;
      let b = j;
      while (b < n - 2 && b - j < span(3) && frames[b + 1].std > frames[b].std * 1.015 + 0.001 && u[b + 1] < 0.5) b++;
      let minStd = 1;
      for (let k = i; k <= j; k++) minStd = Math.min(minStd, frames[k].std);
      // Un vrai fondu passe par une image presque unie, entre des images contrastées.
      const contrasted = Math.max(frames[a - 1]?.std ?? 0, frames[b + 1]?.std ?? 0) >= 0.06;
      if (j === i && diff(i - 1, j + 1) < P.cutMin) rejected.push({ t: frames[i].t, reason: "glitch", change: u[i] });
      else if (minStd <= 0.02 && contrasted) fades.push({ from: a, to: b, r0: i, r1: j });
    }
    i = j + 1;
  }
  for (const f of fades) {
    const c = Math.ceil((f.r0 + f.r1) / 2);
    const m = (frames[f.r0].mean + frames[f.r1].mean) / 2;
    boundaries.push({
      t: frames[c].t,
      frame: c,
      kind: m < 0.3 ? "fade-black" : m > 0.7 ? "fade-white" : "fade",
      from: frames[f.from].t,
      to: frames[f.to].t,
      confidence: 0.95,
      evidence: { change: 1, usual: 0 },
    });
  }
  const inFade = (i: number, margin = 2) => fades.some((f) => i >= f.from - margin && i <= f.to + margin);

  // ---------- 2. Coupures franches ----------
  const cuts: ShotBoundary[] = [];
  const candidates: { i: number; usual: number; jump: boolean }[] = [];
  for (let i = 1; i < n; i++) {
    const minimum = P.jumpMin > 0 ? Math.min(P.jumpMin, P.cutMin) : P.cutMin;
    if (u[i] < minimum) continue;
    let peak = true;
    for (let j = Math.max(1, i - 2); j <= Math.min(n - 1, i + 2); j++) if (u[j] > u[i] || (u[j] === u[i] && j < i)) peak = false;
    if (!peak) continue;
    const { med, mad } = usualAt(i);
    const sharp = u[i] >= P.cutMin && u[i] >= P.cutRatio * Math.max(med, 0.02) && u[i] - med >= P.cutZ * Math.max(mad, 0.012);
    // Très net même sur un contenu agité (jeu rapide) : changement énorme et bien au-dessus.
    const obvious = u[i] >= 0.55 && u[i] - med >= 0.3 && uLow[i] >= 0.35;
    // Coupure discrète dans un plan calme (« jump cut ») : rien ne bougeait, tout saute d'un coup.
    // (pas pendant un mouvement de caméra qui démarre : panoramique, zoom)
    const still = (j: number) => j >= n || (Math.hypot(tx[j], ty[j]) < 1.5 && Math.abs(zoom[j]) * (LUMA_W / 2) < 1.5);
    const jump =
      P.jumpMin > 0 &&
      u[i] >= P.jumpMin &&
      u[i] >= 6 * Math.max(med, 0.004) &&
      u[i] - med >= 10 * Math.max(mad, 0.004) &&
      // (plusieurs blocs : pas un détail, un texte ou un bouton qui change dans un coin)
      changedBlocks[i] >= P.jumpBlocks &&
      still(i + 1) &&
      still(i - 1);
    if (!sharp && !obvious && !jump) {
      if (u[i] >= P.cutMin * 1.3) rejected.push({ t: frames[i].t, reason: "motion", change: u[i] });
      continue;
    }
    if (inFade(i)) continue;
    candidates.push({ i, usual: med, jump: !sharp && !obvious });
  }
  // Flash (ou image surexposée, objet devant l'objectif) : la luminosité saute puis tout revient
  // comme avant en moins d'une demi-seconde : ni l'aller ni le retour ne sont des coupures.
  const flashes = new Set<number>();
  for (let k = 0; k < candidates.length; k++) {
    const i = candidates[k].i;
    if (Math.abs(frames[i].mean - frames[i - 1].mean) < 0.1) continue;
    for (let m = k + 1; m < candidates.length && frames[candidates[m].i].t - frames[i].t <= 0.5; m++) {
      const j = candidates[m].i;
      if (diff(i - 1, j, searchAt(j)) < P.cutMin * 0.75) {
        flashes.add(i);
        flashes.add(j);
        rejected.push({ t: frames[i].t, reason: "flash", change: u[i] });
        break;
      }
    }
  }
  const q = Math.max(2, span(0.15));
  for (let k = 0; k < candidates.length; k++) {
    const { i, usual, jump } = candidates[k];
    if (flashes.has(i)) continue;
    const nextI = candidates[k + 1]?.i ?? n;
    const prevI = candidates[k - 1]?.i ?? 0;
    // L'image d'après reste-t-elle différente de celle d'avant ?
    const after = Math.min(n - 1, i + Math.max(0, Math.min(q, nextI - i - 1)));
    const before = Math.max(0, i - 1 - Math.max(0, Math.min(q, i - 1 - prevI)));
    // Changement de lumière (extinction, flash, exposition) : même dessin, autre luminosité.
    if (relit(i - 1, i)) {
      rejected.push({ t: frames[i].t, reason: "light", change: u[i] });
      continue;
    }
    const s = searchAt(i);
    const persist = Math.min(after > i ? diff(i - 1, after, s) : u[i], before < i - 1 ? diff(before, i, s) : u[i]);
    if (persist < (jump ? 0.5 * u[i] : Math.max(Math.min(P.cutMin, u[i]) * 0.7, 0.45 * u[i]))) {
      rejected.push({ t: frames[i].t, reason: "flash", change: u[i] });
      continue;
    }
    // Saccade d'un direct (images répétées juste avant, puis le sujet seul « saute », le fond ne
    // change pas) : pas un changement de plan.
    if (u[i] < 0.4 && uLow[i] < 0.1) {
      let reps = 0;
      for (let j = Math.max(1, i - 3); j < i; j++) reps += repeated[j];
      if (reps >= 1) {
        rejected.push({ t: frames[i].t, reason: "stutter", change: u[i] });
        continue;
      }
    }
    cuts.push({
      t: frames[i].t,
      frame: i,
      kind: "cut",
      confidence: clamp01(0.5 + (Math.min(u[i], persist) - Math.min(P.cutMin, u[i])) * 1.3 + (u[i] >= P.cutMin ? 0.1 : 0)),
      evidence: { change: u[i], usual, persist },
    });
  }

  // ---------- 3. Fondus enchaînés et transitions progressives ----------
  // Candidats : la couleur d'ensemble change beaucoup entre i − w et i + w (pic local), sans
  // coupure franche au milieu (c'est alors elle qui expliquerait le changement).
  const halfWidths = [...new Set([0.15, 0.3, 0.5, 0.75, 1.1].map((s) => Math.max(2, span(s))))];
  const gradual: { a: number; b: number; explained: number; mixed: number; stagger: number; change: number; A?: number; B?: number }[] = [];
  /**
   * Étendue d'une transition confirmée dans la fenêtre [A, B] : part de l'image d'arrivée mesurée
   * pixel à pixel (distance à A et à B), qui progresse régulièrement pendant un fondu ou un volet.
   */
  const extent = (A: number, B: number, a: number, b: number) => {
    const share: number[] = [];
    for (let j = A; j <= B; j++) {
      let dA = 0;
      let dB = 0;
      const m = frames[j].lum;
      const la = frames[A].lum;
      const lb = frames[B].lum;
      for (let k = 0; k < m.length; k++) {
        dA += Math.abs(m[k] - la[k]);
        dB += Math.abs(m[k] - lb[k]);
      }
      share.push(dA + dB > 0 ? dA / (dA + dB) : 0);
    }
    let back = 0;
    for (let k = 1; k < share.length; k++) back += Math.max(0, share[k - 1] - share[k]);
    if (back > 0.2) return { a, b };
    let ka = 1;
    while (ka < share.length - 2 && share[ka] < 0.06) ka++;
    let kb = share.length - 2;
    while (kb > ka && share[kb] > 0.94) kb--;
    return { a: Math.min(a, A + ka), b: Math.max(b, A + kb) };
  };
  const agitation = (from: number, to: number) => {
    const vals: number[] = [];
    for (let j = Math.max(1, Math.round(from)); j <= Math.min(n - 1, Math.round(to)); j++) vals.push(u[j]);
    return medianOf(vals);
  };
  const spikeIn = (from: number, to: number) => {
    let max = 0;
    for (let j = Math.max(1, from); j <= Math.min(n - 1, to); j++) max = Math.max(max, u[j]);
    return max;
  };
  for (const w of halfWidths) {
    const g = new Float32Array(n);
    for (let i = w; i < n - w; i++)
      g[i] = 0.5 * Math.min(1, gridDistance(frames[i - w].grid, frames[i + w].grid) * 4) + 0.5 * hsDistance(frames[i - w].hs, frames[i + w].hs);
    for (let i = w; i < n - w; i++) {
      if (g[i] < 0.1) continue;
      let peak = true;
      for (let j = Math.max(w, i - w); j <= Math.min(n - w - 1, i + w); j++) if (g[j] > g[i] || (g[j] === g[i] && j < i)) peak = false;
      if (!peak || inFade(i, w)) continue;
      const A = i - w;
      const B = i + w;
      if (gradual.some((x) => A <= x.b && B >= x.a)) continue;
      if (spikeIn(A + 1, B) >= 0.5 || cuts.some((c) => c.frame > A && c.frame <= B)) continue;
      // La caméra s'est déplacée (panoramique, zoom) : c'est le mouvement qui change l'image.
      if (cameraExplains(A, B)) continue;
      // La lumière seule a changé.
      if (relit(A, B)) continue;
      // Contenu très agité des deux côtés (jeu, foule) : un mélange n'y est pas mesurable.
      if (agitation(A - W / 2, A) >= 0.08 && agitation(B, B + W / 2) >= 0.08) continue;
      const prof = transitionProfile(frames, A, B);
      if (prof.change < P.gradualMin || !prof.at.length) continue;
      const between = prof.at.map((_, k) => k).filter((k) => prof.alpha[k] > 0.15 && prof.alpha[k] < 0.85 && prof.explained[k] >= 0.5);
      const meanExplained = prof.explained.reduce((s, x) => s + x, 0) / prof.explained.length;
      let back = 0;
      let jump = 0;
      for (let k = 1; k < prof.alpha.length; k++) {
        back += Math.max(0, prof.alpha[k - 1] - prof.alpha[k]);
        jump = Math.max(jump, prof.alpha[k] - prof.alpha[k - 1]);
      }
      const covers = prof.alpha[0] <= 0.3 && prof.alpha[prof.alpha.length - 1] >= 0.7;
      // Changement progressif rapide entre deux plans calmes (ouverture en cercle, volet rapide) :
      // les blocs basculent vite, mais un à un et sans retour, et la caméra ne bouge pas.
      if (
        covers &&
        jump > 0.6 &&
        prof.change >= Math.max(P.gradualMin, 0.33) &&
        prof.monotone >= 0.9 &&
        netMotion(A, B) < 4 &&
        agitation(A - W / 2, A) <= 0.03 &&
        agitation(B, B + W / 2) <= 0.03
      ) {
        let kj = 1;
        while (kj < prof.alpha.length - 1 && prof.alpha[kj] - prof.alpha[kj - 1] <= 0.6) kj++;
        const a = Math.max(A + 1, prof.at[kj - 1] - 1);
        const b = Math.min(B - 1, prof.at[kj] + 1);
        // Vrai si l'image ne saute pas d'un coup (pas de coupure franche) : changement image par image modéré.
        if (spikeIn(a, b + 1) < P.cutMin && frames[b].t - frames[a].t >= 0.1) {
          gradual.push({ a, b, explained: meanExplained, mixed: 0, stagger: 1, change: prof.change, A, B });
          continue;
        }
      }
      if (between.length < 2 || meanExplained < P.explainMin || back > 0.3 || jump > 0.6 || !covers || prof.monotone < 0.75) continue;
      const mixedShare = between.reduce((s, k) => s + prof.mixed[k], 0) / between.length;
      // Peu de mélange : les blocs basculent un à un (volet) — sinon, ce n'est ni un fondu ni un volet.
      if (mixedShare < 0.35 && prof.stagger < 0.08 && between.length < 3) continue;
      // Étendue réelle : de la première image qui quitte A à la dernière avant B.
      let ka = 0;
      while (ka < prof.alpha.length - 1 && prof.alpha[ka] < 0.1) ka++;
      let kb = prof.alpha.length - 1;
      while (kb > ka && prof.alpha[kb] > 0.9) kb--;
      // Les blocs basculent vite quand une image est bien plus contrastée que l'autre : avec des
      // preuves nettes (images très différentes, presque tout expliqué), l'étendue se mesure aussi
      // pixel à pixel ; sinon une bascule trop rapide n'est pas une transition.
      // Aucune image ne saute (pas de coupure franche dans la fenêtre) : le changement est bien
      // progressif, même si les blocs basculent vite (une webcam qui s'agrandit jusqu'à remplir
      // l'écran couvre les blocs un à un).
      const quick = frames[prof.at[kb]].t - frames[prof.at[ka]].t < 0.2 - 1e-6;
      const strong = (prof.change >= P.gradualMin + 0.1 && meanExplained >= P.explainMin + 0.1) || spikeIn(A + 1, B) < P.cutMin * 0.5;
      const { a, b } = quick && !strong ? { a: prof.at[ka], b: prof.at[kb] } : extent(A, B, prof.at[ka], prof.at[kb]);
      // Un passage en quelques images : coupure franche (étape 3), pas une transition.
      if (frames[b].t - frames[a].t < 0.2 - 1e-6 || b - a < 3) continue;
      gradual.push({
        a,
        b,
        explained: meanExplained,
        mixed: mixedShare,
        stagger: prof.stagger,
        change: prof.change,
        A,
        B,
      });
    }
  }
  // Transitions rapides que le modèle de mélange ne mesure pas (images sombres ou peu
  // structurées, animations) : le changement s'accumule sur quelques images de suite, chacune un
  // peu au-dessus de l'habituel, et l'image d'après n'a plus rien à voir avec celle d'avant, sur
  // toute sa surface (comparaison « en deux temps » : Zhang et al.).
  for (let i = 1; i < n; ) {
    const { med } = usualAt(i);
    const elevated = (j: number) => j < n && u[j] >= Math.max(0.03, 3 * Math.max(med, 0.01));
    if (!elevated(i)) {
      i++;
      continue;
    }
    let j = i;
    while (elevated(j + 1) && j - i < span(1.5)) j++;
    const A = i - 1;
    const B = Math.min(n - 1, j);
    let sum = 0;
    for (let k = i; k <= j; k++) sum += u[k];
    const free = !cuts.some((c) => c.frame >= i && c.frame <= j + 1) && !gradual.some((g) => A <= g.b + 2 && B >= g.a - 2) && !inFade(i);
    if (free && j - i >= 2 && sum >= P.cutMin * 1.5 && med <= 0.05 && !cameraExplains(A, B) && !relit(A, B)) {
      const m = residual(A, B);
      if (m.u >= P.cutMin && m.uLow >= P.cutMin * 0.8) {
        gradual.push({ a: i, b: j, explained: 0.7, mixed: 0.5, stagger: 0, change: m.u });
      }
    }
    i = j + 1;
  }
  for (const g of gradual)
    if (g.A !== undefined && g.B !== undefined) {
      const e = extent(g.A, g.B, g.a, g.b);
      g.a = e.a;
      g.b = e.b;
    }
  // Deux morceaux d'une même transition (fenêtres différentes) : réunis.
  gradual.sort((x, y) => x.a - y.a);
  for (let k = 0; k + 1 < gradual.length; ) {
    const x = gradual[k];
    const y = gradual[k + 1];
    if (frames[y.a].t - frames[x.b].t <= 0.25) {
      gradual[k] = { ...(x.explained >= y.explained ? x : y), a: x.a, b: Math.max(x.b, y.b) };
      gradual.splice(k + 1, 1);
    } else k++;
  }
  for (const g of gradual) {
    const c = Math.ceil((g.a + g.b) / 2);
    let dip = 1;
    for (let k = g.a; k <= g.b; k++) dip = Math.min(dip, frames[k].std);
    const sides = Math.min(frames[Math.max(0, g.a - 1)].std, frames[Math.min(n - 1, g.b + 1)].std);
    boundaries.push({
      t: frames[c].t,
      frame: c,
      kind: dip < 0.6 * sides && frames[c].mean < 0.3 ? "fade-black" : g.mixed < 0.35 && g.stagger >= 0.12 ? "wipe" : "dissolve",
      from: frames[g.a].t,
      to: frames[g.b].t,
      confidence: clamp01(0.45 + (g.explained - P.explainMin) * 1.5 + (g.change - P.gradualMin)),
      evidence: { change: g.change, usual: 0, explained: g.explained },
    });
  }
  for (const c of cuts) if (!gradual.some((g) => c.frame >= g.a - 2 && c.frame <= g.b + 2)) boundaries.push(c);

  // ---------- 3 bis. Transitions animées (« stinger » d'un logiciel de direct, volet rapide) ----------
  // Un graphisme balaie l'image, la scène change dessous, puis il repart : deux changements qui
  // s'étalent chacun sur plusieurs images, autour d'un « plan » de moins d'une seconde. Ce n'est
  // pas un plan mais une seule transition (sinon le cadrage changerait deux fois, net).
  // (deux transitions progressives séparées par un vrai plan court restent deux : il faut au moins
  // un changement « coupure » étalé, celui d'un graphisme qui passe vite)
  const smearedCut = (b: ShotBoundary) => {
    if (b.from !== undefined) return false;
    let around = 0;
    for (let j = b.frame - 3; j <= b.frame + 3; j++) if (j > 0 && j < n && j !== b.frame && u[j] >= Math.max(0.08, 0.4 * u[b.frame])) around++;
    return around >= 2;
  };
  const animated = (x: ShotBoundary, y: ShotBoundary) =>
    (smearedCut(x) || x.from !== undefined) && (smearedCut(y) || y.from !== undefined) && (smearedCut(x) || smearedCut(y));
  const busyAt = (j: number) => j > 0 && j < n && u[j] >= Math.max(0.05, 3 * Math.max(usualAt(j).med, 0.01));
  boundaries.sort((x, y) => x.t - y.t);
  for (let k = 0; k + 1 < boundaries.length; ) {
    const x = boundaries[k];
    const y = boundaries[k + 1];
    const between = (y.from ?? y.t) - (x.to ?? x.t);
    if (between >= 1 - 1e-6 || !animated(x, y)) {
      k++;
      continue;
    }
    let a = x.from !== undefined ? frames.findIndex((f) => f.t >= x.from! - 1e-6) : x.frame;
    while (x.from === undefined && a - 1 > 0 && busyAt(a - 1) && x.frame - (a - 1) <= span(0.5)) a--;
    let b = y.to !== undefined ? frames.findIndex((f) => f.t >= y.to! - 1e-6) : y.frame;
    while (y.to === undefined && b + 1 < n && busyAt(b + 1) && b + 1 - y.frame <= span(0.5)) b++;
    const c = Math.round((a + b) / 2);
    boundaries.splice(k, 2, {
      t: frames[c].t,
      frame: c,
      kind: "wipe",
      from: frames[Math.max(0, a - 1)].t,
      to: frames[b].t,
      confidence: Math.max(x.confidence, y.confidence),
      evidence: { change: Math.max(x.evidence.change, y.evidence.change), usual: 0 },
    });
  }

  // ---------- 4. Plans trop courts : sans preuve forte, la coupure la moins sûre est retirée ----------
  boundaries.sort((x, y) => x.t - y.t);
  const startOf = (b: ShotBoundary) => b.to ?? b.t;
  const endOf = (b: ShotBoundary) => b.from ?? b.t;
  for (let changed = true; changed; ) {
    changed = false;
    for (let k = 0; k + 1 < boundaries.length; k++) {
      const x = boundaries[k];
      const y = boundaries[k + 1];
      const len = endOf(y) - startOf(x);
      const strong = x.confidence >= 0.8 && y.confidence >= 0.8;
      if (len >= P.minShot - 1e-6 || (strong && len >= P.minShotStrong - 1e-6)) continue;
      const drop = x.confidence < y.confidence ? k : k + 1;
      rejected.push({ t: boundaries[drop].t, reason: "short", change: boundaries[drop].evidence.change });
      boundaries.splice(drop, 1);
      changed = true;
      break;
    }
  }

  // ---------- 5. Incrustations : une zone change d'un coup, le reste continue ----------
  const busy = new Uint8Array(n);
  for (const b of boundaries) {
    const from = b.from !== undefined ? frames.findIndex((f) => f.t >= b.from! - 1e-6) : b.frame;
    const to = b.to !== undefined ? frames.findIndex((f) => f.t >= b.to! - 1e-6) : b.frame;
    for (let i = Math.max(0, from - 3); i <= Math.min(n - 1, to + 3); i++) busy[i] = 1;
  }
  const insets = detectInsets(frames, u, uLow, P.insetShare, busy, fps);

  rejected.sort((x, y) => x.t - y.t);
  return { boundaries, insets, rejected, fps, change: u };
}

/** Changements d'une zone de l'image seulement (webcam retirée ou remise, fenêtre qui change). */
function detectInsets(
  frames: readonly FrameFeatures[],
  u: Float32Array,
  uLow: Float32Array,
  share: number,
  busy: Uint8Array,
  fps: number,
): InsetChange[] {
  const n = frames.length;
  const k = Math.max(2, Math.round(0.1 * fps));
  const W = Math.max(6, Math.round(fps));
  const minCells = Math.ceil(share * GRID_CELLS);
  const meanGrid = (from: number, to: number) => {
    const out = new Float32Array(GRID_CELLS * 3);
    let c = 0;
    for (let j = Math.max(0, from); j <= Math.min(n - 1, to); j++) {
      const g = frames[j].grid;
      for (let x = 0; x < out.length; x++) out[x] += g[x];
      c++;
    }
    for (let x = 0; x < out.length; x++) out[x] /= Math.max(1, c);
    return out;
  };
  const cellDelta = (a: Float32Array, b: Float32Array, m: number) =>
    (Math.abs(a[m * 3] - b[m * 3]) + Math.abs(a[m * 3 + 1] - b[m * 3 + 1]) + Math.abs(a[m * 3 + 2] - b[m * 3 + 2])) / 3;
  const out: InsetChange[] = [];
  for (let i = 3 * k; i < n - 2 * k; i++) {
    if (busy[i] || uLow[i] >= 0.15) continue;
    // Saut d'un coup sur assez de cases, entre deux images voisines.
    let jumped = 0;
    for (let m = 0; m < GRID_CELLS; m++) if (cellDelta(frames[i - 1].grid, frames[i].grid, m) >= 0.08) jumped++;
    if (jumped < minCells) continue;
    const before = meanGrid(i - k, i - 1);
    const after = meanGrid(i, i + k - 1);
    // Variation habituelle de chaque case autour (sauts d'une image à la suivante, ± 1 s).
    const usual = new Float32Array(GRID_CELLS);
    const vals: number[][] = Array.from({ length: GRID_CELLS }, () => []);
    for (let j = Math.max(1, i - W); j <= Math.min(n - 1, i + W); j += 2)
      if (Math.abs(j - i) > 2) for (let m = 0; m < GRID_CELLS; m++) vals[m].push(cellDelta(frames[j - 1].grid, frames[j].grid, m));
    for (let m = 0; m < GRID_CELLS; m++) usual[m] = medianOf(vals[m]);
    const cells: number[] = [];
    for (let m = 0; m < GRID_CELLS; m++) {
      const c = cellDelta(before, after, m);
      if (c >= 0.1 && c >= 4 * Math.max(usual[m], 0.01) && cellDelta(frames[i - 1].grid, frames[i].grid, m) >= 0.6 * c) cells.push(m);
    }
    if (cells.length < minCells || cells.length > GRID_CELLS * 0.85) continue;
    // La zone reste changée (pas un objet qui passe).
    const farBefore = meanGrid(i - 3 * k, i - 2 * k);
    const farAfter = meanGrid(i + k, i + 2 * k);
    if (gridDistance(farBefore, farAfter, cells) < 0.6 * gridDistance(before, after, cells)) continue;
    const strength = gridDistance(before, after, cells);
    const last = out[out.length - 1];
    if (last && i - last.frame <= 2 * k) {
      if (strength > last.change) out[out.length - 1] = { t: frames[i].t, frame: i, cells, change: strength };
      continue;
    }
    out.push({ t: frames[i].t, frame: i, cells, change: strength });
  }
  return out;
}
