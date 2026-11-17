/**
 * Banc de validation de l'analyse visuelle (page Diagnostic) : calculs purs (tests/visual.test.ts).
 *
 * Méthode (mesure objective, à l'aveugle) :
 * 1. Sur une même vidéo, deux sélections : A = moteur habituel, B = moteur + analyse visuelle
 *    (même transcription, mêmes sons, mêmes réactions ; seule l'image change).
 * 2. Les clips des deux sélections sont réunis (un passage commun aux deux n'est noté qu'une fois),
 *    mélangés, et notés de 1 à 5 SANS savoir de quelle sélection ils viennent.
 * 3. Pour chaque sélection : note moyenne des k premiers, précision@k (part des clips notés 4 ou 5),
 *    nDCG@k (qualité du classement : les bons clips doivent être en tête), recouvrement A/B.
 * 4. Coût (jetons et dollars mesurés par les fonctions serveur) et temps de chaque étape.
 * Les rapports sont regroupés par catégorie de vidéo (podcast, gaming, live, interview, éducatif).
 */

export const BENCH_CATEGORIES = ["podcast", "gaming", "live", "interview", "educatif"] as const;
export type BenchCategory = (typeof BENCH_CATEGORIES)[number];
export const CATEGORY_NAMES: Record<BenchCategory, string> = {
  podcast: "Podcast",
  gaming: "Gaming",
  live: "Live",
  interview: "Interview",
  educatif: "Éducatif",
};

export interface BenchClip {
  start: number;
  end: number;
  score: number;
  title: string;
}

export interface PooledClip extends BenchClip {
  /** Rangs dans A et dans B (null : absent de cette sélection). */
  rankA: number | null;
  rankB: number | null;
}

/** Deux passages sont « le même clip » s'ils se recouvrent à 50 % au moins (du plus court). */
export function sameClip(a: { start: number; end: number }, b: { start: number; end: number }): boolean {
  const overlap = Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));
  return overlap >= 0.5 * Math.min(a.end - a.start, b.end - b.start);
}

/** Réunit les deux sélections (sans doublon), dans un ordre mélangé reproductible (`seed`). */
export function poolClips(a: BenchClip[], b: BenchClip[], seed = 1): PooledClip[] {
  const pool: PooledClip[] = a.map((c, i) => ({ ...c, rankA: i, rankB: null }));
  b.forEach((c, i) => {
    const same = pool.find((p) => p.rankB === null && sameClip(p, c));
    if (same) same.rankB = i;
    else pool.push({ ...c, rankA: null, rankB: i });
  });
  // Mélange de Fisher-Yates, générateur pseudo-aléatoire simple (graine) : ordre sans lien avec A ou B.
  let s = seed >>> 0 || 1;
  const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool;
}

export interface SelectionMetrics {
  /** Note moyenne (1 à 5) des k premiers clips notés. */
  meanAtK: number;
  /** Part des k premiers notés 4 ou 5. */
  precisionAtK: number;
  /** Qualité du classement des k premiers (0 à 1) : 1 = les meilleurs clips notés sont en tête. */
  ndcgAtK: number;
  /** Clips notés parmi les k premiers. */
  rated: number;
}

/**
 * Mesures d'une sélection (`side`) d'après les notes données à l'aveugle (`ratings[i]` : note du
 * clip `pool[i]`, null : pas encore noté). nDCG : gain = note − 1, comparé au meilleur ordre possible
 * parmi TOUS les clips notés des deux sélections.
 */
export function selectionMetrics(pool: PooledClip[], ratings: (number | null)[], side: "A" | "B", k: number): SelectionMetrics {
  const rankOf = (p: PooledClip) => (side === "A" ? p.rankA : p.rankB);
  const mine = pool
    .map((p, i) => ({ rank: rankOf(p), rating: ratings[i] }))
    .filter((x): x is { rank: number; rating: number | null } => x.rank !== null && x.rank < k)
    .sort((x, y) => x.rank - y.rank);
  const rated = mine.filter((x): x is { rank: number; rating: number } => x.rating !== null);
  const meanAtK = rated.length ? rated.reduce((n, x) => n + x.rating, 0) / rated.length : 0;
  const precisionAtK = rated.length ? rated.filter((x) => x.rating >= 4).length / rated.length : 0;
  const dcg = rated.reduce((n, x) => n + (x.rating - 1) / Math.log2(x.rank + 2), 0);
  const ideal = ratings
    .filter((r): r is number => r !== null)
    .sort((a, b) => b - a)
    .slice(0, k)
    .reduce((n, r, i) => n + (r - 1) / Math.log2(i + 2), 0);
  return { meanAtK, precisionAtK, ndcgAtK: ideal > 0 ? dcg / ideal : 0, rated: rated.length };
}

/** Part des clips de A qu'on retrouve dans B (même passage). */
export function overlapShare(a: BenchClip[], b: BenchClip[]): number {
  if (!a.length) return 0;
  return a.filter((x) => b.some((y) => sameClip(x, y))).length / a.length;
}

export interface BenchReport {
  version: 1;
  at: string;
  category: BenchCategory;
  video: { name: string; duration: number };
  k: number;
  a: { clips: BenchClip[]; analyzeMs: number; costUsd: number | null };
  b: { clips: BenchClip[]; analyzeMs: number; costUsd: number | null; visualBonus: number[] };
  vision: {
    model: string | null;
    candidates: number;
    images: number;
    bytes: number;
    imageTokens: number | null;
    costUsd: number | null;
    extractMs: number;
    callMs: number;
  };
  ratings: { start: number; end: number; rankA: number | null; rankB: number | null; rating: number | null }[];
  metrics: { A: SelectionMetrics; B: SelectionMetrics; overlap: number } | null;
}

const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);

export interface CategorySummary {
  category: BenchCategory;
  videos: number;
  meanA: number;
  meanB: number;
  precisionA: number;
  precisionB: number;
  ndcgA: number;
  ndcgB: number;
  overlap: number;
  /** Coût moyen de l'analyse visuelle seule, et coût total moyen avec elle ($). */
  visionCost: number;
  totalCostB: number;
  totalCostA: number;
  /** Temps ajouté par l'analyse visuelle (extraction + appel), en secondes. */
  extraSeconds: number;
}

/** Synthèse par catégorie (rapports notés seulement). */
export function summarize(reports: BenchReport[]): CategorySummary[] {
  const out: CategorySummary[] = [];
  for (const category of BENCH_CATEGORIES) {
    const list = reports.filter((r) => r.category === category && r.metrics);
    if (!list.length) continue;
    const m = (f: (r: BenchReport) => number) => mean(list.map(f));
    out.push({
      category,
      videos: list.length,
      meanA: m((r) => r.metrics!.A.meanAtK),
      meanB: m((r) => r.metrics!.B.meanAtK),
      precisionA: m((r) => r.metrics!.A.precisionAtK),
      precisionB: m((r) => r.metrics!.B.precisionAtK),
      ndcgA: m((r) => r.metrics!.A.ndcgAtK),
      ndcgB: m((r) => r.metrics!.B.ndcgAtK),
      overlap: m((r) => r.metrics!.overlap),
      visionCost: m((r) => r.vision.costUsd ?? 0),
      totalCostA: m((r) => r.a.costUsd ?? 0),
      totalCostB: m((r) => (r.b.costUsd ?? 0) + (r.vision.costUsd ?? 0)),
      extraSeconds: m((r) => (r.vision.extractMs + r.vision.callMs) / 1000),
    });
  }
  return out;
}

const pct = (v: number) => `${Math.round(v * 100)} %`;
const n2 = (v: number) => v.toFixed(2).replace(".", ",");
const usd = (v: number) => `${v.toFixed(4).replace(".", ",")} $`;

/** Tableau Markdown de la synthèse (à coller dans la conversation ou un document). */
export function summaryMarkdown(rows: CategorySummary[]): string {
  const head =
    "| Catégorie | Vidéos | Note moy. A → B (/5) | Précision@k A → B | nDCG@k A → B | Clips communs | Coût vision moyen | Coût total A → B | Temps ajouté |\n" +
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |";
  const lines = rows.map(
    (r) =>
      `| ${CATEGORY_NAMES[r.category]} | ${r.videos} | ${n2(r.meanA)} → ${n2(r.meanB)} | ${pct(r.precisionA)} → ${pct(r.precisionB)} | ${n2(r.ndcgA)} → ${n2(r.ndcgB)} | ${pct(r.overlap)} | ${usd(r.visionCost)} | ${usd(r.totalCostA)} → ${usd(r.totalCostB)} | ${r.extraSeconds.toFixed(1).replace(".", ",")} s |`,
  );
  return [head, ...lines].join("\n");
}
