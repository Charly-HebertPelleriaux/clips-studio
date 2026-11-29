import assert from "node:assert/strict";
import { test } from "node:test";
import { keepRelevant, momentCount, sanitizeMoments, snapToWords, transcriptLines } from "../src/lib/ai/moments";

const len = { min: 30, max: 60 };
const m = (start: number, end: number, score: number, extra: Record<string, unknown> = {}) => ({
  start, end, score, title: "Titre", reason: "Raison", hook: "Accroche", ...extra,
});

test("nombre de moments selon la durée de la vidéo", () => {
  assert.equal(momentCount(221), 4);
  assert.equal(momentCount(600), 10);
  assert.equal(momentCount(1668), 10, "27 min 48 : 10 au plus");
  assert.equal(momentCount(3600), 10);
  assert.equal(momentCount(7200), 10);
});

test("les propositions invalides sont écartées, les autres classées par note", () => {
  const out = sanitizeMoments(
    [
      m(10, 50, 70),
      m(100, 140, 92),
      { ...m(0, 50, 99), start: "x" }, // instant illisible (réponse de l'IA mal formée)
      m(200, 205, 95), // trop court
      m(300, 500, 95), // trop long
      m(110, 150, 80), // chevauche le moment noté 92
    ],
    600,
    len,
    5,
  );
  assert.deepEqual(out.map((x) => [x.start, x.score]), [[100, 92], [10, 70]]);
});

test("bornes ramenées dans la vidéo, note bornée, textes nettoyés et raccourcis", () => {
  const [x] = sanitizeMoments([m(-3, 40, 140, { title: "  Un   titre  ", hook: "a".repeat(200) })], 38, len, 3);
  assert.equal(x.start, 0);
  assert.equal(x.end, 38);
  assert.equal(x.score, 100);
  assert.equal(x.title, "Un titre");
  assert.equal(x.hook.length, 120);
});

test("nombre maximal respecté", () => {
  const raw = Array.from({ length: 8 }, (_, i) => m(i * 100, i * 100 + 40, 50 + i));
  assert.equal(sanitizeMoments(raw, 1000, len, 3).length, 3);
});

test("calage sur des mots entiers", () => {
  const words = [
    { text: "Avant", start: 9.0, end: 9.6 },
    { text: "Voici", start: 10.2, end: 10.6 },
    { text: "la", start: 10.6, end: 10.7 },
    { text: "fin.", start: 39.4, end: 40.3 },
    { text: "Après", start: 41.5, end: 42 },
  ];
  const snapped = snapToWords({ ...m(10, 40, 80) }, words, 100);
  assert.equal(+snapped.start.toFixed(2), 10.05, "démarre juste avant « Voici »");
  assert.equal(+snapped.end.toFixed(2), 40.55, "finit juste après « fin. »");
});

test("transcription envoyée en lignes horodatées", () => {
  const words = Array.from({ length: 40 }, (_, i) => ({ text: i === 19 ? "fin." : "mot", start: i * 0.3, end: i * 0.3 + 0.25 }));
  const lines = transcriptLines(words);
  assert.equal(lines.length, 2, "coupé à la fin de phrase");
  assert.equal(lines[0].t, 0);
  assert.equal(lines[1].t, 6);
});

test("au-delà de 3, seuls les passages vraiment faibles face au meilleur sont écartés", () => {
  const scores = (list: { score: number }[]) => keepRelevant(list).map((x) => x.score);
  assert.deepEqual(scores([88, 84, 70, 66, 61, 57, 52, 48, 40, 35].map((score) => ({ score }))), [88, 84, 70, 66, 61, 57, 52, 48]);
  assert.deepEqual(scores([62, 30, 28, 25].map((score) => ({ score }))), [62, 30, 28], "les 3 premiers restent toujours");
  assert.deepEqual(scores([75, 74, 73, 72, 71, 70, 69, 68, 67, 66].map((score) => ({ score }))).length, 10, "10 bons : 10 proposés");
});

test("transcription envoyée à l'IA : les réactions entendues sont notées en fin de ligne", async () => {
  const { YAMNET_STEP } = await import("../src/lib/audio/sound-events");
  const n = Math.ceil(30 / YAMNET_STEP);
  const laughter = new Array(n).fill(0);
  for (let i = Math.round(6 / YAMNET_STEP); i < Math.round(8 / YAMNET_STEP); i++) laughter[i] = 80;
  const sounds = { version: 1 as const, model: "yamnet" as const, step: YAMNET_STEP, families: { laughter }, other: new Array(n).fill(-1), otherScore: new Array(n).fill(0), labels: [] };
  const words = [
    { text: "Et", start: 0, end: 0.3 },
    { text: "là,", start: 0.4, end: 0.7 },
    { text: "il", start: 0.8, end: 1 },
    { text: "tombe.", start: 1.1, end: 1.5 },
    { text: "Bref.", start: 10, end: 10.4 },
  ];
  const lines = transcriptLines(words, sounds);
  assert.deepEqual(lines.map((l) => l.text), ["Et là, il tombe. (rires)", "Bref."]);
  assert.deepEqual(transcriptLines(words).map((l) => l.text), ["Et là, il tombe.", "Bref."], "sans sons : inchangé");
});
