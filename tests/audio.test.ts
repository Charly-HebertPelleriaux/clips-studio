import assert from "node:assert/strict";
import { test } from "node:test";
import { planAudioChunks } from "../src/lib/video/extract-audio";

test("tranches de 10 minutes qui se chevauchent de 2 secondes", () => {
  const plans = planAudioChunks(3600);
  assert.equal(plans.length, 6);
  assert.deepEqual(plans[0], { index: 0, start: 0, end: 602 });
  assert.deepEqual(plans[5], { index: 5, start: 3000, end: 3600 });
  for (let i = 1; i < plans.length; i++) assert.ok(plans[i].start < plans[i - 1].end, "chevauchement");
});

test("vidéo courte : une seule tranche", () => {
  assert.deepEqual(planAudioChunks(60), [{ index: 0, start: 0, end: 60 }]);
});

test("une toute petite fin est rattachée à la tranche précédente", () => {
  const plans = planAudioChunks(1210);
  assert.equal(plans.length, 2);
  assert.equal(plans[1].end, 1210);
});

test("durée invalide : aucune tranche", () => {
  assert.deepEqual(planAudioChunks(0), []);
  assert.deepEqual(planAudioChunks(Number.NaN), []);
});

test("partie à analyser : tranches de son de la partie seulement", () => {
  const plans = planAudioChunks(5400, 600, 2, 3600);
  assert.equal(plans[0].start, 3600);
  assert.equal(plans[plans.length - 1].end, 5400);
  assert.equal(plans.length, 3);
  assert.deepEqual(plans.map((p) => p.index), [0, 1, 2]);
  assert.deepEqual(planAudioChunks(100, 600, 2, 100), [], "partie vide");
});
