/**
 * Rendu des changements de cadrage : toujours net, pile au changement de plan (transitions annulées
 * le 14/11/2026). Le glissement (GLIDING) reste vérifié quand on le réactive.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Composition, CompositionSegment } from "../src/lib/edit-plan";
import { blendAt, changeAt, drawComposition, GLIDING, type SourceDraw } from "../src/lib/montage/render";

const W = 108;
const H = 192;
const SW = 1280;
const SH = 720;

const split = (start: number, end: number, cut = false): CompositionSegment => ({
  start,
  end,
  mode: "split",
  main: { x: 0.35, y: 0, w: 0.65, h: 1 },
  cam: { x: 0.02, y: 0.6, w: 0.27, h: 0.37 },
  camShare: 0.42,
  scene: "overlay",
  reason: "",
  ...(cut ? { cut: true } : {}),
});
const full = (start: number, end: number, cut = false): CompositionSegment => ({
  start,
  end,
  mode: "full",
  main: { x: 0.35, y: 0.05, w: 0.3, h: 0.9 },
  scene: "camera",
  reason: "",
  ...(cut ? { cut: true } : {}),
});

function composition(transition: { from: number; to: number } | null): Composition {
  return {
    version: 1,
    kind: "live-webcam",
    segments: [split(0, 6.3), full(6.3, 14, true)],
    auto: true,
    structure: {
      version: 1,
      engine: 13,
      sensitivity: "balanced",
      edited: false,
      shots: [
        { start: 0, end: 6.3, confidence: 1, scene: { reason: "start", confidence: 1 } },
        {
          start: 6.3,
          end: 14,
          confidence: 0.9,
          transition: transition ? ("wipe" as const) : ("cut" as const),
          ...(transition ? { transitionStart: transition.from, transitionEnd: transition.to } : {}),
        },
      ],
    },
  };
}

/** Contexte factice : garde les zones dessinées (destination) à chaque image. */
function render(c: Composition, t: number) {
  const drawn: { dy: number; dh: number }[] = [];
  const ctx = {
    fillStyle: "",
    globalAlpha: 1,
    filter: "",
    imageSmoothingEnabled: true,
    fillRect() {},
    save() {},
    restore() {},
    drawImage() {},
  } as unknown as CanvasRenderingContext2D;
  const draw: SourceDraw = (_ctx, _sx, _sy, _sw, _sh, _dx, dy, _dw, dh) => drawn.push({ dy, dh });
  drawComposition(ctx, W, H, draw, SW, SH, c, t, null);
  return drawn;
}

test("rendu : coupure franche = changement net, pile sur la coupure", () => {
  const c = composition(null);
  assert.equal(blendAt(c, 1), null);
  assert.equal(changeAt(c, 6.29), null);
  assert.equal(changeAt(c, 6.3), null);
  assert.equal(render(c, 6.29).length, 2, "écran partagé : deux zones");
  assert.equal(render(c, 6.3).length, 1, "plein écran : une zone");
});

test("rendu : transitions annulées → changement net pile au changement de plan, même pendant une transition de la source", () => {
  assert.equal(GLIDING, false);
  const c = composition({ from: 6.0, to: 6.6 });
  for (const t of [6.0, 6.1, 6.29, 6.3, 6.5]) assert.equal(changeAt(c, t), null, `pas de glissement à ${t}`);
  assert.equal(render(c, 6.1).length, 2, "ancien cadrage jusqu'au changement de plan");
  assert.equal(render(c, 6.29).length, 2);
  assert.equal(render(c, 6.3).length, 1, "nouveau cadrage dès le changement de plan");
  // Changement de cadrage sans coupure de l'image : net aussi.
  const soft: Composition = { ...composition(null), segments: [split(0, 6.3), full(6.3, 14)] };
  assert.equal(changeAt(soft, 6.35), null);
  assert.equal(render(soft, 6.35).length, 1);
});

test("rendu (glissement réactivé) : pendant une transition de la source, le cadrage change progressivement sur toute sa durée", () => {
  const c = composition({ from: 6.0, to: 6.6 });
  const b = blendAt(c, 1);
  assert.ok(b && b.from <= 6.0 + 1e-9 && b.to >= 6.6 - 1e-9, JSON.stringify(b));
  let previous = 0;
  for (const t of [6.1, 6.2, 6.3, 6.4, 6.5]) {
    const p = changeAt(c, t, true);
    assert.ok(p && p.p > 0 && p.p < 1, `transition en cours à ${t}`);
    assert.ok(p.p >= previous, "avance sans retour");
    previous = p.p;
  }
});

test("rendu (glissement réactivé) : transitions retirées à la main pour un plan → changement net", async () => {
  const { setShotTransition } = await import("../src/lib/montage/structure");
  const c = composition({ from: 6.0, to: 6.6 });
  const off = { ...c, structure: setShotTransition(c.structure!, 1, false) };
  for (const t of [6.1, 6.2, 6.29, 6.31, 6.5]) assert.equal(changeAt(off, t, true), null, `pas de glissement à ${t}`);
  assert.equal(setShotTransition(c.structure!, 0, false), c.structure);
});
