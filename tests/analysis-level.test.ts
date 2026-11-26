import assert from "node:assert/strict";
import { test } from "node:test";
import { analysisModels, levelAllowed } from "../src/lib/ai/level";
import type { Offer } from "../src/lib/offer";

const free = { plan: "free", developer: false, deepAnalysis: false, visualAnalysesPerMonth: 0 } as unknown as Offer;
const pro = { plan: "pro", developer: false, deepAnalysis: false, visualAnalysesPerMonth: 60 } as unknown as Offer;
const ultra = { plan: "ultra", developer: false, deepAnalysis: true, visualAnalysesPerMonth: 120 } as unknown as Offer;

test("Auto : le meilleur modèle de l'offre", () => {
  assert.deepEqual(analysisModels("auto", null, "on"), { text: "lite", vision: null });
  assert.deepEqual(analysisModels("auto", free, "on"), { text: "lite", vision: null });
  assert.deepEqual(analysisModels("auto", pro, "on"), { text: "lite", vision: "lite" });
  assert.deepEqual(analysisModels("auto", ultra, "on"), { text: "flash", vision: "flash" });
});

test("Standard et Supérieur, jamais plus que l'offre", () => {
  assert.deepEqual(analysisModels("standard", ultra, "on"), { text: "lite", vision: "lite" });
  assert.deepEqual(analysisModels("superior", pro, "on"), { text: "lite", vision: "lite" });
  assert.equal(levelAllowed("superior", pro), false);
  assert.equal(levelAllowed("superior", ultra), true);
});

test("analyse approfondie : seulement avec l'accord", () => {
  assert.equal(analysisModels("auto", ultra, "ask").vision, null);
  assert.equal(analysisModels("auto", ultra, "off").vision, null);
});
