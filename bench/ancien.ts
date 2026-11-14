/**
 * Moteur 12 (avant cet audit), rejoué hors du navigateur pour le mesurer : lecture à 3 images/s
 * (l'image affichée à chaque instant demandé), empreinte 160 × 90, coupures (findCuts), relecture
 * image par image (pas de 1/30 s) autour de chaque coupure, puis regroupement en « scènes »
 * (analyze : plans de moins de 0,7 s rattachés, scènes de moins de 2 s rattachées).
 */
import { analyze, type FoundCut, type Observation } from "../src/lib/montage/analyze";
import { detailOf, motionBetween } from "../src/lib/montage/observe";
import { findCuts, inNewScene, refineWindow, signatureOf } from "../src/lib/montage/scenes";
import { FH, FW, frameAt, type DecodedVideo } from "./frames";

/** Image affichée à l'instant t (la dernière dont le PTS est ≤ t), comme Mediabunny. */
function shownAt(v: DecodedVideo, t: number): number {
  let lo = 0;
  let hi = v.pts.length - 1;
  if (t < v.pts[0]) return 0;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (v.pts[mid] <= t + 1e-6) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Luminance 64 × 48 (mouvement), tirée de l'image 160 × 90. */
function small(rgba: Uint8Array): Float32Array {
  const out = new Float32Array(64 * 48);
  for (let y = 0; y < 48; y++)
    for (let x = 0; x < 64; x++) {
      const p = (Math.floor((y * FH) / 48) * FW + Math.floor((x * FW) / 64)) * 4;
      out[y * 64 + x] = (0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]) / 255;
    }
  return out;
}

export function oldEngine(v: DecodedVideo) {
  const end = v.pts[v.pts.length - 1] + (v.pts[1] - v.pts[0] || 1 / 30);
  const observations: Observation[] = [];
  let previous: Float32Array | null = null;
  for (let t = 0; t < end; t += 1 / 3) {
    const rgba = frameAt(v, shownAt(v, t));
    const lum = small(rgba);
    const { motion, diff } = motionBetween(previous, lum);
    previous = lum;
    observations.push({ t, faces: [], motion, diff, detail: detailOf(lum), sig: signatureOf(rgba, FW, FH) });
  }
  const cuts: FoundCut[] = findCuts(observations).map((cut) => {
    const { from, to } = refineWindow(observations, cut);
    const before = observations[from].sig!;
    const after = observations[to].sig!;
    for (let x = observations[from].t + 1 / 30; x < observations[to].t - 1e-6; x += 1 / 30) {
      const i = shownAt(v, x);
      if (inNewScene(signatureOf(frameAt(v, i), FW, FH), before, after, cut.cells)) return { index: cut.index, change: cut.change, t: v.pts[i] };
    }
    return { index: cut.index, change: cut.change, t: observations[cut.index].t };
  });
  const traits = analyze(observations, v.width, v.height, undefined, undefined, { cuts });
  return {
    shots: cuts.map((c) => c.t),
    scenes: traits.scenes.slice(1).map((s) => s.start),
  };
}
