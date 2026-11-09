/**
 * Tests de la logique pure (sans navigateur) : `npm test`.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { computeCrop, outputSize } from "../src/lib/video/crop";
import { createClip, validateClip } from "../src/lib/edit-plan";
import { formatTime, parseTime } from "../src/lib/time";

test("taille de sortie selon format et qualité", () => {
  assert.deepEqual(outputSize("9:16", "1080p"), { width: 1080, height: 1920 });
  assert.deepEqual(outputSize("9:16", "720p"), { width: 720, height: 1280 });
  assert.deepEqual(outputSize("1:1", "1080p"), { width: 1080, height: 1080 });
  assert.deepEqual(outputSize("16:9", "720p"), { width: 1280, height: 720 });
});

test("recadrage 9:16 d'une vidéo 1920×1080, centré puis aux bords", () => {
  const center = computeCrop(1920, 1080, "9:16", 0.5, 0.5);
  assert.equal(center.height, 1080);
  assert.equal(center.width, 606); // 1080 × 9/16 = 607,5 → pair inférieur
  assert.equal(center.left, Math.round((1920 - 606) / 2));
  assert.equal(center.top, 0);

  assert.equal(computeCrop(1920, 1080, "9:16", 0, 0.5).left, 0);
  const right = computeCrop(1920, 1080, "9:16", 1, 0.5);
  assert.equal(right.left + right.width, 1920);
});

test("recadrage d'une vidéo verticale de téléphone vers 16:9 et 1:1", () => {
  const wide = computeCrop(1080, 1920, "16:9", 0.5, 0);
  assert.equal(wide.width, 1080);
  assert.equal(wide.height, 606);
  assert.equal(wide.top, 0);

  const square = computeCrop(1080, 1920, "1:1", 0.5, 1);
  assert.deepEqual(square, { left: 0, top: 840, width: 1080, height: 1080 });
});

test("le recadrage reste dans l'image, dimensions paires, même avec des tailles impaires", () => {
  for (const [w, h] of [
    [1921, 1081],
    [641, 359],
    [1080, 1920],
    [3840, 2160],
  ]) {
    for (const aspect of ["9:16", "1:1", "16:9"] as const) {
      for (const x of [0, 0.37, 1]) {
        const c = computeCrop(w, h, aspect, x, x);
        assert.ok(c.left >= 0 && c.top >= 0, "position positive");
        assert.ok(c.left + c.width <= w && c.top + c.height <= h, "dans l'image");
        assert.equal(c.width % 2, 0);
        assert.equal(c.height % 2, 0);
      }
    }
  }
});

test("une vidéo déjà au bon format n'est pas recadrée", () => {
  assert.deepEqual(computeCrop(1920, 1080, "16:9", 0.5, 0.5), {
    left: 0,
    top: 0,
    width: 1920,
    height: 1080,
  });
});

test("validation des extraits", () => {
  assert.deepEqual(validateClip(createClip(10, 40), 60), []);
  assert.ok(validateClip(createClip(50, 70), 60).length > 0, "fin après la vidéo");
  assert.ok(validateClip(createClip(30, 30.5), 60).length > 0, "trop court");
  assert.ok(validateClip(createClip(40, 10), 60).length > 0, "fin avant début");
  const c = createClip(0, 10);
  c.framing.x = 1.5;
  assert.ok(validateClip(c, 60).length > 0, "cadrage hors limites");
});

test("affichage et saisie des durées", () => {
  assert.equal(formatTime(0), "0:00.0");
  assert.equal(formatTime(65.34), "1:05.3");
  assert.equal(formatTime(59.96), "1:00.0");
  assert.equal(formatTime(3725, false), "1:02:05");
  assert.equal(parseTime("75"), 75);
  assert.equal(parseTime("1:15"), 75);
  assert.equal(parseTime("1:15,5"), 75.5);
  assert.equal(parseTime("0:01:15"), 75);
  assert.equal(parseTime("1:75"), null);
  assert.equal(parseTime("abc"), null);
  assert.equal(parseTime(""), null);
});

test("chevauchements : détectés, bords qui se touchent permis, numéro de l'extrait dans le message", async () => {
  const { createClip, overlapError, overlappingClip, freeBounds, freeSlot } = await import("../src/lib/edit-plan");
  const a = { ...createClip(10, 20, "9:16"), id: "a" };
  const b = { ...createClip(40, 50, "9:16"), id: "b" };
  const clips = [a, b];
  assert.equal(overlappingClip({ start: 20, end: 30 }, clips), null); // touche la fin de a
  assert.equal(overlappingClip({ start: 15, end: 25 }, clips)?.number, 1);
  assert.equal(overlappingClip({ start: 30, end: 60 }, clips)?.number, 2); // englobe b
  assert.equal(overlappingClip({ id: "a", start: 12, end: 18 }, clips), null); // a contre lui-même
  assert.match(overlapError({ start: 45, end: 55 }, clips) ?? "", /extrait 2 \(0:40 – 0:50\)/);
  assert.deepEqual(freeBounds(a, clips, 100), { min: 0, max: 40 });
  assert.deepEqual(freeBounds({ start: 25, end: 30 }, clips, 100), { min: 20, max: 40 });
  // Nouvel extrait proposé dans un trou libre, jamais sur un extrait existant.
  assert.deepEqual(freeSlot(clips, 20, 30, 100), { start: 20, end: 40 });
  assert.deepEqual(freeSlot(clips, 50, 30, 100), { start: 50, end: 80 });
  assert.deepEqual(freeSlot([{ ...createClip(0, 100, "9:16"), id: "x" }], 0, 30, 100), null);
  assert.deepEqual(freeSlot(clips, 99.5, 30, 100), { start: 0, end: 10 }); // plus de place après : depuis le début
});
