import assert from "node:assert/strict";
import { test } from "node:test";
import { addKeyframe, createClip, framingAt, needsCompositing, removeKeyframe, setFramingAt } from "../src/lib/edit-plan";
import { activeCue, hookOpacity, wrapText } from "../src/lib/video/overlays";

const measure = (s: string) => s.length * 10;

test("coupe le texte en lignes qui tiennent dans la largeur", () => {
  assert.deepEqual(wrapText("Personne ne parle de ça", 120, measure), ["Personne ne", "parle de ça"]);
  assert.deepEqual(wrapText("   un   ", 120, measure), ["un"]);
  assert.deepEqual(wrapText("anticonstitutionnellement court", 100, measure), [
    "anticonstitutionnellement",
    "court",
  ]);
  assert.deepEqual(wrapText("", 100, measure), []);
});

test("accroche : visible dès la première image, fondu en fin d'affichage", () => {
  const hook = { text: "Regardez bien", position: "top" as const, duration: 3 };
  assert.equal(hookOpacity(hook, 10, 40, 10), 1, "première image");
  assert.equal(hookOpacity(hook, 10, 40, 12), 1);
  assert.ok(hookOpacity(hook, 10, 40, 12.9) < 1, "fondu");
  assert.equal(hookOpacity(hook, 10, 40, 13.5), 0, "terminée");
  assert.equal(hookOpacity({ ...hook, duration: null }, 10, 40, 39.9), 1, "tout le clip");
  assert.equal(hookOpacity({ ...hook, text: "  " }, 10, 40, 11), 0, "texte vide");
  assert.equal(hookOpacity(undefined, 10, 40, 11), 0);
});

test("sous-titre affiché à l'instant donné", () => {
  const subs = {
    style: "classic" as const,
    cues: [
      { start: 5, end: 7, text: "Bonjour" },
      { start: 7, end: 9, text: "à tous" },
    ],
  };
  assert.equal(activeCue(subs, 6)?.text, "Bonjour");
  assert.equal(activeCue(subs, 7)?.text, "à tous");
  assert.equal(activeCue(subs, 9), null);
  assert.equal(activeCue(undefined, 6), null);
});

test("cadrage animé : interpolation douce entre les points", () => {
  const f = { mode: "manual" as const, x: 0.5, y: 0.5, keyframes: [{ t: 10, x: 0, y: 0.5 }, { t: 20, x: 1, y: 0.5 }] };
  assert.deepEqual(framingAt(f, 5), { x: 0, y: 0.5 }, "avant le premier point");
  assert.deepEqual(framingAt(f, 25), { x: 1, y: 0.5 }, "après le dernier point");
  assert.equal(framingAt(f, 15).x, 0.5, "à mi-chemin");
  assert.ok(framingAt(f, 11).x < 0.1, "démarrage en douceur");
  assert.deepEqual(framingAt({ mode: "manual", x: 0.3, y: 0.7 }, 12), { x: 0.3, y: 0.7 }, "cadrage fixe");
});

test("cadrage animé : ajout, modification et retrait de points", () => {
  const fixed = { mode: "manual" as const, x: 0.2, y: 0.5 };
  const animated = addKeyframe(fixed, 10, 15);
  assert.deepEqual(animated.keyframes, [
    { t: 10, x: 0.2, y: 0.5 },
    { t: 15, x: 0.2, y: 0.5 },
  ]);

  const moved = setFramingAt(animated, 15.1, { x: 0.9, y: 0.5 });
  assert.equal(moved.keyframes?.length, 2, "point proche modifié, pas de doublon");
  assert.equal(moved.keyframes?.[1].x, 0.9);

  const added = setFramingAt(moved, 12, { x: 0.5, y: 0.4 });
  assert.deepEqual(added.keyframes?.map((k) => k.t), [10, 12, 15], "nouveau point inséré dans l'ordre");

  const back = removeKeyframe(removeKeyframe(added, 12), 15);
  assert.deepEqual(back, { mode: "manual", x: 0.2, y: 0.5 }, "un seul point restant : cadrage fixe");

  assert.deepEqual(setFramingAt(fixed, 30, { x: 2, y: -1 }), { mode: "manual", x: 1, y: 0 }, "fixe, borné");
});

test("rendu image par image seulement quand il est utile", () => {
  const clip = createClip(0, 10);
  assert.equal(needsCompositing(clip), false);
  assert.equal(needsCompositing({ ...clip, hook: { text: " ", position: "top", duration: null } }), false);
  assert.equal(needsCompositing({ ...clip, hook: { text: "Hey", position: "top", duration: null } }), true);
  assert.equal(needsCompositing({ ...clip, framing: addKeyframe(clip.framing, 0, 5) }), true);
});

test("karaoké : un mot allumé à la fois, sans trou pendant les pauses ; classique : rien d'allumé", async () => {
  const { karaokeStates } = await import("../src/lib/video/overlays");
  const words = [
    { start: 10, end: 10.4 },
    { start: 10.4, end: 10.8 },
    { start: 11.5, end: 12 }, // pause de 0,7 s avant ce mot
  ];
  assert.deepEqual(karaokeStates(words, 9.9), ["future", "future", "future"]);
  assert.deepEqual(karaokeStates(words, 10.1), ["active", "future", "future"]);
  assert.deepEqual(karaokeStates(words, 11.0), ["past", "active", "future"]); // pause : le mot reste allumé
  assert.deepEqual(karaokeStates(words, 11.6), ["past", "past", "active"]);
  assert.deepEqual(karaokeStates(words, null), ["plain", "plain", "plain"]);
});
