import assert from "node:assert/strict";
import { test } from "node:test";
import {
  aiEnhanceAllowed,
  analysisBlocker,
  formatMinutes,
  isTopPlan,
  KNOWN_PLANS,
  offerFromRow,
  planFromRow,
  planRank,
  transcriptionBlocker,
} from "../src/lib/offer";

/** Ligne renvoyée par mon_offre (migration 20261115120000). */
const row = (plan: string, extra: Record<string, unknown> = {}) => {
  const k = KNOWN_PLANS.find((p) => p.id === plan)!;
  return offerFromRow({
    plan,
    plan_name: k.name,
    monthly_minutes: k.monthlyMinutes,
    used_seconds: 0,
    max_video_minutes: k.maxVideoMinutes,
    moments_per_analysis: k.momentsPerAnalysis,
    auto_framing: false,
    resets_at: "2026-12-01T00:00:00Z",
    karaoke: k.karaoke,
    developer: false,
    analyses_per_month: k.analysesPerMonth,
    analyses_used: 0,
    ai_enhance: k.aiEnhance,
    hq_transcription: k.hqTranscription,
    deep_analysis: k.deepAnalysis,
    ...extra,
  });
};

test("offres : trois paliers, chacun au moins aussi généreux que le précédent", () => {
  assert.deepEqual(KNOWN_PLANS.map((p) => p.id), ["free", "pro", "ultra"]);
  for (let i = 1; i < KNOWN_PLANS.length; i++) {
    const [a, b] = [KNOWN_PLANS[i - 1], KNOWN_PLANS[i]];
    assert.ok(b.monthlyMinutes > a.monthlyMinutes, "minutes");
    assert.ok(b.analysesPerMonth > a.analysesPerMonth, "vidéos");
    assert.ok(b.momentsPerAnalysis >= a.momentsPerAnalysis, "clips");
    assert.ok(b.maxVideoMinutes > a.maxVideoMinutes, "durée maximale");
    assert.ok(b.priceMonthCents > a.priceMonthCents, "prix");
    for (const f of ["karaoke", "aiEnhance", "hqTranscription", "deepAnalysis"] as const) assert.ok(!a[f] || b[f], f);
  }
});

test("offres : durée maximale d'une vidéo 20 min (Gratuit), 1 h 30 (Pro), 3 h (Ultra)", () => {
  assert.deepEqual(KNOWN_PLANS.map((p) => p.maxVideoMinutes), [20, 90, 180]);
  assert.equal(transcriptionBlocker(row("free"), 20 * 60), null);
  assert.match(transcriptionBlocker(row("free"), 21 * 60) ?? "", /trop longue pour l'offre Gratuit.*20 min/);
  assert.equal(transcriptionBlocker(row("pro"), 90 * 60), null);
  assert.ok(transcriptionBlocker(row("pro"), 91 * 60));
  assert.equal(transcriptionBlocker(row("ultra"), 180 * 60), null);
  assert.ok(transcriptionBlocker(row("ultra"), 181 * 60));
});

test("offres : les deux fonctions les plus coûteuses sont réservées à Ultra", () => {
  const [free, pro, ultra] = KNOWN_PLANS;
  assert.equal(free.hqTranscription || free.deepAnalysis, false);
  assert.equal(pro.hqTranscription || pro.deepAnalysis, false);
  assert.equal(ultra.hqTranscription && ultra.deepAnalysis, true);
  assert.equal(aiEnhanceAllowed(row("free")), false);
  assert.equal(aiEnhanceAllowed(row("pro")), true);
  assert.equal(aiEnhanceAllowed(row("ultra")), true);
  assert.equal(aiEnhanceAllowed(null), false);
});

test("minutes d'IA : tolérance de 60 s (chevauchement des tranches), puis refus", () => {
  const o = row("pro", { used_seconds: 600 * 60 - 120 });
  assert.equal(transcriptionBlocker(o, 150), null);
  assert.match(transcriptionBlocker(o, 200) ?? "", /min/);
  const empty = row("pro", { used_seconds: 600 * 60 });
  assert.ok(transcriptionBlocker(empty, 30));
});

test("vidéos analysées : bloqué avant la transcription quand le mois est épuisé", () => {
  assert.equal(analysisBlocker(row("free", { analyses_used: 14 })), null);
  assert.ok(analysisBlocker(row("free", { analyses_used: 15 })));
  // Base pas encore migrée (colonnes absentes) : valeurs de l'offre connue.
  const old = offerFromRow({ plan: "free", plan_name: "Gratuit", monthly_minutes: 60, used_seconds: 0, max_video_minutes: 30, moments_per_analysis: 3, resets_at: "2026-12-01T00:00:00Z" });
  assert.equal(old.analysesPerMonth, 15);
  assert.equal(analysisBlocker(old), null);
});

test("rang des offres et offre la plus complète (développeur = Ultra)", () => {
  assert.deepEqual(["free", "pro", "ultra", "premium"].map(planRank), [0, 1, 2, 0]);
  assert.equal(isTopPlan(row("ultra")), true);
  assert.equal(isTopPlan(row("pro")), false);
  assert.equal(isTopPlan(null), false);
});

test("lecture de la table plans : colonnes manquantes complétées par les valeurs connues", () => {
  const p = planFromRow({ id: "ultra", name: "Ultra", monthly_minutes: 2400, max_video_minutes: 180, moments_per_analysis: 10 });
  assert.equal(p.priceMonthCents, 2900);
  assert.equal(p.deepAnalysis, true);
  const changed = planFromRow({ id: "pro", name: "Pro", price_month_cents: 990, monthly_minutes: 900, ai_enhance: false });
  assert.equal(changed.priceMonthCents, 990);
  assert.equal(changed.monthlyMinutes, 900);
  assert.equal(changed.aiEnhance, false);
});

test("durées affichées", () => {
  assert.match(formatMinutes(45), /^45\s?min$/);
  assert.match(formatMinutes(210), /^3 h 30$/);
  assert.match(formatMinutes(600), /^10 h$/);
});

test("recherches IA : plafond par offre, blocage au plafond, valeurs connues si la base n'est pas migrée", async () => {
  const { remainingSearches, searchBlocker } = await import("../src/lib/offer");
  assert.deepEqual(KNOWN_PLANS.map((p) => p.aiSearchesPerMonth), [20, 150, 300]);
  // Base pas encore migrée : colonnes absentes → valeurs connues de l'offre, rien d'utilisé.
  const old = row("free");
  assert.equal(old.aiSearchesPerMonth, 20);
  assert.equal(old.aiSearchesUsed, 0);
  assert.equal(searchBlocker(old), null);
  const used = row("pro", { ai_searches_per_month: 150, ai_searches_used: 150 });
  assert.equal(remainingSearches(used), 0);
  assert.match(searchBlocker(used) ?? "", /150/);
  assert.equal(planFromRow({ id: "ultra", ai_searches_per_month: 250 }).aiSearchesPerMonth, 250);
});
