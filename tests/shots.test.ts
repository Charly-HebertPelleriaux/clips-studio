/**
 * Diviseur de scènes, moteur 1 (plans) : vraies images fabriquées (160 × 90, comme le moteur les
 * lit), chacune à son instant de présentation. Le banc d'essai complet (vraies vidéos, vérité
 * terrain, précision et rappel) est dans bench/.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { detectShots, frameFeatures, lightingExplains, matchBlocks, PRESETS, type FrameFeatures, type Sensitivity } from "../src/lib/montage/shots";

const W = 160;
const H = 90;

const hash = (x: number, y: number, s: number) => {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};

/** Un « lieu » : grande image texturée (2 × l'écran) avec sa palette ; la caméra en montre une partie. */
interface Place {
  seed: number;
  palette: [number, number, number][];
}
const PLACES: Place[] = [
  { seed: 1, palette: [[200, 160, 120], [120, 80, 50], [240, 220, 190]] },
  { seed: 2, palette: [[40, 70, 140], [200, 200, 210], [20, 30, 60]] },
  { seed: 3, palette: [[60, 140, 60], [220, 200, 80], [30, 60, 30]] },
];

/** Pixel du lieu en (x, y) (coordonnées de la grande image, 320 × 180). */
function placePixel(p: Place, x: number, y: number): [number, number, number] {
  // Formes : rectangles et disques déterministes + grain fin.
  // Chaque lieu a ses propres formes (tailles différentes) : deux lieux n'ont pas le même dessin.
  const [cw, ch] = [[23, 17], [13, 29], [31, 11]][p.seed - 1];
  const cell = hash(Math.floor((x + 7 * p.seed) / cw), Math.floor((y + 5 * p.seed) / ch), p.seed);
  const blob = Math.sin(x / (5 + 4 * p.seed)) * Math.cos(y / (11 - 2 * p.seed)) > 0.3 ? 1 : 0;
  const k = (cell > 0.66 ? 2 : cell > 0.33 ? 1 : 0 + blob) % 3;
  const c = p.palette[k];
  const g = (hash(x, y, p.seed + 9) - 0.5) * 18;
  return [c[0] + g, c[1] + g, c[2] + g];
}

interface Shot {
  place: number;
  /** Position de la caméra (coin haut gauche dans la grande image) et zoom, en fonction du temps. */
  cam?: (t: number) => { x: number; y: number; zoom?: number };
  /** Luminosité (gain) en fonction du temps. */
  gain?: (t: number) => number;
}

function render(s: Shot, t: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(W * H * 4);
  const { x: cx, y: cy, zoom = 1 } = s.cam?.(t) ?? { x: 40, y: 30 };
  const g = s.gain?.(t) ?? 1;
  const p = PLACES[s.place];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const c = placePixel(p, Math.round(cx + x / zoom), Math.round(cy + y / zoom));
      out.set([c[0] * g, c[1] * g, c[2] * g, 255], (y * W + x) * 4);
    }
  return out;
}

const mix = (a: Uint8ClampedArray, b: Uint8ClampedArray, p: number) => a.map((v, k) => Math.round(v * (1 - p) + b[k] * p)) as Uint8ClampedArray;

/**
 * Vidéo fabriquée : plans successifs (durée en s), transition éventuelle avant chaque plan, images
 * aux instants `times` (30 i/s par défaut).
 */
function video(parts: { shot: Shot; seconds: number; transition?: { kind: "fade-black" | "dissolve"; seconds: number } }[], times?: number[]) {
  const starts: number[] = [];
  let acc = 0;
  for (const p of parts) {
    starts.push(acc);
    acc += p.seconds;
  }
  const duration = acc;
  const ts = times ?? Array.from({ length: Math.round(duration * 30) }, (_, i) => i / 30);
  const black = new Uint8ClampedArray(W * H * 4);
  const frames: FrameFeatures[] = ts.map((t) => {
    // Transition centrée sur le début du plan k : [début − moitié, début + moitié].
    for (let k = 1; k < parts.length; k++) {
      const tr = parts[k].transition;
      if (!tr) continue;
      const from = starts[k] - tr.seconds / 2;
      if (t >= from && t < from + tr.seconds) {
        const p = (t - from) / tr.seconds;
        const prev = render(parts[k - 1].shot, t - starts[k - 1]);
        const next = render(parts[k].shot, Math.max(0, t - starts[k]));
        const rgba = tr.kind === "dissolve" ? mix(prev, next, p) : p < 0.5 ? mix(prev, black, p * 2) : mix(black, next, (p - 0.5) * 2);
        return frameFeatures(rgba, t);
      }
    }
    let k = parts.length - 1;
    while (k > 0 && t < starts[k] - 1e-9) k--;
    return frameFeatures(render(parts[k].shot, t - starts[k]), t);
  });
  return { frames, starts, duration };
}

const pan = (speed: number, y = 30) => (t: number) => ({ x: 10 + speed * t, y });
const cuts = (frames: FrameFeatures[], s: Sensitivity = "balanced") => detectShots(frames, s).boundaries;

test("plans : coupure franche trouvée à l'image près, même avec une caméra qui bouge de part et d'autre", () => {
  const { frames } = video([
    { shot: { place: 0, cam: pan(20) }, seconds: 2.5 },
    { shot: { place: 1, cam: pan(-15, 40) }, seconds: 2.5 },
  ]);
  const b = cuts(frames);
  assert.equal(b.length, 1, JSON.stringify(b.map((x) => [x.kind, x.t])));
  assert.equal(b[0].kind, "cut");
  assert.ok(Math.abs(b[0].t - 2.5) < 1e-6, `coupure à ${b[0].t}`);
});

test("plans : deux angles du même lieu (mêmes couleurs) = deux plans", () => {
  const { frames } = video([
    { shot: { place: 0, cam: () => ({ x: 20, y: 20 }) }, seconds: 2 },
    { shot: { place: 0, cam: () => ({ x: 120, y: 70, zoom: 1.6 }) }, seconds: 2 },
  ]);
  const b = cuts(frames);
  assert.equal(b.length, 1);
  assert.ok(Math.abs(b[0].t - 2) < 1e-6);
});

test("plans : panoramique, zoom et caméra tremblée ne créent aucun plan", () => {
  const { frames } = video([
    {
      shot: {
        place: 2,
        cam: (t) => ({ x: 20 + 30 * t + 4 * Math.sin(t * 40), y: 30 + 3 * Math.cos(t * 33), zoom: 1 + 0.15 * t }),
      },
      seconds: 4,
    },
  ]);
  assert.deepEqual(cuts(frames), []);
});

test("plans : la lumière qui baisse, s'éteint d'un coup ou un flash ne sont pas des coupures", () => {
  const { frames } = video([
    {
      shot: {
        place: 1,
        cam: pan(6),
        gain: (t) => (t < 1 ? 1 - 0.3 * t : t < 2 ? 0.7 : t < 2.5 ? 0.45 : t >= 3 && t < 3.07 ? 1.8 : 1),
      },
      seconds: 4,
    },
  ]);
  const det = detectShots(frames);
  assert.deepEqual(det.boundaries, [], JSON.stringify(det.boundaries.map((x) => [x.kind, x.t])));
});

test("plans : la lumière seule est reconnue (même dessin), pas un autre plan", () => {
  const a = frameFeatures(render({ place: 0 }, 0), 0);
  const dim = frameFeatures(render({ place: 0, gain: () => 0.55 }, 0), 0);
  const other = frameFeatures(render({ place: 1 }, 0), 0);
  assert.ok(lightingExplains(a.lum, dim.lum, matchBlocks(a.lum, dim.lum, 8)) > 0.9);
  assert.ok(lightingExplains(a.lum, other.lum, matchBlocks(a.lum, other.lum, 8)) < 0.6);
});

test("plans : fondu au noir = une seule frontière (pas trois plans), avec son intervalle", () => {
  const { frames } = video([
    { shot: { place: 0 }, seconds: 3 },
    { shot: { place: 1 }, seconds: 3, transition: { kind: "fade-black", seconds: 1 } },
  ]);
  const b = cuts(frames);
  assert.equal(b.length, 1, JSON.stringify(b.map((x) => [x.kind, x.t, x.from, x.to])));
  assert.equal(b[0].kind, "fade-black");
  assert.ok(b[0].from! <= 2.6 && b[0].to! >= 3.4, `intervalle ${b[0].from} – ${b[0].to}`);
  assert.ok(Math.abs(b[0].t - 3) <= 0.1);
});

test("plans : fondu enchaîné d'une seconde = une frontière progressive au bon endroit", () => {
  const { frames } = video([
    { shot: { place: 2 }, seconds: 3 },
    { shot: { place: 0 }, seconds: 3, transition: { kind: "dissolve", seconds: 1 } },
  ]);
  const b = cuts(frames);
  assert.equal(b.length, 1, JSON.stringify(b.map((x) => [x.kind, x.t, x.from, x.to])));
  assert.ok(b[0].kind === "dissolve" || b[0].kind === "wipe" || b[0].kind === "fade-black", b[0].kind);
  assert.ok(b[0].from !== undefined && b[0].from < 3 && b[0].to! > 3, `intervalle ${b[0].from} – ${b[0].to}`);
});

test("plans : fréquence d'images variable — l'instant est celui de la vraie image (PTS)", () => {
  // Images irrégulières : 24 i/s, puis des trous, puis 60 i/s ; coupure à 2,5 s.
  const times: number[] = [];
  for (let t = 0; t < 1.5; t += 1 / 24) times.push(t);
  for (let t = 1.5; t < 2.4; t += 1 / 12) times.push(t);
  for (let t = 2.4; t < 4; t += 1 / 60) times.push(t);
  const { frames } = video(
    [
      { shot: { place: 0, cam: pan(10) }, seconds: 2.5 },
      { shot: { place: 2, cam: pan(10) }, seconds: 1.5 },
    ],
    times,
  );
  const b = cuts(frames);
  assert.equal(b.length, 1, JSON.stringify(b.map((x) => [x.kind, x.t])));
  const firstAfter = times.find((t) => t >= 2.5 - 1e-9)!;
  assert.ok(Math.abs(b[0].t - firstAfter) < 1e-9, `${b[0].t} au lieu de ${firstAfter}`);
});

test("plans : plan court (0,4 s) gardé entre deux coupures nettes ; deux images aberrantes ne font pas de plan", () => {
  const { frames } = video([
    { shot: { place: 0 }, seconds: 2 },
    { shot: { place: 1 }, seconds: 0.4 },
    { shot: { place: 2 }, seconds: 2 },
  ]);
  const b = cuts(frames);
  assert.equal(b.length, 2);
  assert.ok(Math.abs(b[0].t - 2) < 1e-6 && Math.abs(b[1].t - 2.4) < 1e-6);
  // Deux images d'un autre lieu glissées dans un plan (parasite) : écartées.
  const glitch = video([
    { shot: { place: 0 }, seconds: 2 },
    { shot: { place: 1 }, seconds: 2 / 30 },
    { shot: { place: 0 }, seconds: 2 },
  ]);
  assert.equal(cuts(glitch.frames).length, 0, JSON.stringify(cuts(glitch.frames).map((x) => x.t)));
});

test("plans : sensibilités — faible ⊆ équilibrée ⊆ élevée, et équilibrée par défaut", () => {
  const { frames } = video([
    { shot: { place: 0, cam: pan(12) }, seconds: 2 },
    { shot: { place: 0, cam: () => ({ x: 70, y: 40, zoom: 1.15 }) }, seconds: 2 },
    { shot: { place: 1 }, seconds: 2 },
    { shot: { place: 2 }, seconds: 2, transition: { kind: "dissolve", seconds: 0.8 } },
  ]);
  const n = (s: Sensitivity) => cuts(frames, s).length;
  assert.ok(n("low") <= n("balanced") && n("balanced") <= n("high"), `${n("low")} ${n("balanced")} ${n("high")}`);
  assert.equal(cuts(frames).length, n("balanced"));
  assert.ok(PRESETS.low.cutMin > PRESETS.balanced.cutMin && PRESETS.balanced.cutMin > PRESETS.high.cutMin);
});

test("plans : une zone qui change seule (webcam retirée) est une incrustation, pas un plan", () => {
  const base = { place: 2, cam: pan(0) };
  const ts = Array.from({ length: 120 }, (_, i) => i / 30);
  const frames = ts.map((t) => {
    const rgba = render(base, t);
    // Webcam en bas à gauche (40 × 30 pixels) jusqu'à 2 s.
    if (t < 2)
      for (let y = 55; y < 88; y++)
        for (let x = 2; x < 44; x++) rgba.set([(x * 7 + y * 3) % 200 + 40, 90, 140, 255], (y * W + x) * 4);
    return frameFeatures(rgba, t);
  });
  const det = detectShots(frames);
  assert.equal(det.boundaries.length, 0, JSON.stringify(det.boundaries.map((x) => [x.kind, x.t])));
  assert.equal(det.insets.length, 1);
  assert.ok(Math.abs(det.insets[0].t - 2) < 1e-6);
});

test("plans : glissé (le plan suivant pousse le précédent hors du cadre) = une frontière, pas un panoramique", () => {
  const a: Shot = { place: 0, cam: () => ({ x: 30, y: 30 }) };
  const b: Shot = { place: 1, cam: () => ({ x: 60, y: 40 }) };
  const prev = render(a, 0);
  const next = render(b, 0);
  const from = 2;
  const seconds = 0.3;
  const frames = Array.from({ length: 120 }, (_, i) => {
    const t = i / 30;
    if (t < from) return frameFeatures(prev, t);
    if (t >= from + seconds) return frameFeatures(next, t);
    const off = Math.round(((t - from) / seconds) * W);
    const out = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const src = x < W - off ? prev : next;
        const sx = x < W - off ? x + off : x - (W - off);
        out.set(src.subarray((y * W + sx) * 4, (y * W + sx) * 4 + 4), (y * W + x) * 4);
      }
    return frameFeatures(out, t);
  });
  const found = cuts(frames);
  assert.equal(found.length, 1, JSON.stringify(found.map((x) => [x.kind, x.t])));
  const at = found[0].from ?? found[0].t;
  const to = found[0].to ?? found[0].t;
  assert.ok(at <= from + seconds + 0.05 && to >= from - 0.05, `frontière ${at}–${to}`);
});

test("plans : « stinger » d'un logiciel de direct (un graphisme balaie l'image, la scène change dessous) = une seule transition", () => {
  const prev = render({ place: 0, cam: () => ({ x: 30, y: 30 }) }, 0);
  const next = render({ place: 2, cam: () => ({ x: 50, y: 20 }) }, 0);
  const panel = (x: number, y: number): [number, number, number] => (y > 30 && y < 60 && x > 20 && x < 140 ? [235, 235, 235] : [122, 44, 255]);
  // Entrée 6 → 6,25 s (de droite à gauche), maintien jusqu'à 6,45 s, sortie vers la gauche jusqu'à 6,7 s.
  const frames = Array.from({ length: 390 }, (_, i) => {
    const t = i / 30;
    const edge = t < 6 ? W : t < 6.25 ? Math.round(W * (1 - (t - 6) / 0.25)) : t < 6.45 ? 0 : t < 6.7 ? -Math.round(W * ((t - 6.45) / 0.25)) : -W;
    const under = t < 6.35 ? prev : next;
    const out = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const px = x - edge;
        const k = (y * W + x) * 4;
        if (px >= 0 && px < W) out.set([...panel(px, y), 255], k);
        else out.set(under.subarray(k, k + 4), k);
      }
    return frameFeatures(out, t);
  });
  const found = cuts(frames);
  assert.equal(found.length, 1, JSON.stringify(found.map((x) => [x.kind, x.t, x.from, x.to])));
  assert.ok(found[0].from !== undefined && found[0].to !== undefined, "une transition, avec son intervalle");
  assert.ok(found[0].from! <= 6.25 && found[0].to! >= 6.45, `intervalle ${found[0].from}–${found[0].to}`);
});
