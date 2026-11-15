import assert from "node:assert/strict";
import { test } from "node:test";
import type { Clip, Composition } from "../src/lib/edit-plan";
import {
  AI_MIN_SCALE,
  bitsPerPixel,
  blockiness,
  blurMetric,
  combineFrames,
  decide,
  estimateSeconds,
  MIN_SCALE,
  noiseSigma,
  type SourceMetrics,
} from "../src/lib/enhance/analyze";
import { callScale, clipScale, drawEnhancedFrame, enhanceable, regionBounds, sourceCalls } from "../src/lib/enhance/frame";
import { f16 } from "../src/lib/enhance/half";
import { mixWeights, parseWeights } from "../src/lib/enhance/weights";
import type { Enhancer } from "../src/lib/enhance/gpu";

// ---------- mesures ----------

/** Image de luminance pseudo-aléatoire reproductible. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}
function gaussian(r: () => number) {
  return Math.sqrt(-2 * Math.log(Math.max(1e-12, r()))) * Math.cos(2 * Math.PI * r());
}
function plane(w: number, h: number, f: (x: number, y: number) => number) {
  const Y = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) Y[y * w + x] = f(x, y);
  return Y;
}

test("amélioration : bruit estimé proche du bruit ajouté (Immerkær)", () => {
  const r = rng(7);
  const base = (x: number, y: number) => 120 + 40 * Math.sin(x / 23) + 30 * Math.cos(y / 31);
  for (const sigma of [0, 3, 8]) {
    const Y = plane(160, 120, (x, y) => base(x, y) + sigma * gaussian(r));
    const est = noiseSigma(Y, 160, 120);
    assert.ok(Math.abs(est - sigma) < Math.max(0.8, sigma * 0.25), `σ ${sigma} → ${est.toFixed(2)}`);
  }
});

test("amélioration : blocs de compression 8 × 8 repérés, image lisse ≈ 1", () => {
  const smooth = plane(128, 64, (x, y) => 100 + x * 0.5 + y * 0.3);
  const blocks = plane(128, 64, (x, y) => 100 + 6 * ((Math.floor(x / 8) * 7 + Math.floor(y / 8) * 3) % 5) + x * 0.2);
  assert.ok(Math.abs(blockiness(smooth, 128, 64) - 1) < 0.1);
  assert.ok(blockiness(blocks, 128, 64) > 1.6);
});

test("amélioration : flou mesuré plus fort sur une image floutée", () => {
  const r = rng(3);
  const sharp = plane(96, 96, (x, y) => ((Math.floor(x / 4) + Math.floor(y / 4)) % 2 ? 200 : 40) + 2 * gaussian(r));
  const blurred = new Float32Array(sharp.length);
  for (let y = 0; y < 96; y++)
    for (let x = 0; x < 96; x++) {
      let s = 0;
      let n = 0;
      for (let k = -3; k <= 3; k++)
        for (let j = -3; j <= 3; j++) {
          const xx = Math.min(95, Math.max(0, x + k));
          const yy = Math.min(95, Math.max(0, y + j));
          s += sharp[yy * 96 + xx];
          n++;
        }
      blurred[y * 96 + x] = s / n;
    }
  assert.ok(blurMetric(blurred, 96, 96) > blurMetric(sharp, 96, 96) * 1.5);
});

test("amélioration : débit en bits par pixel, médiane des images", () => {
  assert.equal(Math.round(bitsPerPixel(4_000_000 / 8, 1, 1920, 1080, 30) * 1000), 64);
  assert.equal(bitsPerPixel(1000, 0, 1920, 1080, 30), 0);
  assert.deepEqual(combineFrames([{ noise: 1, blockiness: 1, blur: 0.2 }, { noise: 9, blockiness: 3, blur: 0.9 }, { noise: 2, blockiness: 1.1, blur: 0.3 }]), {
    noise: 2,
    blockiness: 1.1,
    blur: 0.3,
  });
});

// ---------- décision (cas du cahier des charges) ----------

const metrics = (p: Partial<SourceMetrics>): SourceMetrics => ({ width: 1280, height: 720, scale: 2.67, bpp: 0.09, noise: 1, blockiness: 1, blur: 0.35, ...p });
const opts = { choice: "auto" as const, aiAllowed: true, gpu: true };

test("décision cas 1 : 720p fortement compressée → IA, débruiteur mêlé, fidèle", () => {
  const p = decide(metrics({ bpp: 0.02, blockiness: 1.4 }), opts);
  assert.equal(p.method, "ai");
  assert.ok(p.reasons.includes("compressed"));
  assert.ok(p.denoise < 1, "modèle débruiteur mêlé");
  assert.ok(p.beta > 0 && p.beta < 1, "mélange avec l'agrandissement classique");
  assert.ok(p.temporal);
  assert.ok(p.sigma > 2, "filtre temporel relevé par les blocs");
});

test("décision cas 2 : 720p propre faiblement agrandie → netteté HD sans IA", () => {
  const p = decide(metrics({ scale: 1.6, bpp: 0.2 }), opts);
  assert.equal(p.method, "classic");
  assert.ok(p.sharpen > 0);
});

test("décision cas 3 : 1080p de bonne qualité → rien (assez de pixels) ou netteté rapide en 9:16", () => {
  // Image 1080p montrée telle quelle (écran entier sur fond flouté, ou source verticale) : rien à faire.
  assert.equal(decide(metrics({ width: 1080, height: 1920, scale: 1, bpp: 0.12 }), opts).method, "none");
  assert.deepEqual(decide(metrics({ scale: 1.02 }), opts).reasons, ["enough-pixels"]);
  // 1080p recadrée en 9:16 (×1,78), source propre : traitement rapide, jamais l'IA.
  const p = decide(metrics({ width: 1920, height: 1080, scale: 1.78, bpp: 0.12, blur: 0.3 }), opts);
  assert.equal(p.method, "classic");
});

test("décision cas 4 : source très dégradée → IA renforcée + avertissement", () => {
  const p = decide(metrics({ width: 640, height: 360, scale: 5.3, bpp: 0.015, noise: 4.5, blur: 0.6 }), opts);
  assert.equal(p.method, "ai");
  assert.equal(p.degraded, true);
  assert.ok(p.denoise <= 0.4, "débruitage plus fort sur une source bruitée");
});

test("décision : sans carte graphique → rien ; IA réservée → netteté HD ; choix forcé respecté", () => {
  assert.deepEqual(decide(metrics({}), { ...opts, gpu: false }).reasons, ["no-gpu"]);
  const locked = decide(metrics({ bpp: 0.02 }), { ...opts, aiAllowed: false });
  assert.equal(locked.method, "classic");
  assert.ok(locked.reasons.includes("ai-locked"));
  assert.equal(decide(metrics({ bpp: 0.02 }), { ...opts, choice: "classic" }).method, "classic");
  assert.equal(decide(metrics({ scale: 1.2 }), { ...opts, choice: "ai" }).method, "ai");
  assert.equal(decide(metrics({ scale: 1.2 }), { ...opts, choice: "ai", aiAllowed: false }).method, "classic");
});

test("décision : IA trop longue sur cet appareil → netteté HD en automatique, IA si forcée", () => {
  const slow = decide(metrics({ bpp: 0.02 }), { ...opts, aiSeconds: 1650 });
  assert.equal(slow.method, "classic");
  assert.equal(slow.reasons[0], "ai-too-slow");
  assert.equal(decide(metrics({ bpp: 0.02 }), { ...opts, aiSeconds: 300 }).method, "ai");
  assert.equal(decide(metrics({ bpp: 0.02 }), { ...opts, choice: "ai", aiSeconds: 1650 }).method, "ai");
});

test("décision : netteté du traitement rapide bornée, plus forte pour un grand agrandissement", () => {
  const small = decide(metrics({ scale: 1.2 }), opts).sharpen;
  const big = decide(metrics({ scale: 4 }), { ...opts, aiAllowed: false }).sharpen;
  assert.ok(small >= 0.25 && big <= 0.6 && big > small);
  assert.ok(MIN_SCALE < AI_MIN_SCALE);
});

test("estimation du temps : IA proportionnelle aux pixels, rapide presque instantané", () => {
  const ai = decide(metrics({}), opts);
  const s = estimateSeconds(ai, 900, 405 * 720, 100_000);
  assert.ok(s > 2900 * 0.9 && s < 2900 * 1.4, String(s));
  assert.ok(estimateSeconds({ ...ai, method: "classic" }, 900, 405 * 720, 0) < 10);
});

// ---------- zones agrandies (même géométrie que l'export) ----------

const simpleClip = (x = 0.5): Clip => ({ id: "c", start: 10, end: 40, aspect: "9:16", framing: { mode: "manual", x, y: 0.5 } });

test("zones : recadrage 9:16 d'une source 1920 × 1080 → ×1,78 ; source 4K → pas d'agrandissement", () => {
  const hd = clipScale(simpleClip(), 1920, 1080);
  assert.ok(Math.abs(hd.scale - 1920 / 1080) < 0.01, String(hd.scale));
  assert.ok(hd.pixels > 607 * 1080);
  const k4 = clipScale(simpleClip(), 3840, 2160);
  assert.ok(k4.scale < MIN_SCALE);
  assert.equal(k4.pixels, 0, "aucune zone à améliorer");
  const sd = clipScale(simpleClip(), 854, 480);
  assert.ok(Math.abs(sd.scale - 4) < 0.01, String(sd.scale));
});

const composition: Composition = {
  version: 1,
  kind: "live-webcam",
  auto: true,
  segments: [
    { start: 10, end: 25, mode: "split", main: { x: 0, y: 0, w: 1, h: 1 }, cam: { x: 0.75, y: 0.05, w: 0.22, h: 0.3 }, scene: "camera", reason: "" },
    { start: 25, end: 40, mode: "square", main: { x: 0.3, y: 0.1, w: 0.4, h: 0.8 }, scene: "camera", reason: "" },
  ],
} as unknown as Composition;

test("zones : composition → seules les zones de l'image finale, agrandies et assez grandes", () => {
  const clip: Clip = { ...simpleClip(), composition };
  const scratch = { canvas: {} as OffscreenCanvas, ctx: {} as OffscreenCanvasRenderingContext2D };
  for (const t of [12, 30]) {
    const calls = sourceCalls(clip, 1080, 1920, 1280, 720, t, scratch);
    assert.ok(calls.length >= 1);
    for (const c of calls) {
      if (!c.main) assert.equal(enhanceable(c), false, "fond flouté : jamais amélioré");
      if (enhanceable(c)) {
        assert.ok(callScale(c) >= MIN_SCALE);
        const b = regionBounds(c, 1280, 720);
        assert.ok(b.x0 >= 0 && b.y0 >= 0 && b.x0 + b.w <= 1280 && b.y0 + b.h <= 720, "zone dans l'image");
        assert.ok(b.x0 <= c.sx && b.y0 <= c.sy && b.x0 + b.w >= c.sx + c.sw - 1e-6, "marge autour de la zone");
      }
    }
  }
});

// ---------- dessin d'une image améliorée ----------

class FakeOffscreen {
  constructor(
    public width: number,
    public height: number,
  ) {}
  getContext() {
    return { drawImage() {} };
  }
}

function fakeCtx(log: string[]) {
  return {
    fillStyle: "",
    globalAlpha: 1,
    filter: "",
    imageSmoothingEnabled: true,
    fillRect: () => log.push("fill"),
    save() {},
    restore() {},
    drawImage: (img: { tag?: string }) => log.push(img?.tag ? `bitmap:${img.tag}` : "image"),
  } as unknown as CanvasRenderingContext2D;
}

test("image améliorée : la zone agrandie est remplacée par le résultat, au même endroit ; sans moteur, dessin habituel", async () => {
  const g = globalThis as unknown as { OffscreenCanvas?: unknown };
  const saved = g.OffscreenCanvas;
  g.OffscreenCanvas = FakeOffscreen;
  try {
    const clip = simpleClip();
    const requests: { W: number; H: number; key: string; sw: number }[] = [];
    let closed = 0;
    const enhancer = {
      async process(r: { sw: number }, W: number, H: number, key: string) {
        requests.push({ W, H, key, sw: r.sw });
        return { tag: key, close: () => closed++ };
      },
    } as unknown as Enhancer;
    const sourceDraws: number[][] = [];
    const source = (_ctx: unknown, ...a: number[]) => sourceDraws.push(a);

    const log: string[] = [];
    const used = await drawEnhancedFrame(fakeCtx(log), 1080, 1920, clip, source, 1920, 1080, 20, null, enhancer, new Map());
    assert.equal(used, true);
    assert.equal(requests.length, 1);
    assert.deepEqual([requests[0].W, requests[0].H], [1080, 1920]);
    assert.ok(Math.abs(requests[0].sw - 607.5) < 2, String(requests[0].sw));
    assert.deepEqual(log, ["bitmap:zone0"], "image finale = résultat amélioré");
    assert.equal(sourceDraws.length, 1, "seule la copie 1:1 de la zone lit la source");
    const [sx, sy, sw, sh, dx, dy, dw, dh] = sourceDraws[0];
    assert.deepEqual([dx, dy], [0, 0]);
    assert.equal(sw, dw, "copie sans rééchantillonnage");
    assert.equal(sh, dh);
    assert.ok(sx >= 0 && sy === 0 && sh === 1080);
    assert.equal(closed, 1, "image intermédiaire libérée");

    const plain: string[] = [];
    const draws: number[][] = [];
    assert.equal(await drawEnhancedFrame(fakeCtx(plain), 1080, 1920, clip, (_c, ...a) => draws.push(a), 1920, 1080, 20, null, null, new Map()), false);
    assert.equal(draws.length, 1);
    assert.deepEqual(draws[0].slice(4), [0, 0, 1080, 1920], "sans moteur : dessin habituel");
  } finally {
    g.OffscreenCanvas = saved;
  }
});

// ---------- poids du modèle ----------

test("poids : en-tête vérifié, demi-précision décodée, mélange des deux modèles", () => {
  assert.equal(f16(0x3c00), 1);
  assert.equal(f16(0xc000), -2);
  assert.equal(f16(0x3800), 0.5);
  assert.equal(f16(0x0001), 2 ** -24);
  const n = 1_213_872;
  const buf = new ArrayBuffer(12 + 2 * n * 2);
  const dv = new DataView(buf);
  [0x43, 0x53, 0x52, 0x31].forEach((c, i) => dv.setUint8(i, c));
  dv.setUint32(4, 2, true);
  dv.setUint32(8, n, true);
  const [a, b] = parseWeights(buf);
  a[0] = 0x3c00; // 1
  b[0] = 0x4000; // 2
  assert.equal(mixWeights(a, b, 1)[0], 1);
  assert.equal(mixWeights(a, b, 0)[0], 2);
  assert.ok(Math.abs(mixWeights(a, b, 0.6)[0] - 1.4) < 1e-6);
  assert.throws(() => parseWeights(buf.slice(0, 100)));
});
