/**
 * Suivi des performances réelles : saisie, rattachement au clip, comparaisons et prudence
 * statistique (lib/performance.ts, lib/performance-stats.ts).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { CRITERIA, type CriterionId } from "../src/lib/ai/editorial";
import type { Moment } from "../src/lib/ai/moments";
import type { Clip } from "../src/lib/edit-plan";
import { TIGHTEN_ENGINE } from "../src/lib/tighten";
import {
  ageDays,
  checkForm,
  clipSnapshot,
  engagementRate,
  formFrom,
  fromPerformanceRow,
  momentForClip,
  parseCount,
  parseDecimal,
  parseSeconds,
  performanceHref,
  scoreSnapshot,
  toPerformanceRow,
  upsertEntry,
  watchRatio,
  type PerformanceEntry,
  type PerformanceForm,
  type Platform,
} from "../src/lib/performance";
import {
  comparable,
  correlationInterval,
  correlationPValue,
  criteriaAssociations,
  DEFAULT_WEIGHTS,
  holm,
  MIN_CLIPS_SCORE,
  normalizeWeights,
  percentileRank,
  ranks,
  rescore,
  scoreAssociation,
  spearman,
  standing,
  studyAllPlatforms,
  studyWeights,
  unevenAges,
} from "../src/lib/performance-stats";

const NOW = new Date("2026-11-17T10:00:00Z");
const DAY = 86_400_000;

/** Générateur pseudo-aléatoire reproductible (mulberry32). */
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let r = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function entry(over: Partial<PerformanceEntry> & { score?: number; criteria?: Partial<Record<CriterionId, number>> } = {}): PerformanceEntry {
  const { score, criteria, ...rest } = over;
  return {
    projectId: "p1",
    clipId: "c1",
    platform: "tiktok",
    publishedOn: "2026-11-01",
    measuredAt: Date.parse("2026-11-08T12:00:00Z"),
    views: 1000,
    likes: 50,
    comments: 5,
    shares: 5,
    avgWatchSeconds: 15,
    retentionPct: 60,
    completionPct: 30,
    snapshot: {
      projectTitle: "Live du lundi",
      label: "Le moment fort",
      duration: 30,
      start: 120,
      ...(score !== undefined
        ? { score: { score, basis: criteria ? ("editorial" as const) : ("legacy" as const), ...(criteria ? { criteria } : {}) } }
        : {}),
    },
    createdAt: 0,
    updatedAt: 0,
    ...rest,
  };
}

const fullCriteria = (v: Partial<Record<CriterionId, number>>) =>
  Object.fromEntries(CRITERIA.map((c) => [c.id, v[c.id] ?? 5])) as Record<CriterionId, number>;

// ---------- Saisie ----------

test("nombres saisis comme les plateformes les affichent", () => {
  assert.equal(parseCount("12400"), 12400);
  assert.equal(parseCount("12 400"), 12400);
  assert.equal(parseCount("12 400"), 12400);
  assert.equal(parseCount("12.400"), 12400);
  assert.equal(parseCount("1,234,567"), 1234567);
  assert.equal(parseCount("1,2 k"), 1200);
  assert.equal(parseCount("12.4K"), 12400);
  assert.equal(parseCount("3M"), 3_000_000);
  assert.equal(parseCount(""), null);
  assert.ok(Number.isNaN(parseCount("12,5")));
  assert.ok(Number.isNaN(parseCount("-3")));
  assert.ok(Number.isNaN(parseCount("beaucoup")));
  assert.equal(parseDecimal("42,5 %"), 42.5);
  assert.equal(parseDecimal("42.5"), 42.5);
  assert.equal(parseSeconds("12,5 s"), 12.5);
  assert.equal(parseSeconds("0:12"), 12);
  assert.equal(parseSeconds("1:05"), 65);
  assert.ok(Number.isNaN(parseSeconds("1:75")));
});

function form(over: Partial<PerformanceForm> = {}): PerformanceForm {
  return { ...formFrom(null, "tiktok", NOW), publishedOn: "2026-11-05", views: "12 400", ...over };
}

test("contrôle de la saisie : obligatoires, dates, pourcentages", () => {
  const empty = checkForm(formFrom(null, "tiktok", NOW), 30, NOW);
  assert.equal(empty.values, null);
  assert.ok(empty.errors.views && empty.errors.publishedOn);
  assert.equal(empty.errors.measuredOn, undefined, "relevé du jour prérempli");

  const ok = checkForm(form({ likes: "800", retention: "61,5", avgWatch: "0:14" }), 30, NOW);
  assert.deepEqual(ok.errors, {});
  assert.equal(ok.values?.views, 12400);
  assert.equal(ok.values?.likes, 800);
  assert.equal(ok.values?.retentionPct, 61.5);
  assert.equal(ok.values?.avgWatchSeconds, 14);
  assert.equal(ok.values?.comments, null);
  assert.equal(ok.values?.measuredAt, NOW.getTime());

  assert.ok(checkForm(form({ retention: "120" }), 30, NOW).errors.retention);
  assert.ok(checkForm(form({ publishedOn: "2026-12-01" }), 30, NOW).errors.publishedOn);
  assert.ok(checkForm(form({ measuredOn: "2026-11-01" }), 30, NOW).errors.measuredOn, "relevé avant publication");
});

test("chiffres inhabituels signalés sans bloquer", () => {
  const c = checkForm(form({ views: "100", likes: "250", avgWatch: "90" }), 30, NOW);
  assert.ok(c.values, "enregistrable quand même");
  assert.equal(c.warnings.length, 2);
  const recent = checkForm(form({ publishedOn: "2026-11-16" }), 30, NOW);
  assert.ok(recent.values);
  assert.equal(recent.warnings.length, 1, "relevé trop récent signalé");
});

test("formulaire rempli avec un relevé existant (virgule décimale)", () => {
  const f = formFrom(entry({ retentionPct: 61.5 }), "tiktok", NOW);
  assert.equal(f.views, "1000");
  assert.equal(f.retention, "61,5");
  assert.equal(f.publishedOn, "2026-11-01");
  assert.equal(f.measuredOn, "2026-11-08");
});

// ---------- Rattachement au clip et photo de la note ----------

const moment = (over: Partial<Moment> = {}): Moment =>
  ({ start: 100, end: 130, score: 82, title: "La chute", reason: "", hook: "Personne ne s'y attendait", ...over }) as Moment;

test("photo de la note : grille éditoriale complète, sinon note seule", () => {
  const editorial = scoreSnapshot(
    moment({
      hookAngle: "surprise",
      editorial: {
        formats: [{ id: "story", fit: 8 }],
        hybrid: false,
        audience: { interests: [], prerequisites: "", motivation: "", connivance: "" },
        scores: { formatFit: 8, audience: 7, hook: 9, narrative: 6, originality: 5, av: 7.26, trends: 2 },
        penalties: [{ label: "x", points: 30, source: "ia" }, { label: "y", points: 20, source: "mesure" }],
        confidence: "haute",
        measured: [],
        progression: "",
        cuts: [],
        hookRejected: false,
        preselected: true,
        soundBonus: 3,
      } as unknown as Moment["editorial"],
    }),
  );
  assert.equal(editorial.basis, "editorial");
  assert.equal(editorial.criteria?.hook, 9);
  assert.equal(editorial.criteria?.av, 7.3);
  assert.equal(editorial.weights?.formatFit, 25);
  assert.equal(editorial.penalty, 40, "pénalités plafonnées comme la note");
  assert.equal(editorial.bonus, 3);
  assert.equal(editorial.format, "story");
  assert.equal(scoreSnapshot(moment()).basis, "legacy");
  assert.equal(scoreSnapshot(moment({ origin: "sound", hook: "" })).basis, "sound");
});

test("le clip retrouve son moment même après retouche des bornes", () => {
  const moments = [moment({ start: 10, end: 40 }), moment({ start: 100, end: 130, title: "Bon" })];
  assert.equal(momentForClip({ start: 102, end: 128 }, moments)?.title, "Bon");
  assert.equal(momentForClip({ start: 300, end: 330 }, moments), null);
  assert.equal(momentForClip({ start: 125, end: 160 }, moments), null, "trop peu de recouvrement");
});

test("photo du clip : durée exportée (coupes retirées) et libellé", () => {
  const clip = {
    id: "c1",
    start: 100,
    end: 130,
    aspect: "9:16",
    framing: { keyframes: [] },
    hook: { text: "Accroche" },
    tighten: { enabled: true, basis: "audio", engine: TIGHTEN_ENGINE, cuts: [{ start: 110, end: 112, kind: "silence" }] },
  } as unknown as Clip;
  const withMoment = clipSnapshot(clip, { projectTitle: "Projet", number: 2, moment: moment() });
  assert.equal(withMoment.duration, 28);
  assert.equal(withMoment.label, "La chute");
  assert.equal(withMoment.score?.score, 82);
  const without = clipSnapshot(clip, { projectTitle: "Projet", number: 2, moment: null });
  assert.equal(without.label, "Accroche");
  assert.equal(without.score, undefined);
});

test("ligne de la base ⇄ relevé, et lignes abîmées écartées", () => {
  const e = entry({ score: 70, criteria: fullCriteria({ hook: 8 }) });
  const back = fromPerformanceRow(toPerformanceRow(e));
  assert.deepEqual(back, e);
  const row = toPerformanceRow(e);
  assert.equal(fromPerformanceRow({ ...row, platform: "facebook" }), null);
  // Grands nombres renvoyés en texte par la base (bigint) : relus comme nombres.
  assert.equal(fromPerformanceRow({ ...row, views: "12400", likes: null })?.views, 12400);
  // Photo malformée : nettoyée, sans note.
  const odd = fromPerformanceRow({ ...row, snapshot: { label: 42, score: { score: "x" } } });
  assert.equal(odd?.snapshot.label, "");
  assert.equal(odd?.snapshot.score, undefined);
  const clamped = fromPerformanceRow({ ...row, snapshot: { score: { score: 70, criteria: { hook: 99, audience: 4 } } } });
  assert.deepEqual(clamped?.snapshot.score?.criteria, { audience: 4 }, "sous-note hors de 0-10 ignorée");
});

test("un seul relevé par clip et par plateforme", () => {
  let list = upsertEntry([], entry({ views: 10 }));
  list = upsertEntry(list, entry({ views: 20 }));
  list = upsertEntry(list, entry({ platform: "youtube" }));
  assert.equal(list.length, 2);
  assert.equal(list.find((e) => e.platform === "tiktok")?.views, 20);
});

test("indicateurs calculés", () => {
  const e = entry();
  assert.equal(ageDays(e), 7);
  assert.equal(engagementRate(e), 0.06);
  assert.equal(engagementRate(entry({ likes: null })), null);
  assert.equal(watchRatio(e), 0.5);
  assert.equal(performanceHref({ projectId: "p 1", clipId: "c1" }), "/performances?projet=p+1&clip=c1");
  assert.equal(performanceHref(), "/performances");
});

// ---------- Statistiques ----------

test("rangs, corrélations, probabilités", () => {
  assert.deepEqual(ranks([10, 30, 20, 30]), [1, 3.5, 2, 3.5]);
  assert.equal(spearman([1, 2, 3, 4, 5], [10, 20, 30, 40, 1000]), 1, "insensible à un clip viral");
  assert.equal(spearman([1, 2, 3, 4], [5, 5, 5, 5]), null);
  // Valeur de référence : r = 0,5 sur 20 clips → p ≈ 0,0248.
  assert.ok(Math.abs(correlationPValue(0.5, 20) - 0.0248) < 0.001);
  assert.ok(correlationPValue(0.1, 10) > 0.7);
  const [lo, hi] = correlationInterval(0.5, 20);
  assert.ok(lo < 0.5 && hi > 0.5 && lo > 0 && hi < 1);
  assert.ok(correlationInterval(0.5, 8)[0] < 0, "peu de clips : intervalle large");
  assert.deepEqual(holm([0.01, 0.04, 0.03]), [0.03, 0.06, 0.06]);
  assert.equal(percentileRank(5, [1, 5, 9]), 0.5);
  assert.equal(percentileRank(9, [1, 5, 9]), 1);
});

/** Clips publiés sur 5 vidéos, avec des vues qui suivent (ou non) la note. */
function dataset(n: number, link: (score: number, r: () => number) => number, seed = 1): PerformanceEntry[] {
  const r = rng(seed);
  return Array.from({ length: n }, (_, i) => {
    const score = Math.round(30 + r() * 65);
    return entry({
      projectId: `p${i % 5}`,
      clipId: `c${i}`,
      score,
      views: Math.max(0, Math.round(link(score, r))),
    });
  });
}

test("pas de conclusion avec trop peu de clips", () => {
  const few = dataset(MIN_CLIPS_SCORE - 1, (s) => s * 100);
  const a = scoreAssociation(few, "tiktok", "views");
  assert.equal(a.verdict, "not-enough");
  assert.equal(a.rho, null);
});

test("lien net seulement avec assez de clips ; le hasard n'en crée pas", () => {
  const linked = dataset(30, (s, r) => s * 100 * (0.7 + r() * 0.6));
  const a = scoreAssociation(linked, "tiktok", "views");
  assert.equal(a.verdict, "signal");
  assert.ok(a.rho! > 0.5);
  const noise = dataset(30, (_s, r) => 1000 + r() * 9000, 7);
  const b = scoreAssociation(noise, "tiktok", "views");
  assert.notEqual(b.verdict, "signal");
  // Même lien fort, mais seulement 10 clips : au mieux une tendance.
  const small = dataset(10, (s, r) => s * 100 * (0.7 + r() * 0.6));
  assert.notEqual(scoreAssociation(small, "tiktok", "views").verdict, "signal");
});

test("seuls les relevés comparables comptent : plateforme, âge, indicateur", () => {
  const list = [
    entry({ clipId: "a", score: 50 }),
    entry({ clipId: "b", score: 50, platform: "youtube" }),
    entry({ clipId: "c", score: 50, publishedOn: "2026-11-07" }), // relevé à 1 jour
    entry({ clipId: "d", score: 50, retentionPct: null }),
  ];
  assert.equal(comparable(list, "tiktok", "views").length, 2);
  assert.equal(comparable(list, "tiktok", "retention").length, 1);
  assert.deepEqual(unevenAges([entry({ publishedOn: "2026-11-07" }), entry({ publishedOn: "2026-10-01" })]), { min: 1, max: 38 });
});

test("un clip face aux autres clips du créateur", () => {
  const list = [100, 200, 300, 400, 1000].map((v, i) => entry({ clipId: `c${i}`, views: v }));
  const best = standing(list[4], list, "views");
  assert.equal(best.vsMedian, 1000 / 300);
  assert.equal(best.percentile, 1);
  assert.equal(standing(list[0], list.slice(0, 2), "views").vsMedian, null, "moins de 3 clips : pas de comparaison");
});

/** Clips notés par la grille : les vues suivent seulement la sous-note « accroche ». */
function criteriaDataset(n: number, projects: number, seed = 3, platform: Platform = "tiktok"): PerformanceEntry[] {
  const r = rng(seed);
  return Array.from({ length: n }, (_, i) => {
    const c = fullCriteria(Object.fromEntries(CRITERIA.map((x) => [x.id, Math.round(r() * 100) / 10])));
    return entry({
      platform,
      projectId: `v${i % projects}`,
      clipId: `c${i}`,
      score: 50,
      criteria: c,
      views: Math.round(200 * Math.exp(c.hook * 0.45) * (0.8 + r() * 0.4)),
    });
  });
}

test("critères : le bon critère ressort, pas les autres (correction des tests multiples)", () => {
  const links = criteriaAssociations(criteriaDataset(40, 5), "tiktok", "views");
  const hook = links.find((l) => l.id === "hook")!;
  assert.equal(hook.verdict, "signal");
  for (const l of links.filter((l) => l.id !== "hook")) assert.notEqual(l.verdict, "signal", l.id);
  // Sous le minimum : rien n'est dit, même pour l'accroche.
  assert.ok(criteriaAssociations(criteriaDataset(10, 5), "tiktok", "views").every((l) => l.verdict === "not-enough"));
});

test("pondérations : toujours 100 au total, recalcul de la note", () => {
  const w = normalizeWeights({ ...DEFAULT_WEIGHTS, hook: 19.5 });
  assert.equal(Object.values(w).reduce((s, v) => s + v, 0), 100);
  const e = entry({ score: 0, criteria: fullCriteria({}) });
  assert.equal(rescore(e, DEFAULT_WEIGHTS), 50);
  assert.equal(rescore(entry({ score: 50 }), DEFAULT_WEIGHTS), null, "sans grille : pas de recalcul");
});

test("étude des pondérations : prudente, validée sur des vidéos non vues, jamais appliquée", () => {
  const before = CRITERIA.map((c) => c.weight).join(",");
  assert.equal(studyWeights(criteriaDataset(20, 5), "tiktok", "views").status, "not-enough");
  assert.equal(studyWeights(criteriaDataset(40, 2), "tiktok", "views").status, "not-enough", "au moins 3 vidéos");

  const study = studyWeights(criteriaDataset(60, 6), "tiktok", "views");
  assert.equal(study.status, "proposal");
  const p = study.proposed!;
  assert.equal(Object.values(p).reduce((s, v) => s + v, 0), 100);
  assert.ok(p.hook > DEFAULT_WEIGHTS.hook, "l'accroche pèse plus");
  assert.ok(p.hook <= Math.ceil(DEFAULT_WEIGHTS.hook * 1.3) + 1, "variation bornée");
  assert.ok(study.validation!.after > study.validation!.before);

  // Résultats sans rapport avec les critères : rien n'est proposé.
  const r = rng(11);
  const noise = criteriaDataset(60, 6).map((e) => ({ ...e, views: Math.round(1000 + r() * 9000) }));
  assert.notEqual(studyWeights(noise, "tiktok", "views").status, "proposal");
  // La grille du site n'a pas bougé.
  assert.equal(CRITERIA.map((c) => c.weight).join(","), before);
});

test("dates : âge calculé au jour près", () => {
  assert.equal(ageDays(entry({ publishedOn: "2026-11-17", measuredAt: NOW.getTime() })), 0);
  assert.equal(ageDays(entry({ publishedOn: "2026-11-10", measuredAt: NOW.getTime() + 0.4 * DAY })), 7);
});

test("étude toutes plateformes : vues ramenées à chaque plateforme, un clip compté une fois", async () => {
  const { finalScore } = await import("../src/lib/ai/editorial");
  // 50 clips : la moitié sur TikTok, l'autre sur Shorts où les vues sont 10 fois plus nombreuses.
  const mixed = criteriaDataset(50, 5).map((e, i) => (i % 2 ? { ...e, platform: "youtube" as const, views: e.views * 10 } : e));
  assert.equal(studyWeights(mixed, "tiktok", "views").status, "not-enough", "25 clips par plateforme : pas assez seule");
  const pooled = studyAllPlatforms(mixed);
  assert.equal(pooled.clips, 50);
  assert.equal(pooled.status, "proposal");
  assert.ok(pooled.proposed!.hook > DEFAULT_WEIGHTS.hook);
  // Le même clip publié aussi sur Reels ne compte pas deux fois.
  const twice = [...mixed, ...mixed.map((e) => ({ ...e, platform: "instagram" as const }))];
  assert.equal(studyAllPlatforms(twice).clips, 50);
  // Note calculée avec ces poids : l'accroche forte rapporte plus qu'avec la grille standard.
  const sub = fullCriteria({ hook: 10 });
  assert.ok(finalScore(sub, [], pooled.proposed!) > finalScore(sub, []));
  assert.equal(finalScore(sub, [], DEFAULT_WEIGHTS), finalScore(sub, []));
});
