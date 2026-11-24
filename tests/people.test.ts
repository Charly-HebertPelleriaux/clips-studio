/**
 * Moteur 17 : personnes suivies d'une image à l'autre (lib/montage/people.ts), les huit cadrages
 * possibles ou grisés dans le studio (retarget), et les deux dispositions d'écran partagé
 * (Gameplay : webcam en haut ; Screen Share : écran en haut, personne en bas).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FaceBox } from "../src/lib/ai/faces";
import type { CompositionSegment } from "../src/lib/edit-plan";
import { analyze, GRID_COLS, GRID_ROWS, type Observation } from "../src/lib/montage/analyze";
import { decide } from "../src/lib/montage/decide";
import { cleanFraming, MODE_OF_STYLE, FRAMING_STYLES } from "../src/lib/montage/framing";
import { camBand, retarget, seatPeople, SCREEN_CAM_SHARE, SPLIT_SHARE } from "../src/lib/montage/geometry";
import { trackPersons } from "../src/lib/montage/people";

const face = (cx: number, cy: number, h: number): FaceBox => ({ cx, cy, h, w: (h * 1080) / 1920, score: 0.9 });
const ASPECT = 1920 / 1080;

test("suivi : une personne ratée sur une image sur trois reste une seule personne, présente tout le plan", () => {
  const frames = Array.from({ length: 12 }, (_, k) => [face(0.3 + 0.002 * k, 0.4, 0.2), ...(k % 3 === 1 ? [] : [face(0.7, 0.42, 0.2)])]);
  const people = trackPersons(frames, ASPECT);
  assert.equal(people.length, 2);
  const right = people.find((p) => p.cx > 0.5)!;
  assert.ok(right.presence >= 0.95, `présence ${right.presence}`);
  // Sur les images ratées, la personne garde un visage (le plus proche dans le temps).
  assert.ok(right.faces.every((f) => Math.abs(f.cx - 0.7) < 0.01));
  assert.equal(right.seen.filter(Boolean).length, 8);
});

test("suivi : petit visage du décor (affiche) et passant furtif écartés", () => {
  const frames = Array.from({ length: 10 }, (_, k) => [
    face(0.35, 0.4, 0.22),
    face(0.65, 0.4, 0.21),
    face(0.9, 0.15, 0.05), // affiche au mur : trop petit
    ...(k < 2 ? [face(0.5, 0.6, 0.2)] : []), // passe deux images seulement
  ]);
  const people = trackPersons(frames, ASPECT);
  assert.equal(people.length, 2);
});

test("suivi : la personne qui parle passe devant (importance)", () => {
  const frames = Array.from({ length: 10 }, () => [face(0.3, 0.4, 0.22), face(0.7, 0.4, 0.2)]);
  const speaking = frames.map(() => [false, true]);
  const people = trackPersons(frames, ASPECT, speaking);
  assert.equal(people[0].cx, 0.7);
  assert.equal(people[0].speaking, 1);
});

test("places : trio = la plus importante en haut ; duo et quad de gauche à droite ; pas assez → null", () => {
  const p = [{ cx: 0.5 }, { cx: 0.8 }, { cx: 0.2 }, { cx: 0.6 }];
  assert.deepEqual(seatPeople("trio", p)!.map((x) => x.cx), [0.5, 0.2, 0.8]);
  assert.deepEqual(seatPeople("duo", p)!.map((x) => x.cx), [0.5, 0.8]);
  assert.deepEqual(seatPeople("quad", p)!.map((x) => x.cx), [0.2, 0.5, 0.6, 0.8]);
  assert.equal(seatPeople("quad", p.slice(0, 3)), null);
});

/** Personnes qui parlent, avec des visages ratés par moments (comme une vraie détection). */
function observe(duration: number, faces: FaceBox[], miss = 0): Observation[] {
  const out: Observation[] = [];
  for (let i = 0, t = 0; t < duration; i++, t = i / 3) {
    const shown = faces
      .map((f, k) => ({ ...f, cx: f.cx + 0.006 * Math.sin(i * 1.7 + k), cy: f.cy + 0.004 * Math.cos(i * 1.3 + k) }))
      .filter((_, k) => !(miss && (i + k) % miss === 0));
    const motion: number[] = [];
    for (let r = 0; r < GRID_ROWS; r++)
      for (let c = 0; c < GRID_COLS; c++) {
        const cx = (c + 0.5) / GRID_COLS;
        const cy = (r + 0.5) / GRID_ROWS;
        motion.push(shown.some((f) => Math.abs(cx - f.cx) < f.w * 1.2 && cy > f.cy - f.h && cy < f.cy + f.h * 2.5) ? 0.03 : 0.002);
      }
    out.push({ t, faces: shown, motion, diff: 0.02 });
  }
  return out;
}

test("moteur 17 : trois personnes avec des visages ratés une image sur quatre → Three quand même", () => {
  const three = [face(0.2, 0.42, 0.18), face(0.5, 0.4, 0.2), face(0.8, 0.43, 0.18)];
  const c = decide(analyze(observe(20, three, 4), 1920, 1080), 0, 20).composition;
  assert.deepEqual([...new Set(c.segments.map((s) => s.mode))], ["trio"]);
  assert.equal(c.segments[0].persons!.length, 3);
});

test("studio : Two possible avec trois personnes (les deux plus importantes), Four grisé", () => {
  const three = [face(0.2, 0.42, 0.18), face(0.5, 0.4, 0.2), face(0.8, 0.43, 0.18)];
  const c = decide(analyze(observe(20, three), 1920, 1080), 0, 20, cleanFraming({ preferred: "fill" })).composition;
  const seg = c.segments[0];
  const duo = retarget(seg, "duo", 1920, 1080, null);
  assert.equal(duo.mode, "duo");
  assert.equal(duo.people!.length, 2);
  // Four : impossible, le plan reste tel quel (le studio le grise).
  assert.equal(retarget(seg, "quad", 1920, 1080, null), seg);
  // Gameplay et Screen Share : pas de webcam, impossibles.
  assert.equal(retarget(seg, "split", 1920, 1080, null), seg);
  assert.equal(retarget(seg, "screen", 1920, 1080, null), seg);
});

test("huit styles, huit compositions différentes", () => {
  assert.equal(FRAMING_STYLES.length, 8);
  assert.equal(new Set(FRAMING_STYLES.map((s) => MODE_OF_STYLE[s])).size, 8);
});

test("deux dispositions : Gameplay = webcam en haut (un tiers) ; Screen Share = écran en haut, personne en bas", () => {
  const cam = { x: 0.75, y: 0.02, w: 0.22, h: 0.25 };
  const base: CompositionSegment = { start: 0, end: 5, mode: "fit", main: { x: 0, y: 0, w: 1, h: 1 }, reason: "" };
  const game = retarget(base, "split", 1920, 1080, cam);
  const screen = retarget(base, "screen", 1920, 1080, cam);
  assert.equal(game.camShare, SPLIT_SHARE);
  assert.equal(screen.camShare, SCREEN_CAM_SHARE);
  assert.deepEqual(camBand(game), { top: 0, height: SPLIT_SHARE });
  assert.deepEqual(camBand(screen), { top: 1 - SCREEN_CAM_SHARE, height: SCREEN_CAM_SHARE });
  // L'écran montré ne remontre jamais la webcam.
  for (const s of [game, screen]) assert.ok(s.main.x + s.main.w <= cam.x + 1e-9 || s.main.y >= cam.y + cam.h - 1e-9, JSON.stringify(s.main));
});
