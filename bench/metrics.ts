/**
 * Mesures du banc : frontières trouvées comparées à la vérité terrain.
 * - Une frontière de la vérité est un instant (coupure) ou un intervalle (transition progressive).
 * - Une frontière trouvée est un instant, ou un intervalle (transition progressive repérée).
 * Elles correspondent si les intervalles se touchent, à `tolerance` secondes près ; chaque
 * frontière ne sert qu'une fois (appariement du plus proche au plus lointain).
 * Précision = trouvées justes / trouvées ; rappel = vraies trouvées / vraies ; F1 = moyenne harmonique.
 * Précision temporelle (coupures franches) : écart entre l'instant trouvé et le vrai.
 */
export interface Span {
  a: number;
  b: number;
}

export interface Score {
  truth: number;
  found: number;
  tp: number;
  fp: number;
  fn: number;
  precision: number;
  recall: number;
  f1: number;
  /** Écarts (s) des coupures franches appariées. */
  errors: number[];
  falsePositives: number[];
  misses: Span[];
}

const gap = (x: Span, y: Span) => Math.max(0, Math.max(x.a, y.a) - Math.min(x.b, y.b));

export function score(truth: Span[], found: Span[], tolerance: number): Score {
  const pairs: { i: number; j: number; d: number }[] = [];
  truth.forEach((t, i) =>
    found.forEach((f, j) => {
      const d = gap(t, f);
      if (d <= tolerance) pairs.push({ i, j, d: d + 1e-3 * Math.abs((t.a + t.b) / 2 - (f.a + f.b) / 2) });
    }),
  );
  pairs.sort((x, y) => x.d - y.d);
  const usedT = new Set<number>();
  const usedF = new Set<number>();
  const errors: number[] = [];
  for (const p of pairs) {
    if (usedT.has(p.i) || usedF.has(p.j)) continue;
    usedT.add(p.i);
    usedF.add(p.j);
    const t = truth[p.i];
    const f = found[p.j];
    if (t.b - t.a < 1e-6) errors.push(Math.abs((f.a + f.b) / 2 - t.a));
  }
  const tp = usedT.size;
  const fp = found.length - usedF.size;
  const fn = truth.length - tp;
  const precision = found.length ? tp / found.length : truth.length ? 0 : 1;
  const recall = truth.length ? tp / truth.length : 1;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  return {
    truth: truth.length,
    found: found.length,
    tp,
    fp,
    fn,
    precision,
    recall,
    f1,
    errors,
    falsePositives: found.filter((_, j) => !usedF.has(j)).map((f) => +((f.a + f.b) / 2).toFixed(3)),
    misses: truth.filter((_, i) => !usedT.has(i)),
  };
}

/** Additionne des scores (micro-moyenne sur plusieurs vidéos). */
export function total(scores: Score[]): Score {
  const sum = (k: "truth" | "found" | "tp" | "fp" | "fn") => scores.reduce((s, x) => s + x[k], 0);
  const truth = sum("truth");
  const found = sum("found");
  const tp = sum("tp");
  const precision = found ? tp / found : truth ? 0 : 1;
  const recall = truth ? tp / truth : 1;
  return {
    truth,
    found,
    tp,
    fp: sum("fp"),
    fn: sum("fn"),
    precision,
    recall,
    f1: precision + recall ? (2 * precision * recall) / (precision + recall) : 0,
    errors: scores.flatMap((s) => s.errors),
    falsePositives: [],
    misses: [],
  };
}

export function timing(errors: number[], frame = 1 / 30) {
  if (!errors.length) return { mean: 0, max: 0, exact: 1 };
  return {
    mean: errors.reduce((s, e) => s + e, 0) / errors.length,
    max: Math.max(...errors),
    /** Part des coupures trouvées à l'image près. */
    exact: errors.filter((e) => e <= frame / 2 + 1e-3).length / errors.length,
  };
}
