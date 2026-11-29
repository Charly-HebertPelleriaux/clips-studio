import assert from "node:assert/strict";
import { test } from "node:test";
import type { Composition } from "../src/lib/edit-plan";
import { withSegmentMode } from "../src/lib/montage/geometry";
import { compositionInPicture, insidePicture, pictureArea } from "../src/lib/montage/letterbox";

const W = 80;
const H = 45;

/** Images 80 × 45 : contenu changeant dans [x0, x1[ × [y0, y1[, noir (avec un peu de bruit) ailleurs. */
function frames(n: number, x0: number, x1: number, y0: number, y1: number, noise = 8) {
  return Array.from({ length: n }, (_, k) => {
    const lum = new Uint8Array(W * H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        lum[y * W + x] = x >= x0 && x < x1 && y >= y0 && y < y1 ? 40 + ((x * 7 + y * 13 + k * 29) % 200) : (x + y + k) % noise;
    return { lum };
  });
}

test("bandes noires : film 2,39:1 dans un fichier 16:9 → image utile entre les bandes", () => {
  // 2,39:1 dans 16:9 : 74 % de la hauteur, bandes de 6 lignes sur 45.
  const p = pictureArea(frames(12, 0, W, 6, 39), W, H)!;
  assert.ok(p, "bandes repérées");
  assert.equal(p.x, 0);
  assert.equal(p.w, 1);
  assert.ok(p.y >= 6 / 45 && p.y < 6 / 45 + 0.02, JSON.stringify(p));
  assert.ok(p.y + p.h <= 39 / 45 && p.y + p.h > 39 / 45 - 0.02, JSON.stringify(p));
});

test("bandes noires : la ligne de la limite, noire en partie, est mesurée (pas de filet noir)", () => {
  // Bande de 5,75 lignes : la 6e ligne n'a qu'un quart d'image (luminance divisée par 4).
  const list = frames(12, 0, W, 5, 40).map(({ lum }) => {
    for (const y of [5, 39]) for (let x = 0; x < W; x++) lum[y * W + x] = Math.round(lum[(y === 5 ? 6 : 38) * W + x] / 4);
    return { lum };
  });
  const p = pictureArea(list, W, H)!;
  assert.ok(p.y >= 5.75 / 45 - 0.002 && p.y < 5.75 / 45 + 0.015, JSON.stringify(p));
  assert.ok(p.y + p.h <= 1 - 5.75 / 45 + 0.002, JSON.stringify(p));
});

test("bandes noires : vidéo de téléphone dans un fichier 16:9 → bandes sur les côtés", () => {
  const p = pictureArea(frames(12, 27, 53, 0, H), W, H)!;
  assert.ok(p && p.y === 0 && p.h === 1);
  assert.ok(p.x > 0.33 && p.x + p.w < 0.67, JSON.stringify(p));
});

test("bandes noires : rien sans bandes, sur une scène sombre d'un seul côté, ou avec trop peu d'images", () => {
  assert.equal(pictureArea(frames(12, 0, W, 0, H), W, H), null, "image pleine");
  assert.equal(pictureArea(frames(12, 0, W, 8, H), W, H), null, "haut sombre seulement : pas symétrique");
  assert.equal(pictureArea(frames(3, 0, W, 6, 39), W, H), null, "trop peu d'images");
  // Bande sombre une image sur trois seulement (scène de nuit) : ce n'est pas une bande.
  const mixed = [...frames(8, 0, W, 6, 39), ...frames(8, 0, W, 0, H)];
  assert.equal(pictureArea(mixed, W, H), null);
});

test("bandes noires : chaque cadre reste dans l'image utile, au même format", () => {
  const picture = { x: 0, y: 0.15, w: 1, h: 0.7 };
  // Plein écran 9:16 sur toute la hauteur (16:9) : réduit à la hauteur utile, même centre.
  const full = insidePicture({ x: 0.3, y: 0, w: 0.316, h: 1 }, picture);
  assert.ok(Math.abs(full.h - 0.7) < 1e-9 && Math.abs(full.w / full.h - 0.316) < 1e-9);
  assert.ok(Math.abs(full.x + full.w / 2 - (0.3 + 0.158)) < 1e-9);
  const c: Composition = {
    version: 1,
    kind: "classic",
    auto: true,
    segments: [
      { start: 0, end: 5, mode: "full", main: { x: 0.3, y: 0, w: 0.316, h: 1 }, track: [{ t: 0, x: 0.95, y: 0.5 }], reason: "" },
      { start: 5, end: 10, mode: "fit", main: { x: 0, y: 0, w: 1, h: 1 }, reason: "" },
    ],
  };
  const out = compositionInPicture(c, picture);
  assert.deepEqual(out.picture, picture);
  const [a, b] = out.segments;
  assert.ok(a.main.y >= 0.15 - 1e-9 && a.main.y + a.main.h <= 0.85 + 1e-9);
  assert.ok(a.track![0].x + a.main.w / 2 <= 1 + 1e-9, "suivi gardé dans l'image");
  assert.deepEqual(b.main, picture, "image ajustée : l'image utile, sans les bandes");
  // Passage à la main en Fit : l'image utile aussi.
  assert.deepEqual(withSegmentMode(out, 0, "fit", 1920, 1080).segments[0].main, picture);
  assert.equal(compositionInPicture(c, null), c, "sans bandes : inchangée");
});
