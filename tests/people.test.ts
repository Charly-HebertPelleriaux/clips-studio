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
import { activeSpeaker, talkingOf, trackPersons } from "../src/lib/montage/people";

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

/** Bouche qui parle : l'ouverture varie d'une image à l'autre ; qui écoute : presque fermée, immobile. */
const talks = (k: number) => [0.08, 0.35, 0.15, 0.4, 0.05, 0.3][k % 6];
const listens = (k: number) => 0.03 + 0.01 * (k % 2);
const withMouth = (f: FaceBox, mouth: number): FaceBox => ({ ...f, mouth });

test("suivi : la personne qui parle passe devant (importance), même plus petite", () => {
  const frames = Array.from({ length: 12 }, (_, k) => [withMouth(face(0.3, 0.4, 0.22), listens(k)), withMouth(face(0.7, 0.4, 0.2), talks(k))]);
  const people = trackPersons(frames, ASPECT);
  assert.equal(people[0].cx, 0.7);
  assert.ok(people[0].speaking! > 0.9, String(people[0].speaking));
  assert.equal(people[1].speaking, 0);
});

test("qui parle : comparaison entre personnes, voix nécessaire quand elle est mesurée", () => {
  const n = 12;
  const a = Array.from({ length: n }, (_, k) => talks(k));
  const b = Array.from({ length: n }, (_, k) => listens(k));
  const [ta, tb] = talkingOf([a, b]);
  assert.ok(ta.every(Boolean) && !tb.some(Boolean));
  // Silence (aucune voix) : personne ne parle, même si une bouche bouge (rire muet, mastication).
  const silent = talkingOf([a, b], new Array(n).fill(false));
  assert.ok(!silent.flat().some(Boolean));
  // Deux bouches qui bougent autant : on ne tranche pas.
  const both = talkingOf([a, a]);
  assert.ok(!both.flat().some(Boolean));
  // Bouches non lues (une seule personne à l'image) : rien.
  assert.ok(!talkingOf([new Array(n).fill(undefined)]).flat().some(Boolean));
});

test("personne suivie : un « hm » d'une image ne fait pas changer ; une vraie prise de parole, oui, dès son début", () => {
  const T = true;
  const F = false;
  const p0 = { talking: [T, T, T, F, T, T, F, F, F, F] };
  const p1 = { talking: [F, F, F, T, F, F, T, T, T, T] };
  assert.deepEqual(activeSpeaker([p0, p1], 10), [0, 0, 0, 0, 0, 0, 1, 1, 1, 1]);
  // Avant la première parole : la première personne qui parle.
  assert.deepEqual(activeSpeaker([{ talking: [F, F, T, T] }, { talking: [F, F, F, F] }], 4), [0, 0, 0, 0]);
  assert.deepEqual(activeSpeaker([{ talking: [F, F] }, { talking: [F, F] }], 2), [-1, -1]);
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

test("moteur 18 : Fill préféré sur un podcast à deux → le plein écran suit qui parle, coupe nette à chaque prise de parole", () => {
  // 20 s : la personne de gauche parle 10 s, puis celle de droite.
  const obs: Observation[] = [];
  for (let i = 0, t = 0; t < 20; i++, t = i / 3) {
    const leftTalks = t < 10;
    const faces = [withMouth(face(0.3, 0.42, 0.22), leftTalks ? talks(i) : listens(i)), withMouth(face(0.7, 0.43, 0.22), leftTalks ? listens(i) : talks(i))];
    const motion: number[] = [];
    for (let r = 0; r < GRID_ROWS; r++)
      for (let c = 0; c < GRID_COLS; c++) {
        const cx = (c + 0.5) / GRID_COLS;
        const cy = (r + 0.5) / GRID_ROWS;
        motion.push(faces.some((f) => Math.abs(cx - f.cx) < f.w * 1.2 && cy > f.cy - f.h && cy < f.cy + f.h * 2.5) ? 0.03 : 0.002);
      }
    obs.push({ t, faces, motion, diff: 0.02 });
  }
  const c = decide(analyze(obs, 1920, 1080), 0, 20, cleanFraming({ preferred: "fill" })).composition;
  const full = c.segments.filter((s) => s.mode === "full");
  assert.ok(full.length > 0, c.segments.map((s) => s.mode).join());
  const seg = full[0];
  assert.equal(seg.reason.startsWith("Plein écran sur la personne qui parle"), true, seg.reason);
  const xAt = (t: number) => {
    const pts = seg.track!;
    let p = pts[0];
    for (const q of pts) if (q.t <= t) p = q;
    return p.x;
  };
  assert.ok(xAt(5) < 0.45, `à 5 s, cadre à gauche : ${xAt(5)}`);
  assert.ok(xAt(15) > 0.55, `à 15 s, cadre à droite : ${xAt(15)}`);
  // Coupe nette : le cadre passe d'un côté à l'autre en moins de 0,1 s, autour de 10 s.
  const jump = seg.track!.findIndex((q, i) => i > 0 && Math.abs(q.x - seg.track![i - 1].x) > 0.2);
  assert.ok(jump > 0, "un saut");
  const [a, b] = [seg.track![jump - 1], seg.track![jump]];
  assert.ok(b.t - a.t < 0.1 && Math.abs(b.t - 10) < 1, `coupe à ${b.t} (${b.t - a.t} s)`);
  assert.ok(seg.persons!.every((p) => p.speaking! > 0.3));
});

test("qui parle, à l'échelle mesurée sur de vrais petits visages (24/11) : mouvement ≈ 0,006 contre ≈ 0,001", () => {
  const n = 12;
  // Ouvertures relevées sur la vidéo d'essai « webcam en haut à droite » (bouche qui remue).
  const real = [0.023, 0.006, 0.006, 0.012, 0.012, 0.022, 0.023, 0.025, 0.017, 0.026, 0.015, 0.016];
  // Visage immobile (vidéo d'essai « live webcam », passages calmes).
  const still = [0.002, 0.003, 0.002, 0.002, 0.003, 0.002, 0.002, 0.001, 0.002, 0.002, 0.003, 0.002];
  const [a, b] = talkingOf([real, still]);
  assert.ok(a.filter(Boolean).length >= n * 0.75, a.join());
  assert.ok(!b.some(Boolean));
  // Deux visages immobiles : personne ne parle (bruit de mesure sous le seuil).
  assert.ok(!talkingOf([still, still.map((v) => v + 0.001)]).flat().some(Boolean));
});
