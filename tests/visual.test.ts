/**
 * Analyse visuelle (Pro, Ultra) : choix des images (peu, bien placées, jamais deux fois le même
 * instant), budget, contrôle de la réponse de Gemini, réutilisation sans nouvel envoi, effet limité
 * et anti-spectacle sur la note, action clé incluse, passages au son reclassés, déroulé complet
 * avec repli, et AUCUN changement sans analyse visuelle.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  describeVisualForAI,
  estimateVisionCost,
  fitToBudget,
  includeKeyEvent,
  measuredVisionCost,
  mergeVisual,
  missingCandidates,
  parseVisualResults,
  pickFrameTimes,
  planCost,
  planVisualAnalysis,
  rankWithVisual,
  validVisual,
  visualBonus,
  visualSignal,
  VISUAL_TIERS,
  type VisualReading,
  type VisualTrack,
} from "../src/lib/ai/visual";
import { buildEditorialMoments, candidatePayload } from "../src/lib/ai/moments";
import { explainMoment } from "../src/lib/ai/explain";
import { runVisualAnalysis, VisualError, type VisionRequest } from "../src/lib/ai/visual-analysis";
import { YAMNET_STEP, type LabelFamily, type SoundTrack } from "../src/lib/audio/sound-events";
import type { TranscriptWord } from "../src/lib/ai/transcript";

function words(from: number, to: number): TranscriptWord[] {
  const w: TranscriptWord[] = [];
  for (let t = from, k = 0; t < to; t += 1, k++) w.push({ text: (k + 1) % 5 === 0 ? "fin." : "mot", start: t, end: t + 0.6 });
  return w;
}

function sounds(seconds: number, marks: [LabelFamily, number, number, number][]): SoundTrack {
  const n = Math.ceil(seconds / YAMNET_STEP);
  const families: Partial<Record<LabelFamily, number[]>> = {};
  for (const [f, a, b, v] of marks) {
    const arr = (families[f] ??= new Array(n).fill(0));
    for (let i = Math.round(a / YAMNET_STEP); i < Math.min(n, Math.round(b / YAMNET_STEP)); i++) arr[i] = v;
  }
  return { version: 1, model: "yamnet", step: YAMNET_STEP, families, other: new Array(n).fill(-1), otherScore: new Array(n).fill(0), labels: [] };
}

const reading = (over: Partial<VisualReading> = {}): VisualReading => ({
  start: 30,
  end: 60,
  summary: "Le joueur tire et marque, le public se lève",
  interest: 8,
  link: 8,
  coherence: "match",
  events: [{ kind: "sport", t: 52, label: "But marqué", importance: 3 }],
  texts: [{ t: 55, text: "2 - 1" }],
  frames: 4,
  ...over,
});
const track = (...readings: VisualReading[]): VisualTrack => ({ version: 1, readings });

test("images : peu, dans le passage, espacées, juste après un son marquant", () => {
  const s = sounds(120, [["cheering", 50, 53, 90]]);
  const times = pickFrameTimes({ start: 30, end: 60 }, 4, { sounds: s });
  assert.equal(times.length, 4);
  assert.ok(times.every((t) => t > 30 && t < 60));
  for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] >= 1.5, "jamais deux images trop proches");
  assert.ok(times.some((t) => t >= 50 && t <= 54), "on regarde l'action qui fait réagir le public");
  assert.ok(times.some((t) => Math.abs(t - 31) < 0.01), "ouverture du passage");
  assert.deepEqual(pickFrameTimes({ start: 10, end: 10.3 }, 4), [], "passage trop court : rien");
});

test("plan : plafonné selon l'offre, dans le budget", () => {
  const w = words(0, 3600);
  const candidates = Array.from({ length: 24 }, (_, i) => ({ id: `c${i + 1}`, start: i * 140, end: i * 140 + 35, signals: "débit 2,5 mots/s" }));
  const pro = planVisualAnalysis(candidates, w, "pro");
  assert.ok(pro.candidates.length <= VISUAL_TIERS.pro.maxCandidates);
  assert.ok(pro.images <= VISUAL_TIERS.pro.maxFrames);
  assert.ok(pro.estimateUsd <= VISUAL_TIERS.pro.budgetUsd, `${pro.estimateUsd} $`);
  assert.equal(pro.candidates[0].id, "c1", "les mieux classés d'abord");
  const ultra = planVisualAnalysis(candidates, w, "ultra");
  assert.ok(ultra.candidates.length > pro.candidates.length && ultra.candidates.length <= 24);
  assert.ok(ultra.estimateUsd <= VISUAL_TIERS.ultra.budgetUsd);
  assert.ok(pro.candidates.every((c) => c.text.length <= 452 && c.times.length >= 1));
  // Budget serré : moins d'images (2 au moins par passage), puis moins de passages.
  const tight = fitToBudget(pro, 0.004);
  assert.ok(tight.estimateUsd <= 0.004 || tight.candidates.length === 1);
  assert.ok(tight.candidates.every((c) => c.times.length >= 2));
  assert.ok(tight.images < pro.images);
});

test("coût : estimation avant l'appel, coût réel d'après les jetons", () => {
  // 12 passages × 4 images à 280 jetons, ≈ 450 caractères de texte chacun : ≈ 0,008 $ (Flash-Lite).
  const est = estimateVisionCost({ images: 48, textChars: 12 * 500, candidates: 12 });
  assert.ok(est > 0.004 && est < 0.012, String(est));
  assert.ok(estimateVisionCost({ images: 48, textChars: 6000, candidates: 12, model: "gemini-3.5-flash" }) > est * 4, "Flash : bien plus cher");
  assert.equal(measuredVisionCost("gemini-3.5-flash-lite", { input: 1_000_000, output: 0 }), 0.3);
  assert.ok(measuredVisionCost("gemini-3.5-flash-lite", { input: 1_000_000, output: 0, cached: 1_000_000 }) < 0.031);
});

test("réponse de Gemini contrôlée : passages et images réellement envoyés seulement", () => {
  const plan = { candidates: [{ id: "c1", start: 30, end: 60, times: [31, 40, 52, 58], text: "", signals: "" }] };
  const out = parseVisualResults(
    [
      {
        id: "c1",
        summary: "  Le joueur marque  ",
        interest: 14,
        link: -2,
        coherence: "complement",
        events: [
          { frame: 2, kind: "sport", label: "But", importance: 3 },
          { frame: 9, kind: "sport", label: "Image inexistante", importance: 3 },
          { frame: 1, kind: "danse", label: "Type inconnu", importance: 2 },
        ],
        texts: [{ frame: 3, text: "2 - 1" }, { frame: 3, text: "2 - 1" }],
        keyFrame: 2,
        keyLabel: "But de la victoire",
      },
      { id: "c9", summary: "Passage jamais envoyé" },
      { id: "c1", summary: "Doublon" },
    ],
    plan,
  );
  assert.equal(out.length, 1);
  const r = out[0];
  assert.equal(r.summary, "Le joueur marque");
  assert.equal(r.interest, 10);
  assert.equal(r.link, 0);
  assert.equal(r.coherence, "complement");
  assert.deepEqual(r.events, [{ kind: "sport", t: 52, label: "But", importance: 3 }]);
  assert.deepEqual(r.texts, [{ t: 58, text: "2 - 1" }]);
  assert.deepEqual(r.key, { t: 52, label: "But de la victoire" });
  assert.deepEqual(parseVisualResults("n'importe quoi", plan), []);
});

test("passages déjà vus : réutilisés, sans nouvel envoi", () => {
  const w = words(0, 600);
  const plan = planVisualAnalysis(
    [
      { id: "c1", start: 30, end: 60 },
      { id: "c2", start: 100, end: 130 },
    ],
    w,
    "pro",
  );
  const seen = mergeVisual(null, [reading({ start: plan.candidates[0].start, end: plan.candidates[0].end })], "gemini-3.5-flash-lite");
  const todo = missingCandidates(plan, seen);
  assert.deepEqual(todo.candidates.map((c) => c.id), ["c2"]);
  const all = mergeVisual(seen, [reading({ start: 100, end: 130 })]);
  assert.equal(missingCandidates(plan, all).candidates.length, 0);
  assert.equal(all.model, "gemini-3.5-flash-lite");
  assert.ok(validVisual(all));
  assert.equal(validVisual({ version: 2 }), false);
});

test("note : quelques points, jamais pour une image spectaculaire sans histoire", () => {
  const sig = (r: VisualReading) => visualSignal(track(r), r.start, r.end);
  const good = visualBonus(sig(reading()), 70, 7);
  assert.ok(good > 0 && good <= 6, String(good));
  assert.equal(visualBonus(sig(reading({ interest: 10, link: 1 })), 70, 7), 0, "spectaculaire mais sans lien avec le récit");
  assert.ok(visualBonus(sig(reading()), 70, 3) < good, "passage faible au plan narratif : effet réduit");
  assert.equal(visualBonus(sig(reading()), 40, 8), 0, "passage faible : l'image ne le sauve pas");
  assert.ok(visualBonus(sig(reading()), 50, 8) < good, "passage moyen : moitié");
  assert.equal(visualBonus(sig(reading({ coherence: "contradiction" })), 70, 8), 0);
  assert.equal(visualBonus(sig(reading({ coherence: "unrelated" })), 70, 8), 0);
  assert.equal(visualBonus(sig(reading({ interest: 3, link: 3 })), 70, 8), 0, "personne qui parle face caméra : rien");
  const silentGoal = reading({ coherence: "complement", key: { t: 52, label: "But marqué" } });
  assert.ok(visualBonus(sig(silentGoal), 70, 7) > good, "action clé que la parole ne dit pas");
  assert.ok(visualBonus(sig(reading({ interest: 10, link: 10, key: { t: 52, label: "But" }, coherence: "complement" })), 90, 10) <= 6);
  assert.equal(visualBonus(sig(reading({ unwatchable: true, interest: 1 })), 70, 7), -3, "images inexploitables");
  assert.equal(visualBonus(null, 80, 8), 0);
  assert.equal(visualSignal(track(reading()), 200, 230), null, "lecture d'un autre passage : rien");
});

test("action clé juste après la fin : incluse si la durée le permet", () => {
  const sig = visualSignal(track(reading({ start: 30, end: 62, key: { t: 61.5, label: "But" } })), 30, 60);
  assert.deepEqual(includeKeyEvent(30, 60, sig, 45, 600), { start: 30, end: 64 });
  assert.deepEqual(includeKeyEvent(30, 60, sig, 32, 600), { start: 30, end: 60 }, "trop long : bornes inchangées");
  assert.deepEqual(includeKeyEvent(30, 60, null, 45, 600), { start: 30, end: 60 });
});

test("analyse éditoriale : indices visuels envoyés, points ajoutés, rien de changé sans eux", () => {
  const w = words(0, 600);
  const length = { min: 15, max: 45 };
  const plain = candidatePayload(w, length, 3);
  assert.ok(plain.every((c) => !("visual" in c)), "sans analyse visuelle : liste identique à avant");
  const first = plain[0];
  const t = track(reading({ start: first.start, end: first.end }));
  const withVisual = candidatePayload(w, length, 3, undefined, undefined, undefined, t);
  assert.deepEqual(
    withVisual.map(({ visual: _v, ...c }) => c),
    plain,
  );
  assert.ok(withVisual[0].visual && withVisual[0].visual.length <= 400 && withVisual[0].visual.includes("But marqué"));
  assert.ok(describeVisualForAI(reading({ summary: "x".repeat(500) }), 400).length <= 400);

  const raw = [{ start: first.start, end: first.end, title: "T", scores: { formatFit: 7, audience: 7, hook: 7, narrative: 7, originality: 7, trends: 5 }, confidence: "high" }];
  const ctx = { words: w, duration: 600, length, count: 3 };
  const [before] = buildEditorialMoments(raw, ctx);
  const [after] = buildEditorialMoments(raw, { ...ctx, visual: t });
  assert.equal(before.visual, undefined);
  assert.equal(before.visualBonus, undefined);
  assert.ok(after.visualBonus && after.visualBonus > 0 && after.visualBonus <= 6);
  assert.equal(after.score, before.score + after.visualBonus);
  assert.deepEqual(after.editorial?.scores, before.editorial?.scores, "la grille ne change pas");
  assert.equal(after.visual?.texts[0], "2 - 1");
  const why = explainMoment(after);
  assert.ok(why.strengths.some((s) => s.includes("But marqué") || s.includes("joueur")));
  assert.ok(why.summary.includes(String(after.visualBonus)));
});

test("vidéo sans parole : passages au son reclassés par ce qui se voit", () => {
  const moments = [
    { start: 0, end: 30, score: 70, title: "Son fort à 0:10" },
    { start: 100, end: 130, score: 66, title: "Son fort à 1:50" },
    { start: 200, end: 230, score: 64, title: "Son fort à 3:30" },
  ];
  const t = track(
    reading({ start: 0, end: 30, interest: 2, link: 2, coherence: "unknown", events: [], texts: [], unwatchable: true }),
    reading({ start: 100, end: 130, coherence: "unknown", interest: 9, link: 8, key: { t: 112, label: "Élimination décisive" } }),
  );
  const ranked = rankWithVisual(moments, t, 2);
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].start, 100, "l'action visible passe devant");
  assert.equal(ranked[0].title, "Élimination décisive");
  assert.ok(!ranked.some((m) => m.start === 0), "écran figé écarté");
  assert.deepEqual(rankWithVisual(moments, null, 2).map((m) => m.start), [0, 100], "sans analyse visuelle : ordre du son");
});

test("déroulé : passages déjà vus non renvoyés, échec signalé (l'analyse continue sans)", async () => {
  const w = words(0, 600);
  const candidates = [
    { id: "c1", start: 30, end: 60, signals: "" },
    { id: "c2", start: 100, end: 130, signals: "" },
  ];
  const file = new File([new Uint8Array(4)], "v.mp4");
  let sent: VisionRequest | null = null;
  const extract = async (_f: File, cands: { id: string; start: number; end: number; times: number[]; text: string; signals: string }[]) => ({
    candidates: cands.map((c) => ({ ...c, frames: c.times.map((t) => ({ t, data: "/9j/AAAA", bytes: 6 })) })),
    stats: { read: 0, kept: cands.reduce((n, c) => n + c.times.length, 0), duplicates: 0, bytes: 0, ms: 5 },
  });
  const request = async (body: VisionRequest) => {
    sent = body;
    return {
      model: "gemini-3.5-flash-lite",
      usage: null,
      results: body.candidates.map((c) => ({ id: c.id, summary: "Vu", interest: 7, link: 7, coherence: "match", events: [], texts: [], keyFrame: -1, keyLabel: "" })),
    };
  };
  const base = { file, candidates, words: w, duration: 600, language: "fr" as const, tier: "pro" as const, extract, request };
  const first = await runVisualAnalysis(base);
  assert.equal(first.fresh, 2);
  assert.ok(sent && (sent as VisionRequest).candidates.every((c) => c.frames.length >= 1 && !("focus" in (sent as object))));
  assert.ok(!JSON.stringify(sent).includes("v.mp4"), "le nom du fichier n'est jamais envoyé");

  sent = null;
  const again = await runVisualAnalysis({ ...base, cached: first.track });
  assert.equal(sent, null, "tout déjà vu : aucun appel");
  assert.equal(again.fresh, 0);
  assert.equal(again.stats.reused, 2);

  const partial = await runVisualAnalysis({ ...base, candidates: [...candidates, { id: "c3", start: 200, end: 230, signals: "" }], cached: first.track });
  assert.deepEqual((sent as unknown as VisionRequest).candidates.map((c) => c.id), ["c3"], "seul le nouveau passage part");
  assert.equal(partial.track?.readings.length, 3);

  await assert.rejects(
    runVisualAnalysis({
      ...base,
      request: async () => {
        throw new VisualError("quota", "quota");
      },
    }),
    (e: unknown) => e instanceof VisualError && e.code === "quota",
  );
  await assert.rejects(
    runVisualAnalysis({ ...base, request: async () => ({ model: "m", usage: null, results: [] }) }),
    (e: unknown) => e instanceof VisualError && e.code === "empty",
  );
  assert.ok(planCost({ candidates: [] }) > 0);
});

test("banc avant / après : clips réunis à l'aveugle, mesures et synthèse", async () => {
  const { poolClips, selectionMetrics, overlapShare, summarize, summaryMarkdown } = await import("../src/lib/ai/visual-bench");
  const a = [
    { start: 0, end: 30, score: 80, title: "a1" },
    { start: 100, end: 130, score: 70, title: "a2" },
    { start: 200, end: 230, score: 60, title: "a3" },
  ];
  const b = [
    { start: 300, end: 330, score: 82, title: "b1 (but vu à l'image)" },
    { start: 2, end: 31, score: 80, title: "a1 recalé" },
    { start: 100, end: 130, score: 71, title: "a2" },
  ];
  const pool = poolClips(a, b, 7);
  assert.equal(pool.length, 4, "un passage commun n'est noté qu'une fois");
  assert.equal(pool.filter((p) => p.rankA !== null && p.rankB !== null).length, 2);
  const note = (s: number) => (s === 300 ? 5 : s === 0 ? 4 : s === 100 ? 3 : 1);
  const ratings = pool.map((p) => note(p.start));
  const A = selectionMetrics(pool, ratings, "A", 3);
  const B = selectionMetrics(pool, ratings, "B", 3);
  assert.equal(A.rated, 3);
  assert.ok(Math.abs(A.meanAtK - 8 / 3) < 1e-9);
  assert.equal(B.meanAtK, 4);
  assert.ok(B.precisionAtK > A.precisionAtK);
  assert.ok(B.ndcgAtK > A.ndcgAtK && B.ndcgAtK <= 1);
  assert.ok(Math.abs(overlapShare(a, b) - 2 / 3) < 1e-9);
  const report = {
    version: 1 as const,
    at: "",
    category: "gaming" as const,
    video: { name: "v", duration: 600 },
    k: 3,
    a: { clips: a, analyzeMs: 1000, costUsd: 0.004 },
    b: { clips: b, analyzeMs: 1100, costUsd: 0.005, visualBonus: [3, 0, 0] },
    vision: { model: "m", candidates: 12, images: 48, bytes: 1, imageTokens: 13440, costUsd: 0.009, extractMs: 4000, callMs: 6000 },
    ratings: [],
    metrics: { A, B, overlap: overlapShare(a, b) },
  };
  const [row] = summarize([report, { ...report, category: "podcast", metrics: null }]);
  assert.equal(row.category, "gaming");
  assert.equal(row.videos, 1);
  assert.ok(Math.abs(row.totalCostB - 0.014) < 1e-9);
  assert.equal(row.extraSeconds, 10);
  assert.ok(summaryMarkdown([row]).includes("| Gaming | 1 |"));
});
