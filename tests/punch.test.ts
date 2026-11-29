import assert from "node:assert/strict";
import { test } from "node:test";
import type { Composition } from "../src/lib/edit-plan";
import { keepPunch, PUNCH_ZOOM, punchTimes, punchZoom, zoomRect } from "../src/lib/montage/punch";

/** Volume toutes les 0,5 s : voix à -30 dB, quelques mots appuyés à -12 dB. */
const loud = (seconds: number, peaks: number[]) => ({
  step: 0.5,
  db: Array.from({ length: seconds * 2 }, (_, i) => (peaks.includes(i * 0.5) ? -12 : -30)),
});
const words = Array.from({ length: 120 }, (_, i) => ({ text: "mot", start: i * 0.5 + 0.1, end: i * 0.5 + 0.4 }));

test("temps forts : sur le mot appuyé, 18 s au moins entre deux, jamais au tout début", () => {
  const times = punchTimes(loud(60, [0.5, 10, 14, 35]), words, 0, 60);
  // 0,5 s : trop près du début ; 14 s : à moins de 18 s de 10 s.
  assert.deepEqual(times, [10.1, 35.1]);
});

test("temps forts : rien sans volume mesuré, sur un son uniforme ou un clip trop court", () => {
  assert.deepEqual(punchTimes(undefined, words, 0, 60), []);
  assert.deepEqual(punchTimes(loud(60, []), words, 0, 60), []);
  assert.deepEqual(punchTimes(loud(60, [3]), words, 0, 5), []);
});

test("zoom : entrée rapide, maintien, sortie lente, jamais cumulé", () => {
  assert.equal(punchZoom([10], 9.9), 1);
  assert.equal(punchZoom([10], 10.8), PUNCH_ZOOM);
  assert.ok(punchZoom([10], 11.8) < PUNCH_ZOOM && punchZoom([10], 11.8) > 1);
  assert.equal(punchZoom([10], 12.2), 1);
  assert.equal(punchZoom([10, 10.5], 11), PUNCH_ZOOM);
});

test("cadre resserré autour de son centre, sans sortir de l'image", () => {
  const r = zoomRect({ x: 0.3, y: 0, w: 0.4, h: 1 }, 1.25);
  assert.ok(Math.abs(r.w - 0.32) < 1e-9 && Math.abs(r.h - 0.8) < 1e-9);
  assert.ok(Math.abs(r.x + r.w / 2 - 0.5) < 1e-9 && Math.abs(r.y - 0.1) < 1e-9);
  assert.deepEqual(zoomRect({ x: 0, y: 0, w: 1, h: 1 }, 1), { x: 0, y: 0, w: 1, h: 1 });
});

test("montage recalculé : le zoom choisi reste", () => {
  const punch = { start: 0, end: 30, times: [10] };
  const base: Composition = { version: 1, kind: "classic", segments: [], auto: true };
  assert.deepEqual(keepPunch(base, { ...base, punch }), { ...base, punch });
  assert.deepEqual(keepPunch(base, base), base);
  assert.equal(keepPunch(null, { ...base, punch }), null);
});
