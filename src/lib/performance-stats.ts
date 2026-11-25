/**
 * Comparer les notes de Clips Studio aux performances réelles, sans conclure trop vite.
 *
 * Principes (les mêmes que ceux affichés dans la page Performances) :
 * - On compare des clips d'un même créateur, sur une même plateforme (TikTok, Reels et Shorts
 *   ne comptent pas les vues de la même façon), et seulement des relevés d'au moins MIN_AGE_DAYS
 *   jours (avant, les chiffres bougent encore beaucoup).
 * - Les liens sont mesurés par corrélation de rangs (Spearman) : insensible aux quelques clips
 *   « viraux » qui écraseraient une moyenne. Chaque résultat est donné avec son intervalle de
 *   confiance à 95 % et le nombre de clips : avec peu de clips, l'intervalle est large et la page
 *   le dit.
 * - Rien n'est annoncé sous un minimum de clips (MIN_CLIPS_*). Pour les 7 critères, testés
 *   ensemble, les probabilités sont corrigées (méthode de Holm) : sinon, à force de tester,
 *   on finit toujours par trouver un « lien » dû au hasard.
 * - Une corrélation n'est pas une cause : un critère qui va avec plus de vues peut simplement
 *   accompagner autre chose (le sujet de la vidéo, l'heure de publication, la croissance du compte).
 * - Pondérations personnelles : studyAllPlatforms() étudie un ajustement prudent (borné, rétréci
 *   quand il y a peu de données) et ne le retient que s'il aurait mieux classé les clips de vidéos
 *   qu'il n'avait pas vues (validation croisée par vidéo). Il ne sert à noter que si l'utilisateur
 *   l'active (Préférences › IA, désactivé par défaut).
 *
 * Calculs purs (tests/performance.test.ts).
 */
import { CRITERIA, type CriterionId } from "./ai/editorial";
import { ageDays, metricValue, MIN_AGE_DAYS, PLATFORMS, type MetricId, type PerformanceEntry, type Platform } from "./performance";

// ---------- Seuils ----------

/** Clips nécessaires pour montrer le lien entre la note et les résultats. */
export const MIN_CLIPS_SCORE = 8;
/** À partir de ce nombre, un lien net (p < 0,05) est présenté comme établi, pas seulement indicatif. */
export const SOLID_CLIPS = 20;
/** Clips notés par la grille éditoriale nécessaires pour étudier les critères un à un. */
export const MIN_CLIPS_CRITERIA = 15;
/** Étude des pondérations personnalisées : clips et vidéos différentes nécessaires. */
export const MIN_CLIPS_WEIGHTS = 30;
export const MIN_PROJECTS_WEIGHTS = 3;
/** Un lien plus faible que ceci n'est jamais mis en avant, même « significatif ». */
export const MIN_RHO = 0.3;
/** Variation maximale d'une pondération proposée (±30 % de sa valeur). */
export const MAX_WEIGHT_SHIFT = 0.3;
/** Gain minimal de classement (corrélation) exigé en validation croisée pour proposer des pondérations. */
export const MIN_GAIN = 0.05;

// ---------- Outils statistiques ----------

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Rangs (1 = plus petite valeur), ex aequo au rang moyen. */
export function ranks(values: readonly number[]): number[] {
  const order = values.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(values.length);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j + 1 < order.length && order[j + 1][0] === order[i][0]) j++;
    const rank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) out[order[k][1]] = rank;
    i = j + 1;
  }
  return out;
}

/** Corrélation de Pearson ; null si une des séries ne varie pas. */
export function pearson(x: readonly number[], y: readonly number[]): number | null {
  const n = x.length;
  if (n < 3 || y.length !== n) return null;
  const mx = x.reduce((s, v) => s + v, 0) / n;
  const my = y.reduce((s, v) => s + v, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (x[i] - mx) * (y[i] - my);
    sxx += (x[i] - mx) ** 2;
    syy += (y[i] - my) ** 2;
  }
  if (sxx < 1e-12 || syy < 1e-12) return null;
  return Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy)));
}

/** Corrélation de rangs de Spearman (-1 à 1) ; null si une des séries ne varie pas. */
export function spearman(x: readonly number[], y: readonly number[]): number | null {
  return pearson(ranks(x), ranks(y));
}

function logGamma(z: number): number {
  // Approximation de Lanczos (précision largement suffisante ici).
  const g = 7;
  const c = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
    12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  z -= 1;
  let x = c[0];
  for (let i = 1; i < g + 2; i++) x += c[i] / (z + i);
  const tt = z + g + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(tt) - tt + Math.log(x);
}

/** Fraction continue de la fonction bêta incomplète (Numerical Recipes, betacf). */
function betaContinuedFraction(a: number, b: number, x: number): number {
  const EPS = 1e-12;
  const TINY = 1e-300;
  let c = 1;
  let d = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(d) < TINY) d = TINY;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 300; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < TINY) d = TINY;
    c = 1 + aa / c;
    if (Math.abs(c) < TINY) c = TINY;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1));
    d = 1 + aa * d;
    if (Math.abs(d) < TINY) d = TINY;
    c = 1 + aa / c;
    if (Math.abs(c) < TINY) c = TINY;
    d = 1 / d;
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) < EPS) break;
  }
  return h;
}

/** Fonction bêta incomplète régularisée I_x(a, b). */
export function incompleteBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2)
    ? (front * betaContinuedFraction(a, b, x)) / a
    : 1 - (front * betaContinuedFraction(b, a, 1 - x)) / b;
}

/**
 * Probabilité d'obtenir une corrélation au moins aussi forte par hasard, s'il n'y avait aucun lien
 * (test bilatéral, loi de Student à n − 2 degrés de liberté).
 */
export function correlationPValue(r: number, n: number): number {
  if (n < 4) return 1;
  const df = n - 2;
  if (Math.abs(r) >= 1) return 0;
  const tStat = (r * Math.sqrt(df)) / Math.sqrt(1 - r * r);
  return incompleteBeta(df / (df + tStat * tStat), df / 2, 0.5);
}

/**
 * Intervalle de confiance à 95 % d'une corrélation de Spearman (transformation de Fisher,
 * erreur type 1,06 / √(n − 3) de Fieller, Hartley et Pearson).
 */
export function correlationInterval(r: number, n: number): [number, number] {
  if (n < 5) return [-1, 1];
  const z = Math.atanh(Math.max(-0.999999, Math.min(0.999999, r)));
  const se = 1.06 / Math.sqrt(n - 3);
  return [Math.tanh(z - 1.96 * se), Math.tanh(z + 1.96 * se)];
}

/** Correction de Holm pour plusieurs tests faits ensemble (probabilités ajustées, même ordre). */
export function holm(pValues: readonly number[]): number[] {
  const order = pValues.map((p, i) => [p, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(pValues.length);
  let running = 0;
  order.forEach(([p, i], k) => {
    running = Math.max(running, Math.min(1, (pValues.length - k) * p));
    out[i] = running;
  });
  return out;
}

/** Part des valeurs strictement inférieures (ex aequo comptés pour moitié), de 0 à 1. */
export function percentileRank(value: number, values: readonly number[]): number {
  if (values.length <= 1) return 0.5;
  let below = 0;
  let equal = 0;
  for (const v of values) {
    if (v < value) below++;
    else if (v === value) equal++;
  }
  return (below + (equal - 1) / 2) / (values.length - 1);
}

// ---------- Sélection des relevés ----------

/** Relevés comparables : même plateforme, assez anciens, indicateur renseigné. */
export function comparable(entries: readonly PerformanceEntry[], platform: Platform, metric: MetricId): PerformanceEntry[] {
  return entries.filter((e) => e.platform === platform && ageDays(e) >= MIN_AGE_DAYS && metricValue(e, metric) !== null);
}

/** Relevés trop récents de la plateforme (montrés, mais exclus des comparaisons). */
export function tooRecent(entries: readonly PerformanceEntry[], platform: Platform): number {
  return entries.filter((e) => e.platform === platform && ageDays(e) < MIN_AGE_DAYS).length;
}

/** Âges des relevés très différents (le plus ancien a plus de 3 fois l'âge du plus récent, et 14 jours d'écart) ? */
export function unevenAges(entries: readonly PerformanceEntry[]): { min: number; max: number } | null {
  if (entries.length < 2) return null;
  const ages = entries.map(ageDays);
  const min = Math.min(...ages);
  const max = Math.max(...ages);
  return max > 3 * Math.max(1, min) && max - min >= 14 ? { min, max } : null;
}

// ---------- Lien entre une note et un indicateur ----------

export type Strength = "none" | "weak" | "moderate" | "strong";
export type Verdict =
  /** Pas assez de clips pour dire quoi que ce soit. */
  | "not-enough"
  /** La note (ou la sous-note) est presque la même pour tous les clips : rien à comparer. */
  | "no-variation"
  /** Rien de net : le hasard explique aussi bien ce qu'on voit. */
  | "no-clear-link"
  /** Tendance à confirmer : assez nette sur ces clips, mais pas assez pour conclure. */
  | "lead"
  /** Lien net sur ces clips (sans dire pourquoi : ce n'est pas une preuve de cause). */
  | "signal";

export interface Association {
  n: number;
  /** Nombre de clips nécessaire pour cette analyse. */
  needed: number;
  rho: number | null;
  interval: [number, number] | null;
  /** Probabilité d'un tel lien par hasard (corrigée pour les critères). */
  p: number | null;
  verdict: Verdict;
  strength: Strength | null;
}

export function strengthOf(rho: number): Strength {
  const a = Math.abs(rho);
  return a < 0.2 ? "none" : a < 0.4 ? "weak" : a < 0.6 ? "moderate" : "strong";
}

function associate(x: number[], y: number[], needed: number, solidAt: number, adjustP?: (p: number) => number): Association {
  const n = x.length;
  if (n < needed) return { n, needed, rho: null, interval: null, p: null, verdict: "not-enough", strength: null };
  if (new Set(x).size < 3) return { n, needed, rho: null, interval: null, p: null, verdict: "no-variation", strength: null };
  const rho = spearman(x, y);
  if (rho === null) return { n, needed, rho: null, interval: null, p: null, verdict: "no-variation", strength: null };
  const raw = correlationPValue(rho, n);
  const p = adjustP ? adjustP(raw) : raw;
  const strong = Math.abs(rho) >= MIN_RHO;
  const verdict: Verdict =
    strong && p < 0.05 && n >= solidAt ? "signal" : strong && raw < 0.1 ? "lead" : "no-clear-link";
  return { n, needed, rho, interval: correlationInterval(rho, n), p, verdict, strength: strengthOf(rho) };
}

/** La note initiale va-t-elle avec l'indicateur choisi, sur les clips comparables de la plateforme ? */
export function scoreAssociation(entries: readonly PerformanceEntry[], platform: Platform, metric: MetricId): Association {
  const rows = comparable(entries, platform, metric).filter((e) => e.snapshot.score);
  return associate(
    rows.map((e) => e.snapshot.score!.score),
    rows.map((e) => metricValue(e, metric)!),
    MIN_CLIPS_SCORE,
    SOLID_CLIPS,
  );
}

/** Relevés notés par la grille éditoriale complète (les 7 sous-notes). */
export function withCriteria(entries: readonly PerformanceEntry[]): PerformanceEntry[] {
  return entries.filter(
    (e) => e.snapshot.score?.basis === "editorial" && CRITERIA.every((c) => typeof e.snapshot.score?.criteria?.[c.id] === "number"),
  );
}

export interface CriterionAssociation extends Association {
  id: CriterionId;
  weight: number;
}

/** Chaque critère de la grille, comparé à l'indicateur (probabilités corrigées pour 7 tests). */
export function criteriaAssociations(entries: readonly PerformanceEntry[], platform: Platform, metric: MetricId): CriterionAssociation[] {
  const rows = withCriteria(comparable(entries, platform, metric));
  const y = rows.map((e) => metricValue(e, metric)!);
  const xs = CRITERIA.map((c) => rows.map((e) => e.snapshot.score!.criteria![c.id]!));
  // Probabilités brutes de chaque critère, puis correction de Holm sur l'ensemble.
  const raws = xs.map((x) => {
    const r = rows.length >= MIN_CLIPS_CRITERIA && new Set(x).size >= 3 ? spearman(x, y) : null;
    return r === null ? 1 : correlationPValue(r, rows.length);
  });
  const adjusted = holm(raws);
  return CRITERIA.map((c, i) => ({
    id: c.id,
    weight: c.weight,
    ...associate(xs[i], y, MIN_CLIPS_CRITERIA, MIN_CLIPS_CRITERIA, () => adjusted[i]),
  }));
}

// ---------- Un clip face aux autres clips du créateur ----------

export interface Standing {
  /** Valeur du clip divisée par la médiane des clips comparables (1 = comme d'habitude). */
  vsMedian: number | null;
  /** Rang parmi les clips comparables (0 = le plus faible, 1 = le meilleur). */
  percentile: number | null;
  /** Nombre de clips comparés. */
  n: number;
}

export function standing(entry: PerformanceEntry, entries: readonly PerformanceEntry[], metric: MetricId): Standing {
  const value = metricValue(entry, metric);
  const pool = comparable(entries, entry.platform, metric);
  if (value === null || pool.length < 3) return { vsMedian: null, percentile: null, n: pool.length };
  const values = pool.map((e) => metricValue(e, metric)!);
  const med = median(values);
  return {
    vsMedian: med && med > 0 ? value / med : null,
    percentile: percentileRank(value, values),
    n: pool.length,
  };
}

// ---------- Étude des pondérations personnalisées ----------

export type Weights = Record<CriterionId, number>;

export const DEFAULT_WEIGHTS: Weights = Object.fromEntries(CRITERIA.map((c) => [c.id, c.weight])) as Weights;

/** Note recalculée avec d'autres pondérations (sous-notes, pénalités et bonus de la photo). */
export function rescore(e: PerformanceEntry, weights: Weights): number | null {
  const s = e.snapshot.score;
  if (!s?.criteria) return null;
  let total = 0;
  for (const c of CRITERIA) {
    const v = s.criteria[c.id];
    if (typeof v !== "number") return null;
    total += (Math.min(10, Math.max(0, v)) / 10) * weights[c.id];
  }
  return Math.max(0, Math.min(100, Math.round(total - (s.penalty ?? 0) + (s.bonus ?? 0))));
}

/** Arrondit des pondérations à des entiers qui totalisent exactement 100 (plus forts restes). */
export function normalizeWeights(raw: Record<CriterionId, number>): Weights {
  const ids = CRITERIA.map((c) => c.id);
  const sum = ids.reduce((s, id) => s + Math.max(0, raw[id]), 0) || 1;
  const exact = ids.map((id) => (Math.max(0, raw[id]) / sum) * 100);
  const floor = exact.map(Math.floor);
  let left = 100 - floor.reduce((s, v) => s + v, 0);
  const order = exact.map((v, i) => [v - floor[i], i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (left <= 0) break;
    floor[i]++;
    left--;
  }
  return Object.fromEntries(ids.map((id, i) => [id, floor[i]])) as Weights;
}

/**
 * Pondérations ajustées d'après un ensemble de relevés : seuls les critères au lien net
 * (« signal ») bougent, d'autant moins qu'il y a peu de clips (rétrécissement n / (n + 50)), et
 * jamais de plus de MAX_WEIGHT_SHIFT. null si aucun critère n'a de lien net.
 */
export function fitWeights(entries: readonly PerformanceEntry[], platform: Platform, metric: MetricId, base: Weights = DEFAULT_WEIGHTS): Weights | null {
  const links = criteriaAssociations(entries, platform, metric);
  const n = links[0]?.n ?? 0;
  const shrink = n / (n + 50);
  let changed = false;
  const raw = { ...base };
  for (const l of links) {
    if (l.verdict !== "signal" || l.rho === null) continue;
    const factor = 1 + Math.max(-MAX_WEIGHT_SHIFT, Math.min(MAX_WEIGHT_SHIFT, l.rho * shrink));
    raw[l.id] = base[l.id] * factor;
    changed = true;
  }
  return changed ? normalizeWeights(raw) : null;
}

export interface WeightStudy {
  status:
    /** Pas encore assez de clips ou de vidéos différentes. */
    | "not-enough"
    /** Aucun critère n'a de lien net avec l'indicateur : rien à ajuster. */
    | "no-signal"
    /** Impossible de vérifier l'ajustement sur des vidéos non vues (trop peu de clips par vidéo). */
    | "cannot-validate"
    /** L'ajustement n'aurait pas mieux classé les clips de vidéos non vues : rien n'est proposé. */
    | "not-better"
    /** Proposition (jamais appliquée automatiquement). */
    | "proposal";
  clips: number;
  projects: number;
  current: Weights;
  proposed: Weights | null;
  /** Validation croisée par vidéo : corrélation moyenne avant / après ajustement. */
  validation: { before: number; after: number; folds: number } | null;
}

/**
 * Étudie un ajustement des pondérations pour ce créateur. Rien n'est appliqué : le résultat est
 * une proposition à examiner, et seulement si elle a fait mieux sur des vidéos qu'elle n'avait pas vues.
 */
export function studyWeights(entries: readonly PerformanceEntry[], platform: Platform, metric: MetricId): WeightStudy {
  const rows = withCriteria(comparable(entries, platform, metric));
  const projects = new Set(rows.map((e) => e.projectId));
  const base: WeightStudy = {
    status: "not-enough",
    clips: rows.length,
    projects: projects.size,
    current: DEFAULT_WEIGHTS,
    proposed: null,
    validation: null,
  };
  if (rows.length < MIN_CLIPS_WEIGHTS || projects.size < MIN_PROJECTS_WEIGHTS) return base;
  const proposed = fitWeights(rows, platform, metric);
  if (!proposed) return { ...base, status: "no-signal" };

  // Validation croisée : pour chaque vidéo, ajuster sans elle, puis classer ses clips.
  let before = 0;
  let after = 0;
  let weight = 0;
  let folds = 0;
  for (const p of projects) {
    const held = rows.filter((e) => e.projectId === p);
    if (held.length < 3) continue;
    const trained = fitWeights(rows.filter((e) => e.projectId !== p), platform, metric) ?? DEFAULT_WEIGHTS;
    const y = held.map((e) => metricValue(e, metric)!);
    const rb = spearman(held.map((e) => rescore(e, DEFAULT_WEIGHTS)!), y);
    const ra = spearman(held.map((e) => rescore(e, trained)!), y);
    if (rb === null || ra === null) continue;
    before += rb * held.length;
    after += ra * held.length;
    weight += held.length;
    folds++;
  }
  if (folds < 3) return { ...base, status: "cannot-validate" };
  const validation = { before: before / weight, after: after / weight, folds };
  return {
    ...base,
    ...(validation.after - validation.before >= MIN_GAIN
      ? { status: "proposal" as const, proposed }
      : { status: "not-better" as const }),
    validation,
  };
}

/**
 * Étude sur toutes les plateformes à la fois : les vues de chaque clip sont divisées par la médiane
 * de sa plateforme (TikTok et Shorts ne comptent pas pareil), puis moyennées quand un clip est publié
 * sur plusieurs plateformes (un clip = une ligne). Plus de clips qu'avec une plateforme seule, et des
 * pondérations valables quelle que soit la plateforme visée.
 */
export function studyAllPlatforms(entries: readonly PerformanceEntry[]): WeightStudy {
  const byClip = new Map<string, { entry: PerformanceEntry; sum: number; n: number }>();
  for (const platform of PLATFORMS) {
    const pool = comparable(entries, platform, "views");
    const med = median(pool.map((e) => e.views));
    if (pool.length < 3 || !med) continue;
    for (const e of pool) {
      const key = `${e.projectId}|${e.clipId}`;
      const row = byClip.get(key) ?? { entry: e, sum: 0, n: 0 };
      row.sum += e.views / med;
      row.n++;
      byClip.set(key, row);
    }
  }
  // Une seule « plateforme » : les vues relatives remplacent les vues brutes.
  const pooled = [...byClip.values()].map(({ entry, sum, n }) => ({ ...entry, platform: "other" as const, views: sum / n }));
  return studyWeights(pooled, "other", "views");
}
