import assert from "node:assert/strict";
import { test } from "node:test";
import { cropFraction, followSubject, framingFromFaces, medianFilter, type FaceBox, type FaceSample } from "../src/lib/ai/faces";
import { framingAt } from "../src/lib/edit-plan";

const face = (cx: number, cy = 0.4, size = 0.2, score = 0.9): FaceBox => ({ cx, cy, w: size * 0.56, h: size, score });
/** Une image toutes les 0,5 s à partir de 10 s ; `at(i)` donne les visages de l'image i. */
const series = (n: number, at: (i: number) => FaceBox[]): FaceSample[] =>
  Array.from({ length: n }, (_, i) => ({ t: 10 + i * 0.5, faces: at(i) }));
const landscape = { srcWidth: 1920, srcHeight: 1080, aspect: "9:16" as const, start: 10, end: 20 };
const fw = cropFraction(1920, 1080, "9:16").fw;
const xFor = (cx: number) => (cx - fw / 2) / (1 - fw);

test("part de l'image gardée selon le format", () => {
  assert.ok(Math.abs(cropFraction(1920, 1080, "9:16").fw - 0.3164) < 0.001);
  assert.deepEqual(cropFraction(1920, 1080, "16:9"), { fw: 1, fh: 1 });
  assert.equal(cropFraction(1080, 1920, "1:1").fw, 1);
  assert.equal(cropFraction(1080, 1920, "1:1").fh, 0.5625);
});

test("médiane glissante : tremblement enlevé, changement de plan gardé net", () => {
  assert.deepEqual(medianFilter([1, 1, 9, 1, 1]), [1, 1, 1, 1, 1]);
  assert.deepEqual(medianFilter([0, 0, 0, 1, 1, 1]), [0, 0, 0, 1, 1, 1]);
});

test("visage immobile : cadrage fixe centré sur lui", () => {
  const r = framingFromFaces(series(20, () => [face(0.3)]), landscape);
  assert.ok(r.ok);
  assert.equal(r.moves, 0);
  assert.equal(r.framing.keyframes, undefined);
  assert.ok(Math.abs(r.framing.x - xFor(0.3)) < 0.002);
  assert.equal(r.coverage, 1);
});

test("aucun visage, ou vidéo déjà au bon format : on ne touche à rien", () => {
  const none = framingFromFaces(series(20, () => []), landscape);
  assert.deepEqual(none, { ok: false, reason: "no-face", coverage: 0 });
  const same = framingFromFaces(series(20, () => [face(0.3)]), { ...landscape, aspect: "16:9" });
  assert.equal(same.ok, false);
  assert.equal(!same.ok && same.reason, "nothing-to-crop");
});

test("une détection isolée (logo, dessin) est ignorée", () => {
  const r = framingFromFaces(series(20, (i) => (i === 7 ? [face(0.6)] : [])), landscape);
  assert.equal(r.ok, false);
  const weak = framingFromFaces(series(20, () => [face(0.6, 0.4, 0.2, 0.5)]), landscape);
  assert.equal(weak.ok, false);
});

test("petits tremblements du visage : le cadre ne bouge pas", () => {
  const r = framingFromFaces(series(20, (i) => [face(i % 2 ? 0.3 : 0.33)]), landscape);
  assert.ok(r.ok);
  assert.equal(r.moves, 0);
});

test("changement de plan : coupe nette entre les deux images", () => {
  const r = framingFromFaces(series(20, (i) => [face(i < 10 ? 0.3 : 0.75)]), landscape);
  assert.ok(r.ok);
  assert.equal(r.moves, 1);
  const keys = r.framing.keyframes!;
  // Coupe entre 14,5 s (image 9) et 15 s (image 10).
  assert.ok(Math.abs(framingAt(r.framing, 14.6).x - xFor(0.3)) < 0.002);
  assert.ok(Math.abs(framingAt(r.framing, 14.9).x - xFor(0.75)) < 0.002);
  assert.ok(keys.length <= 3);
});

test("personne qui se déplace lentement : glissements doux, points dans l'ordre et dans l'extrait", () => {
  const r = framingFromFaces(series(21, (i) => [face(0.25 + i * 0.025)]), landscape);
  assert.ok(r.ok);
  assert.ok(r.moves >= 2);
  const keys = r.framing.keyframes!;
  // Les pauses courtes entre deux glissements dans le même sens sont retirées.
  assert.ok(keys.length <= r.moves + 2, `${keys.length} points pour ${r.moves} déplacements`);
  for (let i = 1; i < keys.length; i++) assert.ok(keys[i].x >= keys[i - 1].x, "toujours dans le même sens");
  for (let i = 1; i < keys.length; i++) assert.ok(keys[i].t - keys[i - 1].t >= 0.019, "points espacés");
  for (const k of keys) {
    assert.ok(k.t >= 10 && k.t <= 20);
    assert.ok(k.x >= 0 && k.x <= 1);
  }
  // À la fin, le visage (0,75) reste dans le cadre.
  const end = framingAt(r.framing, 20).x * (1 - fw) + fw / 2;
  assert.ok(Math.abs(end - 0.75) <= 0.15 * fw + 0.001);
});

test("plusieurs visages : on garde le principal, sans sauter vers un voisin à peine plus grand", () => {
  const big = followSubject(series(6, () => [face(0.2, 0.4, 0.1), face(0.7, 0.4, 0.3)]));
  assert.ok(big.every((f) => f?.cx === 0.7));
  const steady = followSubject(series(6, (i) => (i < 2 ? [face(0.3)] : [face(0.3), face(0.8, 0.4, 0.22)])));
  assert.ok(steady.every((f) => f?.cx === 0.3));
});

test("vidéo verticale en carré : le visage est placé dans le haut du cadre, sans sortir de l'image", () => {
  const r = framingFromFaces(series(10, () => [face(0.5, 0.2)]), {
    srcWidth: 1080,
    srcHeight: 1920,
    aspect: "1:1",
    start: 10,
    end: 15,
  });
  assert.ok(r.ok);
  assert.equal(r.framing.y, 0);
  assert.equal(r.framing.x, 0.5);
});
