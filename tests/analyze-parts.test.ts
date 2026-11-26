/**
 * Vidéo longue analysée en tranches parallèles (supabase/functions/analyze/parts.ts) : découpe,
 * lignes de chaque tranche, re-vérification des passages (même période → le meilleur seul).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeMoments, mergeVideo, partLines, splitParts } from "../supabase/functions/analyze/parts";

test("tranches : une seule jusqu'à 10 min, demande inchangée", () => {
  assert.deepEqual(splitParts(600, 10), [{ from: 0, to: 600, count: 10 }]);
});

test("tranches : 31 min → 4 tranches couvrant toute la vidéo, un peu plus que leur part", () => {
  const parts = splitParts(31 * 60, 10);
  assert.equal(parts.length, 4);
  assert.equal(parts[0].from, 0);
  assert.equal(parts[3].to, 31 * 60);
  for (let i = 1; i < parts.length; i++) assert.equal(parts[i].from, parts[i - 1].to);
  assert.ok(parts.every((p) => p.count === 4));
});

test("tranches : jamais plus de 8 appels, même pour 3 h 30", () => {
  assert.equal(splitParts(210 * 60, 10).length, 8);
});

test("lignes d'une tranche : contexte avant, de quoi finir un passage après", () => {
  const lines = [0, 500, 580, 700, 800, 900].map((t) => ({ t, text: "" }));
  const got = partLines(lines, { from: 600, to: 800, count: 3 }, 90).map((l) => l.t);
  assert.deepEqual(got, [580, 700, 800]);
});

test("re-vérification : deux passages sur la même période, seul le meilleur reste", () => {
  const a = [{ start: 590, end: 630, score: 70 }];
  const b = [
    { start: 600, end: 640, score: 80 },
    { start: 700, end: 740, score: 60 },
  ];
  assert.deepEqual(mergeMoments([a, b], 10, false), [b[0], b[1]]);
});

test("re-vérification : plafond de l'offre, et passages de la consigne d'abord", () => {
  const list = [
    { start: 0, end: 30, score: 90 },
    { start: 100, end: 130, score: 50, focusMatch: true },
    { start: 200, end: 230, score: 80 },
  ];
  assert.deepEqual(mergeMoments([list], 2, false).map((m) => m.start), [0, 200]);
  assert.deepEqual(mergeMoments([list], 2, true).map((m) => m.start), [100, 0]);
});

test("ce que dit la vidéo : réuni depuis les tranches", () => {
  const v = mergeVideo([
    { topic: "Boulangerie", summary: "Début.", references: ["Paris"], recentTopics: [] },
    null,
    { topic: "Autre", summary: "Fin.", references: ["Paris", "Lyon"], recentTopics: ["prix du blé"] },
  ]);
  assert.deepEqual(v, { topic: "Boulangerie", summary: "Début. Fin.", references: ["Paris", "Lyon"], recentTopics: ["prix du blé"] });
});
