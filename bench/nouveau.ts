/**
 * Nouveau diviseur (moteur 1 : plans ; moteur 2 : scènes narratives), hors du navigateur, sur
 * les mêmes images que celles que le moteur lit dans le navigateur (toutes, PTS réels, 160 × 90).
 * Le contrôle qualité du découpage (checkStructure) est vérifié à chaque vidéo.
 */
import { buildStructure, checkStructure, scenesOf } from "../src/lib/montage/structure";
import { detectShots, frameFeatures, type Sensitivity } from "../src/lib/montage/shots";
import { FH, FW, frameAt, type DecodedVideo } from "./frames";
import type { Span } from "./metrics";

export function features(v: DecodedVideo) {
  return v.pts.map((t, i) => frameFeatures(frameAt(v, i), t, FW, FH));
}

export function newEngine(v: DecodedVideo, sensitivity: Sensitivity) {
  const frames = features(v);
  const det = detectShots(frames, sensitivity);
  const end = v.pts[v.pts.length - 1] + (v.pts[1] - v.pts[0] || 1 / 30);
  const structure = buildStructure(frames, det, 0, end, sensitivity);
  const issues = checkStructure(structure, 0, end);
  if (issues.length) throw new Error(`contrôle qualité : ${issues.map((i) => i.message).join(" ; ")}`);
  const span = (k: number): Span => {
    const s = structure.shots[k];
    return s.transitionStart !== undefined ? { a: s.transitionStart, b: s.transitionEnd! } : { a: s.start, b: s.start };
  };
  const shots = structure.shots.slice(1).map((_, k) => span(k + 1));
  const scenes = scenesOf(structure).slice(1).map((sc) => span(sc.first));
  return { shots, scenes, debug: det, structure };
}
