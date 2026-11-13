/**
 * Montage intelligent en deux étapes, sur de vraies images fabriquées (160 × 90, comme le moteur
 * les lit) : 1. découpage en scènes à chaque changement de l'image ; 2. cadrage de chaque scène.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FaceBox } from "../src/lib/ai/faces";
import type { Composition, Rect } from "../src/lib/edit-plan";
import { analyze, type Observation } from "../src/lib/montage/analyze";
import { decide } from "../src/lib/montage/decide";
import { EdgeAccumulator, type EdgeFrames } from "../src/lib/montage/edges";
import { detailOf, motionBetween } from "../src/lib/montage/observe";
import { changeAt, findCuts, inNewScene, refineWindow, signatureOf, type CutFrame } from "../src/lib/montage/scenes";

const W = 160;
const H = 90;
const SRC = { w: 1920, h: 1080 };

/** Ce que montre l'image : jeu (A ou B), webcam incrustée (zone), streamer en plein écran. */
type Layout =
  | { kind: "overlay"; game: "A" | "B"; cam: Rect }
  | { kind: "screen"; game: "A" | "B" }
  | { kind: "camera" }
  | { kind: "duo" }
  | { kind: "single" };

const hash = (x: number, y: number, s: number) => {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};

/** Pixel du jeu : texture qui défile vite (2 px par image analysée) et éclats aléatoires. */
function gamePixel(game: "A" | "B", x: number, y: number, i: number): [number, number, number] {
  const v = hash(Math.floor((x + 2 * i) / 3), Math.floor(y / 3), game === "A" ? 1 : 2);
  const spark = hash(x, y, i * 7 + 3) > 0.985 ? 120 : 0;
  return game === "A"
    ? [40 + 90 * v + spark, 30 + 60 * v + spark, 110 + 120 * v + spark]
    : [60 + 150 * v + spark, 120 + 100 * v + spark, 30 + 40 * v + spark];
}

const inEllipse = (fx: number, fy: number, cx: number, cy: number, h: number) => Math.hypot(((fx - cx) * 16) / 9 / 0.8, fy - cy) < h / 2;

interface Frame {
  rgba: Uint8ClampedArray;
  faces: FaceBox[];
}

/** Rend une image et les visages qu'un détecteur imparfait y verrait (`seen` : chance d'être vu). */
function render(layout: Layout, i: number, rnd: () => number, seen = 0.85): Frame {
  const rgba = new Uint8ClampedArray(W * H * 4);
  const faces: FaceBox[] = [];
  const wob = 0.01 * Math.sin(i / 3);
  const face = (cx: number, cy: number, h: number): FaceBox => ({ cx, cy, h, w: (h * 9) / 16 * 0.8, score: 0.55 + 0.4 * rnd() });
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const fx = (x + 0.5) / W;
      const fy = (y + 0.5) / H;
      let c: [number, number, number];
      if (layout.kind === "camera" || layout.kind === "single" || layout.kind === "duo") {
        // Pièce : mur, étagère, et la ou les personnes.
        c = fy < 0.7 ? [150, 135, 120] : [90, 70, 55];
        if (fx > 0.72 && fx < 0.9 && fy > 0.2 && fy < 0.6) c = [70, 50, 40];
        const people = layout.kind === "duo" ? [[0.3, 0.42, 0.22], [0.7, 0.44, 0.22]] : [[0.5 + wob, 0.42, 0.3]];
        for (const [px, py, ph] of people) {
          if (inEllipse(fx, fy, px, py, ph)) c = [220, 165, 130];
          else if (fy > py + ph * 0.55 && Math.abs(fx - px) < ph * 0.6) c = [40, 40, 45];
        }
      } else {
        c = gamePixel(layout.game, x, y, i);
        if (layout.kind === "overlay") {
          const r = layout.cam;
          if (fx >= r.x && fx <= r.x + r.w && fy >= r.y && fy <= r.y + r.h) {
            const px = r.x + r.w / 2 + wob * r.w;
            const py = r.y + r.h * 0.45;
            c = inEllipse(fx, fy, px, py, r.h * 0.3) ? [220, 165, 130] : fy > py + r.h * 0.18 && Math.abs(fx - px) < r.w * 0.3 ? [40, 40, 45] : [90, 110, 125];
          }
        }
      }
      rgba.set([c[0], c[1], c[2], 255], (y * W + x) * 4);
    }
  if (layout.kind === "overlay" && rnd() < seen) faces.push(face(layout.cam.x + layout.cam.w / 2 + wob * layout.cam.w, layout.cam.y + layout.cam.h * 0.45, layout.cam.h * 0.3));
  if ((layout.kind === "camera" || layout.kind === "single") && rnd() < (layout.kind === "camera" ? 0.55 : 0.9)) faces.push(face(0.5 + wob, 0.42, 0.3));
  if (layout.kind === "duo") for (const [px, py] of [[0.3, 0.42], [0.7, 0.44]]) if (rnd() < 0.9) faces.push({ ...face(px, py, 0.22), score: 0.9 });
  return { rgba, faces };
}

/** Mélange de deux images (fondu). */
const blend = (a: Frame, b: Frame, p: number): Frame => ({
  rgba: a.rgba.map((v, k) => Math.round(v * (1 - p) + b.rgba[k] * p)) as Uint8ClampedArray,
  faces: p < 0.5 ? a.faces : b.faces,
});

/** Une partie de la vidéo : disposition, de `from` à `to` s, arrivée en fondu de `fade` s. */
interface Part {
  from: number;
  layout: Layout;
  fade?: number;
}

/** Vidéo fabriquée lue comme le moteur (3 images/s) : observations, contours, et lecteur image par image. */
function video(parts: Part[], duration: number, seed = 5, fps = 3) {
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const frameAt = (t: number, i: number): Frame => {
    let k = parts.length - 1;
    while (k > 0 && t < parts[k].from) k--;
    const cur = render(parts[k].layout, i, rnd);
    const fade = parts[k].fade ?? 0;
    if (k > 0 && fade > 0 && t < parts[k].from + fade) return blend(render(parts[k - 1].layout, i, rnd), cur, (t - parts[k].from) / fade);
    return cur;
  };
  const observations: Observation[] = [];
  const edgeFrames: EdgeFrames = { w: W, h: H, frames: [] };
  const edges = new EdgeAccumulator(W, H);
  let previous: Float32Array | null = null;
  for (let i = 0; i / fps < duration - 1e-9; i++) {
    const t = i / fps;
    const f = frameAt(t, i);
    const lumBig = Float32Array.from({ length: W * H }, (_, p) => (0.299 * f.rgba[p * 4] + 0.587 * f.rgba[p * 4 + 1] + 0.114 * f.rgba[p * 4 + 2]) / 255);
    // Image réduite 64 × 48 (mouvement, détails), comme observe.ts.
    const small = Float32Array.from({ length: 64 * 48 }, (_, p) => lumBig[Math.floor((((p / 64) | 0) * H) / 48) * W + Math.floor(((p % 64) * W) / 64)]);
    const { motion, diff } = motionBetween(previous, small);
    previous = small;
    edges.add(lumBig);
    edgeFrames.frames.push(Uint8Array.from(lumBig, (v) => Math.round(v * 255)));
    observations.push({ t, faces: f.faces, motion, diff, detail: detailOf(small), sig: signatureOf(f.rgba, W, H) });
  }
  return { observations, edges: edges.result()!, edgeFrames, frameAt };
}

const cutTimes = (obs: CutFrame[]) => findCuts(obs).map((c) => obs[c.index].t);
const near = (times: number[], expected: number[], tol = 0.34) =>
  times.length === expected.length && expected.every((e, k) => Math.abs(times[k] - e) <= tol);
const modesOf = (c: Composition) => c.segments.map((x) => `${x.mode}`).join(" ");

const CAM_BL: Rect = { x: 0.02, y: 0.6, w: 0.26, h: 0.38 };
const CAM_TR: Rect = { x: 0.72, y: 0.02, w: 0.26, h: 0.38 };

/** Live type : webcam + jeu, contenu qui change sous la webcam, plein écran, retour en fondu, écran seul, retour en fondu long. */
const LIVE: Part[] = [
  { from: 0, layout: { kind: "overlay", game: "A", cam: CAM_BL } },
  { from: 3, layout: { kind: "overlay", game: "B", cam: CAM_BL } },
  { from: 6, layout: { kind: "camera" } },
  { from: 12, layout: { kind: "overlay", game: "B", cam: CAM_BL }, fade: 0.5 },
  { from: 18, layout: { kind: "screen", game: "A" } },
  { from: 24, layout: { kind: "overlay", game: "A", cam: CAM_BL }, fade: 1 },
];

// ---------- Étape 1 : coupures de l'image ----------

test("étape 1 : chaque changement de l'image est trouvé (coupures franches et fondus), rien d'autre", () => {
  const { observations } = video(LIVE, 30);
  const times = cutTimes(observations);
  assert.ok(near(times, [3, 6, 12, 18, 24.5], 0.6), `coupures : ${times.map((t) => t.toFixed(2)).join(", ")}`);
});

test("étape 1 : jeu très agité, sans changement de scène → aucune coupure inventée", () => {
  for (const seed of [3, 7, 11]) {
    const { observations } = video([{ from: 0, layout: { kind: "overlay", game: "A", cam: CAM_BL } }], 30, seed);
    assert.deepEqual(cutTimes(observations), [], `essai ${seed}`);
    const { observations: screen } = video([{ from: 0, layout: { kind: "screen", game: "B" } }], 30, seed);
    assert.deepEqual(cutTimes(screen), [], `écran seul, essai ${seed}`);
  }
});

test("étape 1 : instant exact de la coupure retrouvé en relisant la vidéo image par image", () => {
  // Coupures à 6,1 s (franche) et 12,0 → 12,5 s (fondu).
  const parts: Part[] = [
    { from: 0, layout: { kind: "overlay", game: "A", cam: CAM_BL } },
    { from: 6.1, layout: { kind: "camera" } },
    { from: 12, layout: { kind: "overlay", game: "A", cam: CAM_BL }, fade: 0.5 },
  ];
  const { observations, frameAt } = video(parts, 18);
  const found = findCuts(observations).map((cut) => {
    const { from, to } = refineWindow(observations, cut);
    for (let f = Math.round(observations[from].t * 30) + 1; f <= Math.round(observations[to].t * 30); f++) {
      const img = frameAt(f / 30, Math.round((f / 30) * 3));
      if (inNewScene(signatureOf(img.rgba, W, H), observations[from].sig!, observations[to].sig!)) return f / 30;
    }
    return observations[cut.index].t;
  });
  assert.equal(found.length, 2, found.join(", "));
  assert.ok(Math.abs(found[0] - 6.1) < 1 / 30 + 1e-9, `coupure franche à ${found[0]}`);
  assert.ok(found[1] > 12 && found[1] < 12.5, `fondu : ${found[1]}`);
});

test("étape 1 : le changement « avant / après » est plus fort que le mouvement du jeu", () => {
  const { observations } = video(LIVE, 30);
  const at = (t: number) => changeAt(observations, Math.round(t * 3));
  assert.ok(at(6) > 4 * at(1.5), `coupure ${at(6).toFixed(3)} / jeu ${at(1.5).toFixed(3)}`);
});

// ---------- Étapes 1 et 2 : scènes, puis cadrage de chaque scène ----------

test("live : scènes webcam / plein écran / webcam / écran seul / webcam, chacune avec son cadrage, coupé pile au changement", () => {
  const { observations, edges, edgeFrames } = video(LIVE, 30);
  const traits = analyze(observations, SRC.w, SRC.h, undefined, edges, { edgeFrames });
  assert.equal(traits.kind, "live-webcam");
  // Le changement de jeu sous la webcam (3 s) ne change pas la scène.
  assert.deepEqual(
    traits.scenes.map((s) => s.kind),
    ["overlay", "camera", "overlay", "screen", "overlay"],
    traits.scenes.map((s) => `${s.kind} ${s.start.toFixed(1)}-${s.end.toFixed(1)}`).join(", "),
  );
  const { composition: c } = decide(traits, 0, 30);
  assert.equal(modesOf(c), "split full split square split");
  for (const [k, t] of [[1, 6], [2, 12], [3, 18], [4, 24.5]] as const) assert.ok(Math.abs(c.segments[k].start - t) <= 0.6, `plan ${k} à ${c.segments[k].start}`);
  assert.ok(c.segments.slice(1).every((s) => s.cut), "chaque changement de scène est une coupure nette");
  // Plein écran : le cadre est sur le streamer, pas sur l'ancienne webcam.
  const full = c.segments[1].main;
  assert.ok(full.x < 0.5 && full.x + full.w > 0.5, JSON.stringify(full));
  // Écran partagé : la webcam est en haut, le bas ne la remontre pas.
  const split = c.segments[0];
  assert.ok(split.cam!.x < 0.1 && split.cam!.y > 0.5, JSON.stringify(split.cam));
  assert.ok(split.main.x >= CAM_BL.x + CAM_BL.w - 0.02, JSON.stringify(split.main));
});

test("live : la webcam change de place d'une scène à l'autre → chaque scène garde SA webcam", () => {
  const parts: Part[] = [
    { from: 0, layout: { kind: "overlay", game: "A", cam: CAM_BL } },
    { from: 10, layout: { kind: "overlay", game: "B", cam: CAM_TR } },
  ];
  const { observations, edges, edgeFrames } = video(parts, 20);
  const traits = analyze(observations, SRC.w, SRC.h, undefined, edges, { edgeFrames });
  const { composition: c } = decide(traits, 0, 20);
  assert.equal(modesOf(c), "split split");
  assert.ok(Math.abs(c.segments[1].start - 10) <= 0.34);
  const [a, b] = c.segments;
  assert.ok(a.cam!.x < 0.2 && a.cam!.y > 0.4, `première webcam en bas à gauche : ${JSON.stringify(a.cam)}`);
  assert.ok(b.cam!.x > 0.5 && b.cam!.y < 0.2, `deuxième webcam en haut à droite : ${JSON.stringify(b.cam)}`);
  assert.ok(b.main.x + b.main.w <= b.cam!.x + 0.02, "le bas évite la nouvelle webcam");
});

test("live : streamer en plein écran presque tout le clip, webcam vue à la fin seulement → plein écran puis écran partagé", () => {
  const parts: Part[] = [
    { from: 0, layout: { kind: "camera" } },
    { from: 21, layout: { kind: "overlay", game: "A", cam: CAM_BL } },
  ];
  const { observations, edges, edgeFrames } = video(parts, 30);
  const traits = analyze(observations, SRC.w, SRC.h, undefined, edges, { edgeFrames });
  assert.equal(traits.kind, "live-webcam", "la webcam est trouvée dans sa scène");
  const { composition: c } = decide(traits, 0, 30);
  assert.equal(modesOf(c), "full split");
  assert.ok(Math.abs(c.segments[1].start - 21) <= 0.34);
});

test("live : plein écran éclair (1 s) entre deux coupures → ignoré, pas de bascule", () => {
  const parts: Part[] = [
    { from: 0, layout: { kind: "overlay", game: "A", cam: CAM_BL } },
    { from: 10, layout: { kind: "camera" } },
    { from: 11, layout: { kind: "overlay", game: "A", cam: CAM_BL } },
  ];
  const { observations, edges, edgeFrames } = video(parts, 20);
  const { composition: c } = decide(analyze(observations, SRC.w, SRC.h, undefined, edges, { edgeFrames }), 0, 20);
  assert.equal(modesOf(c), "split");
});

test("vidéo classique à deux caméras : plan large → carré, gros plan → plein écran, à chaque coupure", () => {
  const parts: Part[] = [
    { from: 0, layout: { kind: "duo" } },
    { from: 5, layout: { kind: "single" } },
    { from: 10, layout: { kind: "duo" } },
    { from: 15, layout: { kind: "single" } },
  ];
  const { observations, edges, edgeFrames } = video(parts, 20);
  const traits = analyze(observations, SRC.w, SRC.h, undefined, edges, { edgeFrames });
  assert.notEqual(traits.kind, "live-webcam");
  assert.equal(traits.scenes.length, 4, traits.scenes.map((s) => `${s.start}-${s.end}`).join(", "));
  const { composition: c } = decide(traits, 0, 20);
  const modes = c.segments.map((s) => s.mode);
  assert.ok(modes[0] !== "full" && modes[2] !== "full", `plans larges : ${modes.join(" ")}`);
  assert.equal(modes[1], "full");
  assert.equal(modes[3], "full");
  for (const [k, t] of [[1, 5], [2, 10], [3, 15]] as const) assert.ok(Math.abs(c.segments[k].start - t) <= 0.34);
});
