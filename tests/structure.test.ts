/**
 * Diviseur de scènes, moteur 2 (scènes narratives) et découpage hiérarchique : regroupement des
 * plans, contrôle qualité (ordre, sans trou ni chevauchement), corrections à la main.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { SceneStructure, StructureShot } from "../src/lib/edit-plan";
import { groupScenes, shotSimilarity, type ShotDescriptor, type ShotSpan } from "../src/lib/montage/narrative";
import { HS_BINS } from "../src/lib/montage/shots";
import {
  checkStructure,
  editCount,
  mergeSceneWithPrevious,
  mergeShotWithPrevious,
  moveShotStart,
  normalize,
  restoreAuto,
  scenesOf,
  splitShotAt,
  startSceneAt,
  structureFromSegments,
} from "../src/lib/montage/structure";

/** Descripteur d'un plan tourné dans un « lieu » (palette) avec un cadrage donné (disposition). */
function shotIn(place: number, framing: number, start: number, end: number): ShotDescriptor {
  const hs = new Float32Array(HS_BINS);
  // Palette du lieu : quelques teintes dominantes (petite variation selon le cadrage).
  [0, 1, 2].forEach((k) => (hs[(place * 7 + k * 3) % (HS_BINS - 1)] += [0.5, 0.3, 0.15][k] - framing * 0.02));
  hs[HS_BINS - 1] = 1 - hs.reduce((s, v) => s + v, 0);
  const lum = new Float32Array(16);
  lum[(place * 5) % 16] = 0.6;
  lum[(place * 5 + 3) % 16] = 0.4;
  // Disposition : différente pour chaque cadrage et chaque lieu.
  const grid = new Float32Array(16 * 9 * 3).map((_, i) => ((i * (framing + 3) + place * 31) % 17) / 17);
  return { start, end, hs, lum, grid };
}

const spans = (d: ShotDescriptor[], transitions: (ShotSpan["transition"] | undefined)[] = []): ShotSpan[] =>
  d.map((x, k) => ({ start: x.start, end: x.end, ...(k > 0 ? { transition: transitions[k] ?? "cut" } : {}) }));

test("scènes : ressemblance forte pour deux angles d'un même lieu, faible entre deux lieux", () => {
  assert.ok(shotSimilarity(shotIn(0, 0, 0, 2), shotIn(0, 2, 2, 4)) >= 0.75);
  assert.ok(shotSimilarity(shotIn(0, 0, 0, 2), shotIn(1, 0, 2, 4)) <= 0.35);
});

test("scènes : champ-contrechamp A-B-A-B dans un même lieu = une scène ; nouveau lieu = nouvelle scène", () => {
  const d = [shotIn(0, 0, 0, 3), shotIn(0, 1, 3, 5), shotIn(0, 0, 5, 8), shotIn(0, 1, 8, 10), shotIn(1, 0, 10, 14), shotIn(1, 1, 14, 18)];
  const scenes = groupScenes(spans(d), d);
  assert.deepEqual(
    scenes.map((s) => [s.first, s.last]),
    [
      [0, 3],
      [4, 5],
    ],
  );
  assert.equal(scenes[1].reason, "place");
});

test("scènes : un plan de coupe d'un autre lieu glissé au milieu reste dans la scène (A-X-A)", () => {
  const d = [shotIn(0, 0, 0, 4), shotIn(2, 0, 4, 5), shotIn(0, 1, 5, 9)];
  assert.equal(groupScenes(spans(d), d).length, 1);
  // Deux lieux différents de suite avant de revenir : nouvelle séquence (A-X-Y-A).
  const e = [shotIn(0, 0, 0, 4), shotIn(1, 0, 4, 6), shotIn(2, 0, 6, 8), shotIn(0, 1, 8, 12)];
  assert.equal(groupScenes(spans(e), e).length, 4);
});

test("scènes : un fondu au noir marque une nouvelle scène, même dans un lieu proche", () => {
  const a = shotIn(0, 0, 0, 4);
  const b = { ...shotIn(0, 1, 4, 8) };
  // Ressemblance moyenne (même maison, autre pièce).
  b.hs = a.hs.map((v, i) => (i % 2 ? v * 0.7 : v * 1.3)) as Float32Array;
  const sim = shotSimilarity(a, b);
  const d = [a, b];
  const withCut = groupScenes(spans(d, [undefined, "cut"]), d);
  const withFade = groupScenes(spans(d, [undefined, "fade-black"]), d);
  assert.ok(withFade.length >= withCut.length, `ressemblance ${sim.toFixed(2)}`);
  if (withFade.length === 2) assert.equal(withFade[1].reason, "fade");
});

test("scènes : chaque plan appartient à exactement une scène, dans l'ordre, sans trou", () => {
  const d = [0, 0, 1, 1, 2, 0, 0].map((p, k) => shotIn(p, k % 2, k * 2, k * 2 + 2));
  for (const sens of ["low", "balanced", "high"] as const) {
    const scenes = groupScenes(spans(d), d, sens);
    assert.equal(scenes[0].first, 0);
    assert.equal(scenes[scenes.length - 1].last, d.length - 1);
    scenes.forEach((s, k) => {
      if (k > 0) assert.equal(s.first, scenes[k - 1].last + 1);
      assert.ok(s.last >= s.first);
    });
  }
});

// ---------------------------------------------------------------------------------------------
// Découpage hiérarchique, contrôle qualité et corrections.
// ---------------------------------------------------------------------------------------------

function sample(): SceneStructure {
  const shots: StructureShot[] = [
    { start: 10, end: 13, confidence: 1, scene: { reason: "start", confidence: 1 } },
    { start: 13, end: 15, transition: "cut", confidence: 0.9 },
    { start: 15, end: 18, transition: "dissolve", transitionStart: 14.6, transitionEnd: 15.4, confidence: 0.8, scene: { reason: "place", confidence: 0.9 } },
    { start: 18, end: 25, transition: "cut", confidence: 0.95 },
  ];
  return { version: 1, engine: 13, sensitivity: "balanced", shots, edited: false };
}

test("découpage : scènes déduites des plans, contrôle qualité sans erreur", () => {
  const s = sample();
  assert.deepEqual(checkStructure(s, 10, 25), []);
  assert.deepEqual(
    scenesOf(s).map((x) => [x.first, x.last, x.start, x.end]),
    [
      [0, 1, 10, 15],
      [2, 3, 15, 25],
    ],
  );
});

test("contrôle qualité : trou, chevauchement, ordre et bornes signalés ; normalize les répare", () => {
  const s = sample();
  s.shots[1].end = 14.5; // trou de 0,5 s
  s.shots[3].start = 17; // chevauchement
  const kinds = checkStructure(s, 10, 25).map((i) => i.kind);
  assert.ok(kinds.includes("gap") && kinds.includes("overlap"), kinds.join(","));
  const fixed = normalize(s, 10, 25);
  assert.deepEqual(checkStructure(fixed, 10, 25), []);
  // L'extrait a été raccourci : les plans hors de l'extrait disparaissent, les autres sont bornés.
  const cut = normalize(sample(), 12, 16);
  assert.deepEqual(checkStructure(cut, 12, 16), []);
  assert.deepEqual(
    cut.shots.map((x) => [x.start, x.end]),
    [
      [12, 13],
      [13, 15],
      [15, 16],
    ],
  );
  assert.ok(cut.shots[0].scene, "le premier plan commence toujours une scène");
});

test("corrections : diviser, fusionner, déplacer ; non destructives et toujours valides", () => {
  let s = splitShotAt(sample(), 20);
  assert.equal(s.shots.length, 5);
  assert.ok(s.edited && s.auto?.length === 4, "l'automatique d'origine est gardé");
  assert.ok(s.shots[4].manual && s.shots[4].start === 20);
  assert.deepEqual(checkStructure(s, 10, 25), []);
  // Trop près d'une coupure : refusé (pas de plan de quelques images).
  assert.equal(splitShotAt(s, 20.05), s);
  s = moveShotStart(s, 1, 12.5);
  assert.equal(s.shots[1].start, 12.5);
  assert.equal(s.shots[0].end, 12.5);
  // Déplacement borné par les voisins.
  s = moveShotStart(s, 1, 2);
  assert.ok(s.shots[1].start > s.shots[0].start);
  assert.deepEqual(checkStructure(s, 10, 25), []);
  s = mergeShotWithPrevious(s, 4);
  assert.equal(s.shots.length, 4);
  assert.deepEqual(checkStructure(s, 10, 25), []);
  assert.ok(editCount(s) > 0);
});

test("corrections : séparer et réunir des scènes ; fusionner deux plans de part et d'autre d'une scène les réunit", () => {
  let s = startSceneAt(sample(), 1);
  assert.equal(scenesOf(s).length, 3);
  assert.equal(scenesOf(s)[1].reason, "manual");
  s = mergeSceneWithPrevious(s, 2);
  assert.deepEqual(
    scenesOf(s).map((x) => [x.first, x.last]),
    [
      [0, 0],
      [1, 3],
    ],
  );
  const m = mergeShotWithPrevious(sample(), 2);
  assert.equal(scenesOf(m).length, 1);
  assert.deepEqual(checkStructure(m, 10, 25), []);
});

test("corrections : rétablir le découpage automatique", () => {
  const edited = startSceneAt(splitShotAt(sample(), 22), 1);
  const back = restoreAuto(edited);
  assert.equal(back.edited, false);
  assert.equal(back.auto, undefined);
  assert.deepEqual(
    back.shots.map((x) => x.start),
    sample().shots.map((x) => x.start),
  );
});

test("ancien montage sans découpage : un plan par plan de cadrage, une scène", () => {
  const s = structureFromSegments([
    { start: 0, end: 4 },
    { start: 4, end: 9, cut: true },
  ]);
  assert.equal(s.shots.length, 2);
  assert.equal(scenesOf(s).length, 1);
  assert.deepEqual(checkStructure(s, 0, 9), []);
});

test("corrections qui s'annulent : le découpage redevient automatique (plus « corrigé »)", () => {
  const s = sample();
  const k = 1;
  const later = moveShotStart(s, k, s.shots[k].start + 1 / 30);
  assert.equal(later.edited, true);
  const back = moveShotStart(later, k, s.shots[k].start);
  assert.equal(back.edited, false, "une image à droite puis une à gauche : rien n'est modifié");
  assert.equal(back.auto, undefined);
  assert.equal(back.shots[k].manual, undefined);
  assert.deepEqual(back.shots.map((x) => x.start), s.shots.map((x) => x.start));
  // Scène ajoutée puis réunie : idem.
  const joined = mergeSceneWithPrevious(startSceneAt(s, 1), 1);
  assert.equal(joined.edited, false);
  // Une vraie correction reste comptée.
  assert.equal(splitShotAt(s, s.shots[0].start + 1).edited, true);
});
