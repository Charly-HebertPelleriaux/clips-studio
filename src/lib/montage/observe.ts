/**
 * Lecture de l'extrait pour le montage automatique, en UN passage de décodage principal :
 * à chaque image analysée (3 par seconde), visages (MediaPipe, dans le navigateur),
 * mouvement par zone, différence avec l'image précédente et empreinte de l'image (changements de
 * scène, scenes.ts) ; sur tout l'extrait et pour chaque scène, contours stables (bords d'une
 * webcam incrustée). Puis, autour de chaque changement de scène trouvé, une courte relecture image
 * par image retrouve l'instant exact de la coupure (le cadrage changera pile dessus).
 * Visages en deux passes : l'image entière, puis des vues agrandies des bords de l'image, là où
 * se trouvent les webcams (MediaPipe réduit chaque image à 192 × 192 pixels : sur l'image entière,
 * le visage d'une petite webcam n'y mesure que 4 à 8 pixels et passe inaperçu).
 * Rien n'est envoyé : la vidéo ne quitte pas l'ordinateur.
 */
import type { FaceBox } from "../ai/faces";
import type { Rect } from "../edit-plan";
import { FaceDetectionError, facesIn, loadDetector } from "../video/face-detection";
import { GRID_COLS, GRID_ROWS, type EdgeMap, type FoundCut, type Observation } from "./analyze";
import { EdgeAccumulator, type EdgeFrames } from "./edges";
import { findCuts, inNewScene, refineWindow, signatureOf } from "./scenes";
import { t } from "../../i18n";

export { EdgeAccumulator } from "./edges";

export const OBSERVE_FPS = 3;
/**
 * Taille des images lues (plus grand côté) : une vue agrandie d'un bord y garde au moins 192 pixels
 * de côté, la taille de travail de MediaPipe (lire plus grand ralentirait sans rien apporter).
 */
const READ_SIZE = 854;
/** Image entière donnée au repérage des visages (MediaPipe la réduit de toute façon à 192 × 192). */
const FACE_SIZE = 640;
/** Côté des vues agrandies des bords (fraction de la hauteur de l'image). */
const ZOOM_SIDE = 0.45;
/**
 * Toutes les vues des bords sont examinées une image sur 6 (toutes les 2 s) ; celles où un visage
 * vient d'être vu, à chaque image. Une vue où l'image entière montre déjà un visage net et assez
 * grand n'est pas agrandie (inutile).
 */
const ZOOM_SCAN_EVERY = 6;
const ZOOM_HOT_FRAMES = 9;
const ZOOM_SKIP_FACE = { h: 0.08, score: 0.8 };
/** Image réduite pour le mouvement et les détails : 8 × 8 pixels par case de la grille. */
const CELL = 8;
const MOTION_W = GRID_COLS * CELL;
const MOTION_H = GRID_ROWS * CELL;
/** Largeur de l'image des contours stables (bords de webcam : précision d'environ 0,6 %). */
const EDGE_W = 160;
/** Relecture autour d'un changement de scène : une image tous les 1/30 s. */
const REFINE_STEP = 1 / 30;

export interface ObserveResult {
  observations: Observation[];
  /** Contours stables de l'extrait (null si aucune image lue). */
  edges: EdgeMap | null;
  /** Luminance de chaque image lue, pour les contours d'une seule scène. */
  edgeFrames: EdgeFrames;
  /** Changements de scène, à l'instant exact (relecture image par image). */
  cuts: FoundCut[];
  /** Dimensions affichées de la vidéo (rotation comprise). */
  width: number;
  height: number;
  seconds: number;
}

/**
 * Vues agrandies des bords (fractions de l'image) : les 4 coins, le milieu des côtés gauche et
 * droit, le haut et le bas au centre. Carrées : MediaPipe travaille sur une image carrée.
 * Aucune pour une vidéo verticale (pas de webcam incrustée à chercher).
 */
export function borderViews(width: number, height: number): Rect[] {
  if (width / height < 0.8) return [];
  const h = Math.min(1, ZOOM_SIDE);
  const w = Math.min(1, (ZOOM_SIDE * height) / width);
  const xs = { left: 0, center: 0.5 - w / 2, right: 1 - w };
  const ys = { top: 0, middle: 0.5 - h / 2, bottom: 1 - h };
  return [
    { x: xs.left, y: ys.top },
    { x: xs.right, y: ys.top },
    { x: xs.left, y: ys.bottom },
    { x: xs.right, y: ys.bottom },
    { x: xs.left, y: ys.middle },
    { x: xs.right, y: ys.middle },
    { x: xs.center, y: ys.top },
    { x: xs.center, y: ys.bottom },
  ].map((p) => ({ ...p, w, h }));
}

/** Visage repéré dans une vue agrandie → position dans l'image entière. */
export function fromView(f: FaceBox, view: Rect): FaceBox {
  return { cx: view.x + f.cx * view.w, cy: view.y + f.cy * view.h, w: f.w * view.w, h: f.h * view.h, score: f.score };
}

/**
 * Réunit les visages des deux passes : un même visage vu deux fois (centres proches) n'est gardé
 * qu'une fois, dans sa version la plus sûre.
 */
export function mergeFaces(base: FaceBox[], extra: FaceBox[]): FaceBox[] {
  const out = [...base];
  for (const f of extra) {
    const i = out.findIndex((g) => Math.hypot(g.cx - f.cx, g.cy - f.cy) < Math.max(g.h, f.h) * 0.5);
    if (i < 0) out.push(f);
    else if (f.score > out[i].score) out[i] = f;
  }
  return out;
}

/**
 * Vues des bords à examiner à l'image n° `frame` (`lastSeen[v]` : dernière image où la vue
 * montrait un visage ; `whole` : visages déjà repérés sur l'image entière).
 */
export function viewsToScan(frame: number, lastSeen: number[], views: Rect[], whole: FaceBox[]): number[] {
  const seenWhole = (v: Rect) =>
    whole.some(
      (f) => f.h >= ZOOM_SKIP_FACE.h && f.score >= ZOOM_SKIP_FACE.score && f.cx >= v.x && f.cx <= v.x + v.w && f.cy >= v.y && f.cy <= v.y + v.h,
    );
  return views
    .map((_, v) => v)
    .filter((v) => (frame % ZOOM_SCAN_EVERY === 0 || frame - lastSeen[v] <= ZOOM_HOT_FRAMES) && !seenWhole(views[v]));
}

/** Luminance de chaque pixel de l'image réduite (0 à 1). */
function luminance(data: Uint8ClampedArray): Float32Array {
  const out = new Float32Array(data.length / 4);
  for (let i = 0; i < out.length; i++) out[i] = (0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]) / 255;
  return out;
}

/** Mouvement par case et différence moyenne entre deux images réduites. */
export function motionBetween(prev: Float32Array | null, cur: Float32Array): { motion: number[]; diff: number } {
  const motion = new Array(GRID_COLS * GRID_ROWS).fill(0);
  if (!prev) return { motion, diff: 0 };
  let total = 0;
  for (let y = 0; y < MOTION_H; y++)
    for (let x = 0; x < MOTION_W; x++) {
      const i = y * MOTION_W + x;
      const d = Math.abs(cur[i] - prev[i]);
      total += d;
      motion[Math.floor(y / CELL) * GRID_COLS + Math.floor(x / CELL)] += d / (CELL * CELL);
    }
  return { motion, diff: total / (MOTION_W * MOTION_H) };
}

/** Détails par case : écart de luminance entre pixels voisins (contours, textes, objets). */
export function detailOf(cur: Float32Array): number[] {
  const detail = new Array(GRID_COLS * GRID_ROWS).fill(0);
  for (let y = 0; y < MOTION_H - 1; y++)
    for (let x = 0; x < MOTION_W - 1; x++) {
      const i = y * MOTION_W + x;
      const g = Math.abs(cur[i + 1] - cur[i]) + Math.abs(cur[i + MOTION_W] - cur[i]);
      detail[Math.floor(y / CELL) * GRID_COLS + Math.floor(x / CELL)] += g / (CELL * CELL);
    }
  return detail;
}

export async function observeClip(
  file: File,
  start: number,
  end: number,
  options: { signal?: AbortSignal; onProgress?: (p: number) => void } = {},
): Promise<ObserveResult> {
  const { signal, onProgress } = options;
  const startedAt = performance.now();
  const stop = () => {
    if (signal?.aborted) throw new DOMException("Analyse annulée", "AbortError");
  };
  const [detector, m] = await Promise.all([loadDetector(), import("mediabunny")]);
  stop();

  const input = new m.Input({ formats: m.ALL_FORMATS, source: new m.BlobSource(file) });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new FaceDetectionError(t.errors.noVideoTrack);
    const [width, height] = await Promise.all([track.getDisplayWidth(), track.getDisplayHeight()]);
    const scale = Math.min(1, READ_SIZE / Math.max(width, height));
    const sink = new m.CanvasSink(track, {
      width: Math.max(2, Math.round(width * scale)),
      height: Math.max(2, Math.round(height * scale)),
      fit: "fill",
    });
    const small = document.createElement("canvas");
    small.width = MOTION_W;
    small.height = MOTION_H;
    const sctx = small.getContext("2d", { willReadFrequently: true });
    const edgeH = Math.max(8, Math.round((EDGE_W * height) / width));
    const big = document.createElement("canvas");
    big.width = EDGE_W;
    big.height = edgeH;
    const bctx = big.getContext("2d", { willReadFrequently: true });
    if (!sctx || !bctx) throw new FaceDetectionError(t.errors.canvasRefused);
    const edges = new EdgeAccumulator(EDGE_W, edgeH);
    const edgeFrames: EdgeFrames = { w: EDGE_W, h: edgeH, frames: [] };
    // Empreinte d'une image (couleurs par zone, répartition des couleurs) lue en 160 px de large :
    // assez de pixels par zone pour ne pas dépendre du moindre mouvement.
    const signature = (canvas: unknown) => {
      bctx.drawImage(canvas as CanvasImageSource, 0, 0, EDGE_W, edgeH);
      const px = bctx.getImageData(0, 0, EDGE_W, edgeH).data;
      return { px, sig: signatureOf(px, EDGE_W, edgeH) };
    };
    // Vue agrandie d'un bord, donnée telle quelle (carrée) à MediaPipe.
    const views = borderViews(width, height);
    const zoom = document.createElement("canvas");
    const zctx = zoom.getContext("2d");

    const lastSeen = views.map(() => -Infinity);
    const whole = document.createElement("canvas");
    whole.width = Math.max(2, Math.round((width * FACE_SIZE) / Math.max(width, height)));
    whole.height = Math.max(2, Math.round((height * FACE_SIZE) / Math.max(width, height)));
    const wctx = whole.getContext("2d");

    const times: number[] = [];
    for (let t = start; t < end; t += 1 / OBSERVE_FPS) times.push(t);
    if (!times.length) times.push(start);

    const observations: Observation[] = [];
    let previous: Float32Array | null = null;
    let lastPause = performance.now();
    for await (const wrapped of sink.canvasesAtTimestamps(times)) {
      stop();
      const t = times[observations.length];
      if (!wrapped) {
        // Image non lue : même empreinte que la précédente (pas de faux changement de scène).
        observations.push({ t, faces: [], motion: new Array(GRID_COLS * GRID_ROWS).fill(0), diff: 0, sig: observations.at(-1)?.sig });
        edgeFrames.frames.push(null);
        continue;
      }
      const { canvas } = wrapped;
      wctx?.drawImage(canvas as CanvasImageSource, 0, 0, whole.width, whole.height);
      let faces = facesIn(detector, wctx ? whole : canvas);
      if (zctx) {
        const frame = observations.length;
        const extra: FaceBox[] = [];
        for (const v of viewsToScan(frame, lastSeen, views, faces)) {
          const view = views[v];
          const sw = view.w * canvas.width;
          const sh = view.h * canvas.height;
          zoom.width = Math.round(sw);
          zoom.height = Math.round(sh);
          zctx.drawImage(canvas as CanvasImageSource, view.x * canvas.width, view.y * canvas.height, sw, sh, 0, 0, zoom.width, zoom.height);
          const found = facesIn(detector, zoom).map((f) => fromView(f, view));
          if (found.length) lastSeen[v] = frame;
          extra.push(...found);
        }
        faces = mergeFaces(faces, extra);
      }
      sctx.drawImage(canvas as CanvasImageSource, 0, 0, MOTION_W, MOTION_H);
      const lum = luminance(sctx.getImageData(0, 0, MOTION_W, MOTION_H).data);
      const { motion, diff } = motionBetween(previous, lum);
      previous = lum;
      const { px, sig } = signature(canvas);
      const edgeLum = luminance(px);
      edges.add(edgeLum);
      edgeFrames.frames.push(Uint8Array.from(edgeLum, (v) => Math.round(v * 255)));
      observations.push({ t, faces, motion, diff, detail: detailOf(lum), sig });
      onProgress?.((observations.length / times.length) * 0.97);
      if (performance.now() - lastPause > 50) {
        await new Promise((r) => setTimeout(r, 0));
        lastPause = performance.now();
      }
    }

    // Instant exact de chaque changement de scène : relecture image par image entre la dernière
    // image de l'ancienne scène et la première de la nouvelle (plus large pour un fondu). La
    // coupure est la première image plus proche de la nouvelle scène que de l'ancienne.
    const windows = findCuts(observations).map((cut) => {
      const o = observations;
      const { from, to } = refineWindow(o, cut);
      const fine: number[] = [];
      for (let x = o[from].t + REFINE_STEP; x < o[to].t - 1e-6; x += REFINE_STEP) fine.push(x);
      return { i: cut.index, change: cut.change, cells: cut.cells, before: o[from].sig, after: o[to].sig, fine, found: null as number | null };
    });
    const all = windows.flatMap((w, k) => w.fine.map((time) => ({ time, k }))).sort((a, b) => a.time - b.time);
    if (all.length) {
      let n = 0;
      for await (const wrapped of sink.canvasesAtTimestamps(all.map((x) => x.time))) {
        stop();
        const w = windows[all[n++].k];
        if (!wrapped || w.found !== null || !w.before || !w.after) continue;
        const { sig } = signature(wrapped.canvas);
        if (inNewScene(sig, w.before, w.after, w.cells)) w.found = wrapped.timestamp;
      }
    }
    const cuts: FoundCut[] = windows.map((w) => ({ index: w.i, change: w.change, t: w.found ?? observations[w.i].t }));
    onProgress?.(1);
    return { observations, edges: edges.result(), edgeFrames, cuts, width, height, seconds: (performance.now() - startedAt) / 1000 };
  } finally {
    input.dispose();
  }
}
