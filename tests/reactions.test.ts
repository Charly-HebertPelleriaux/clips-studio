/**
 * Réactions visibles : choix des images (plafonnées, jamais deux fois la même), indices
 * d'expression, réactions comparées à l'expression habituelle, lecture d'un passage avec la
 * transcription et les sons, effet limité sur le préclassement et la note.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  analyzeReactions,
  coverageOf,
  describeReactions,
  expressionIndices,
  faceReaction,
  planReactionSamples,
  PLAN,
  reactionSignal,
  reinforce,
  speakingAt,
  validReactions,
  type FaceReading,
  type ReactionFrame,
  type ReactionTrack,
} from "../src/lib/ai/reactions";
import { describeMeasures, interestScore, measure, reactionBonus, sentenceEnds } from "../src/lib/ai/editorial";
import { buildEditorialMoments, reactionPlan } from "../src/lib/ai/moments";
import { isReactionMeasure, isSoundMeasure, storedMeasure } from "../src/lib/ai/display";
import { setUiLanguage } from "../src/i18n";
import { YAMNET_STEP, type LabelFamily, type SoundTrack } from "../src/lib/audio/sound-events";
import type { TranscriptWord } from "../src/lib/ai/transcript";

/** Mots réguliers (1 par seconde, 0,6 s chacun) entre `from` et `to`, phrases de 5 mots. */
function words(from: number, to: number): TranscriptWord[] {
  const w: TranscriptWord[] = [];
  for (let t = from, k = 0; t < to; t += 1, k++) w.push({ text: (k + 1) % 5 === 0 ? "fin." : "mot", start: t, end: t + 0.6 });
  return w;
}

/** Piste sonore : [famille, début, fin, note]. */
function sounds(seconds: number, marks: [LabelFamily, number, number, number][]): SoundTrack {
  const n = Math.ceil(seconds / YAMNET_STEP);
  const families: Partial<Record<LabelFamily, number[]>> = {};
  for (const [f, a, b, v] of marks) {
    const arr = (families[f] ??= new Array(n).fill(0));
    for (let i = Math.round(a / YAMNET_STEP); i < Math.min(n, Math.round(b / YAMNET_STEP)); i++) arr[i] = v;
  }
  return { version: 1, model: "yamnet", step: YAMNET_STEP, families, other: new Array(n).fill(-1), otherScore: new Array(n).fill(0), labels: [] };
}

const NEUTRAL = [10, 8, 15, 10, 15, 8];
const SMILE = [75, 10, 15, 10, 30, 5];
const LAUGH = [70, 45, 20, 10, 55, 5];
const SURPRISE = [5, 30, 65, 45, 10, 5];
const OPEN = [5, 60, 20, 15, 10, 5];
const face = (e: number[], h = 0.3, x = 0.5): FaceReading => ({ x, y: 0.4, h, e });

/** Piste : un visage neutre toutes les 0,5 s sur [from, to[, sauf aux instants de `at` (expression donnée). */
function reactionTrack(from: number, to: number, at: [number, number[]][] = [], extra: Partial<ReactionFrame>[] = []): ReactionTrack {
  const frames: ReactionFrame[] = [];
  for (let t = from; t < to; t += 0.5) {
    const hit = at.find(([a]) => Math.abs(a - t) < 0.01);
    frames.push({ t, faces: [face(hit ? hit[1] : NEUTRAL)], motion: 2 });
  }
  for (const e of extra) {
    const f = frames.find((x) => Math.abs(x.t - (e.t ?? -1)) < 0.01);
    if (f) Object.assign(f, e);
  }
  return { version: 1, model: "face_landmarker", windows: [[from, to]], frames };
}

test("indices d'expression tirés des coefficients de MediaPipe", () => {
  const e = expressionIndices({
    mouthSmileLeft: 0.8,
    mouthSmileRight: 0.6,
    jawOpen: 0.5,
    browInnerUp: 0.2,
    browOuterUpLeft: 0.6,
    browOuterUpRight: 0.4,
    eyeWideLeft: 0.3,
    eyeWideRight: 0.1,
    cheekSquintLeft: 0.4,
    cheekSquintRight: 0.4,
    eyeSquintLeft: 0.1,
    eyeSquintRight: 0.1,
    mouthFrownLeft: 0.1,
    browDownLeft: 0.2,
    browDownRight: 0.2,
  });
  assert.deepEqual(e, [70, 50, 50, 20, 40, 20]);
  assert.deepEqual(expressionIndices({}), [0, 0, 0, 0, 0, 0], "coefficients absents : zéro, jamais d'erreur");
});

test("choix des images : plafonné, priorité à l'ouverture et aux sons, jamais deux fois le même instant", () => {
  const w = words(0, 200);
  const s = sounds(200, [["laughter", 20, 22, 70]]);
  const windows = Array.from({ length: 40 }, (_, i) => ({ start: i * 5, end: i * 5 + 30 }));
  const plan = planReactionSamples(windows, w, s);
  assert.ok(plan.total <= PLAN.budget, "budget total respecté");
  assert.ok(plan.windows.length <= Math.floor(PLAN.budget / PLAN.minPerWindow));
  for (const win of plan.windows) {
    assert.ok(win.times.length <= PLAN.maxPerWindow);
    assert.deepEqual(win.times, [...win.times].sort((a, b) => a - b), "dans l'ordre");
    assert.ok(win.times.every((t) => t >= win.start && t < win.end));
  }
  const all = plan.windows.flatMap((x) => x.times).sort((a, b) => a - b);
  for (let i = 1; i < all.length; i++) assert.ok(all[i] - all[i - 1] >= PLAN.dedupe - 1e-9, "aucune image lue deux fois");
  const first = plan.windows[0];
  assert.ok(first.times.includes(0.4), "ouverture examinée");
  assert.ok(all.some((t) => t > 20 && t < 22.5), "juste après le rire entendu");
  assert.equal(planReactionSamples([], w).total, 0);
});

test("la personne parle-t-elle ?", () => {
  const w = words(0, 10);
  assert.ok(speakingAt(w, 2.3));
  assert.ok(speakingAt(w, 2.7), "tolérance de 0,15 s");
  assert.ok(!speakingAt(w, 2.8));
  assert.ok(!speakingAt(w, 30));
});

test("réaction d'un visage, comparée à son expression habituelle", () => {
  const quiet = { speaking: false };
  assert.equal(faceReaction(NEUTRAL, NEUTRAL, quiet), null);
  assert.equal(faceReaction(SMILE, NEUTRAL, quiet)?.kind, "smile");
  assert.equal(faceReaction(LAUGH, NEUTRAL, quiet)?.kind, "laugh");
  assert.equal(faceReaction(SURPRISE, NEUTRAL, quiet)?.kind, "surprise");
  assert.equal(faceReaction([5, 55, 60, 40, 10, 5], NEUTRAL, quiet)?.kind, "shock");
  assert.equal(faceReaction(OPEN, NEUTRAL, quiet)?.kind, "mouthOpen");
  assert.equal(faceReaction(OPEN, NEUTRAL, { speaking: true }), null, "bouche ouverte en parlant : c'est la parole");
  assert.equal(faceReaction(SMILE, SMILE, quiet), null, "sourire habituel de la personne : pas une réaction");
  assert.equal(faceReaction([10, 8, 15, 10, 15, 50], NEUTRAL, quiet)?.kind, "emotion");
});

test("événements : confirmés, un seul par réaction, expression permanente sans valeur", () => {
  const w = words(0, 4); // parle au début seulement
  // Sourire sur deux images voisines : confirmé ; sourire léger isolé : non.
  const t1 = reactionTrack(0, 30, [
    [10, SMILE],
    [10.5, SMILE],
    [20, [50, 8, 15, 10, 15, 8]],
  ]);
  const a = analyzeReactions(t1, w);
  const smiles = a.events.filter((e) => e.kind === "smile");
  assert.equal(smiles.length, 1);
  assert.equal(smiles[0].frames, 2);
  assert.ok(smiles[0].silent);

  // Deux personnes qui rient en même temps : un seul rire.
  const t2 = reactionTrack(0, 30);
  const f = t2.frames.find((x) => x.t === 12)!;
  f.faces = [face(LAUGH, 0.3, 0.3), face(LAUGH, 0.3, 0.7)];
  assert.equal(analyzeReactions(t2, w).events.filter((e) => e.kind === "laugh").length, 1);

  // Quelqu'un qui sourit tout le temps : c'est son expression habituelle, pas une réaction.
  const always = reactionTrack(0, 30, Array.from({ length: 60 }, (_, i) => [i * 0.5, i % 2 ? SMILE : [70, 8, 15, 10, 30, 5]] as [number, number[]]));
  assert.equal(analyzeReactions(always, w).events.filter((e) => e.kind === "smile").length, 0);
  // … ou très souvent (40 % des images) : le sourire ne vaut plus rien.
  const often = reactionTrack(0, 30, Array.from({ length: 24 }, (_, i) => [i * 0.5, SMILE] as [number, number[]]));
  const b = analyzeReactions(often, w);
  assert.equal(b.salience.smile, 0);
  assert.equal(reactionSignal(often, w, 0, 30)?.cues.filter((c) => c.kind === "smile").every((c) => c.points === 0), true);

  // Pistes abîmées : ignorées.
  assert.ok(validReactions(t1));
  assert.ok(!validReactions({ version: 1, windows: [], frames: [{ t: 1, faces: [{ e: [1, 2] }] }] }));
  assert.ok(!validReactions(null));
});

test("mouvement soudain : au-dessus de l'habituel, jamais sur un changement de plan", () => {
  const w = words(0, 2);
  const t = reactionTrack(0, 30, [], [
    { t: 10, motion: 25 },
    { t: 20, motion: 40, cut: true },
  ]);
  const motions = analyzeReactions(t, w).events.filter((e) => e.kind === "motion");
  assert.equal(motions.length, 1);
  assert.equal(motions[0].peak, 10);
});

test("lecture d'un passage : contexte (son marquant, rires, phrase), plafonds, passage non examiné", () => {
  const w = words(0, 8);
  const heard = sounds(60, [
    ["surprise", 14, 15, 60],
    ["laughter", 29.5, 31.5, 70],
  ]);
  const t = reactionTrack(0, 60, [
    [15, SURPRISE],
    [30, SMILE],
    [30.5, SMILE],
  ]);
  const s = reactionSignal(t, w, 10, 40, heard)!;
  assert.ok(s);
  const surprise = s.cues.find((c) => c.kind === "surprise")!;
  assert.ok(surprise.afterAction, "surprise juste après un son marquant");
  const smile = s.cues.find((c) => c.kind === "smile")!;
  assert.ok(smile.laughter, "sourire accompagné de rires : séquence amusante");
  assert.ok(smile.points > 2);
  assert.ok(s.interest > 0 && s.interest <= 12);
  assert.ok(s.bonus <= 4);
  const lines = describeReactions(s);
  assert.ok(lines.includes("expression de surprise après un son ou un mouvement marquant"), lines.join(" | "));
  assert.ok(lines.includes("sourire visible avec des rires entendus"), lines.join(" | "));
  assert.ok(lines.every(isReactionMeasure));
  assert.ok(lines.every((l) => !isSoundMeasure(l)));

  // Sans son : la surprise compte moins.
  const alone = reactionSignal(t, w, 10, 40)!;
  assert.ok(alone.interest < s.interest);
  // Passage hors des parties examinées : on ne sait rien (null), ce n'est pas « aucune réaction ».
  assert.equal(reactionSignal(t, w, 70, 100), null);
  assert.equal(coverageOf(t, 50, 70), 0.5);
  assert.equal(reactionSignal(undefined, w, 0, 30), null);
});

test("préclassement : une réaction renforce un bon passage, compte moins pour un passage faible", () => {
  assert.equal(reinforce(12, 60), 12);
  assert.equal(reinforce(12, 48), 9);
  assert.equal(reinforce(12, 30), 6);
  const w = words(0, 60);
  const ends = sentenceEnds(w);
  const t = reactionTrack(0, 60, [
    [20, SURPRISE],
    [20.5, SURPRISE],
  ]);
  const plain = measure(w, ends, 10, 40)!;
  const seen = measure(w, ends, 10, 40, undefined, undefined, t)!;
  assert.ok(seen.reactions && seen.reactions.interest > 0);
  assert.ok(interestScore(seen) > interestScore(plain));
  assert.ok(interestScore(seen) - interestScore(plain) <= 12);
  assert.ok(describeMeasures(seen).some(isReactionMeasure));
  assert.equal(measure(w, ends, 10, 40)!.reactions, undefined, "sans piste : rien ne change");
  assert.equal(reactionBonus(seen, 40), 0, "passage faible : la réaction ne le sauve pas");
  assert.equal(reactionBonus(seen, 70), seen.reactions!.bonus);
});

test("note : quelques points pour les réactions, grille inchangée", () => {
  const w = words(0, 120);
  const t = reactionTrack(25, 65, [
    [40, SURPRISE],
    [40.5, SURPRISE],
    [50, LAUGH],
    [50.5, LAUGH],
  ]);
  const raw = [{ start: 30, end: 60, title: "T", scores: { formatFit: 7, audience: 7, hook: 7, narrative: 7, originality: 7, trends: 5 }, confidence: "high" }];
  const ctx = { words: w, duration: 120, length: { min: 15, max: 45 }, count: 3 };
  const [plain] = buildEditorialMoments(raw, ctx);
  const [seen] = buildEditorialMoments(raw, { ...ctx, reactions: t });
  assert.ok(seen.editorial?.reactionBonus && seen.editorial.reactionBonus <= 4);
  assert.equal(seen.score, plain.score + seen.editorial!.reactionBonus!);
  assert.deepEqual(plain.editorial?.scores, seen.editorial?.scores);
  assert.equal(plain.editorial?.reactionBonus, undefined);
});

test("plan de la vidéo : sur les candidats du préclassement seulement", () => {
  const w = words(0, 600);
  const plan = reactionPlan(w, { min: 15, max: 45 }, 600);
  assert.ok(plan.windows.length > 0 && plan.windows.length <= 32);
  assert.ok(plan.total <= PLAN.budget);
  assert.equal(reactionPlan([], { min: 15, max: 45 }, 600).total, 0);
});

test("affichage : réactions traduites en anglais", () => {
  setUiLanguage("en");
  try {
    assert.equal(storedMeasure("sourire visible avec des rires entendus"), "visible smile with laughter heard");
    assert.equal(storedMeasure("expression de surprise dès le début"), "surprised expression right at the start");
    assert.equal(storedMeasure("mouvement soudain suivi d'une réaction"), "sudden movement followed by a reaction");
    assert.equal(storedMeasure("rire visible sans paroles"), "visible laugh without words");
  } finally {
    setUiLanguage("fr");
  }
});
