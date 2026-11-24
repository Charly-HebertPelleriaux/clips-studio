/**
 * Lecture de l'extrait pour le montage automatique, en UN passage de décodage :
 * - TOUTES les images, chacune à son instant de présentation réel (PTS : juste même si la
 *   fréquence d'images varie), réduites à 160 × 90 : caractéristiques du diviseur de scènes
 *   (moteur 1 des plans, shots.ts ; moteur 2 des scènes, narrative.ts). Aucune image sautée :
 *   chaque coupure est trouvée à l'image près, sans relecture.
 * - 3 images par seconde : visages (MediaPipe, dans le navigateur), mouvement par zone, contours
 *   stables (bords d'une webcam incrustée), pour le cadrage de chaque scène (analyze.ts, decide.ts).
 * Visages en deux passes : l'image entière, puis des vues agrandies des bords de l'image, là où
 * se trouvent les webcams (MediaPipe réduit chaque image à 192 × 192 pixels : sur l'image entière,
 * le visage d'une petite webcam n'y mesure que 4 à 8 pixels et passe inaperçu).
 * Personne qui parle (moteur 18) : quand au moins deux visages nets sont à l'image, l'ouverture de
 * la bouche de chacun (quatre au plus) est lue par MediaPipe Face Landmarker (FaceBox.mouth) ; le
 * montage compare ensuite qui remue les lèvres pendant que la voix est entendue (people.ts).
 * Rien n'est envoyé : la vidéo ne quitte pas l'ordinateur.
 */
import type { FaceBox } from "../ai/faces";
import type { Rect } from "../edit-plan";
import { FaceDetectionError, facesIn, loadDetector } from "../video/face-detection";
import { GRID_COLS, GRID_ROWS, type EdgeMap, type Observation } from "./analyze";
import { EdgeAccumulator, type EdgeFrames } from "./edges";
import { signatureOf } from "./scenes";
import { FEATURE_H, FEATURE_W, frameFeatures, type FrameFeatures } from "./shots";
import { t } from "../../i18n";
import { yieldToMain } from "../async";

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
/** Bouches lues : visages d'au moins cette hauteur (fraction de l'image) et assez sûrs, quatre au plus. */
const MOUTH_FACE = { h: 0.06, score: 0.6, max: 4 };
/** Largeur de l'image des contours stables (bords de webcam : précision d'environ 0,6 %). */
const EDGE_W = 160;

export interface ObserveResult {
  observations: Observation[];
  /** Contours stables de l'extrait (null si aucune image lue). */
  edges: EdgeMap | null;
  /** Luminance de chaque image lue, pour les contours d'une seule scène. */
  edgeFrames: EdgeFrames;
  /** Caractéristiques de TOUTES les images de l'extrait (diviseur de scènes). */
  frames: FrameFeatures[];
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
  const [detector, m, mouth] = await Promise.all([
    loadDetector(),
    import("mediabunny"),
    // Lecteur des bouches : facultatif (sans lui, le montage se fait sans repérer qui parle).
    import("../video/reaction-detection").then((r) => r.loadMouthReader()).catch(() => null),
  ]);
  stop();

  const input = new m.Input({ formats: m.ALL_FORMATS, source: new m.BlobSource(file) });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new FaceDetectionError(t.errors.noVideoTrack);
    const [width, height] = await Promise.all([track.getDisplayWidth(), track.getDisplayHeight()]);
    const scale = Math.min(1, READ_SIZE / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(2, Math.round(width * scale));
    canvas.height = Math.max(2, Math.round(height * scale));
    const cctx = canvas.getContext("2d");
    // Image réduite 160 × 90 de chaque image (diviseur de scènes) : réduction de qualité, sans
    // crénelage (sinon le moindre détail scintille d'une image à l'autre).
    const feat = document.createElement("canvas");
    feat.width = FEATURE_W;
    feat.height = FEATURE_H;
    const fctx = feat.getContext("2d", { willReadFrequently: true });
    const small = document.createElement("canvas");
    small.width = MOTION_W;
    small.height = MOTION_H;
    const sctx = small.getContext("2d", { willReadFrequently: true });
    const edgeH = Math.max(8, Math.round((EDGE_W * height) / width));
    const big = document.createElement("canvas");
    big.width = EDGE_W;
    big.height = edgeH;
    const bctx = big.getContext("2d", { willReadFrequently: true });
    if (!sctx || !bctx || !fctx || !cctx) throw new FaceDetectionError(t.errors.canvasRefused);
    fctx.imageSmoothingEnabled = true;
    fctx.imageSmoothingQuality = "high";
    const edges = new EdgeAccumulator(EDGE_W, edgeH);
    const edgeFrames: EdgeFrames = { w: EDGE_W, h: edgeH, frames: [] };
    // Empreinte d'une image (couleurs par zone, répartition des couleurs) lue en 160 px de large.
    const signature = (source: CanvasImageSource) => {
      bctx.drawImage(source, 0, 0, EDGE_W, edgeH);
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
    for (let x = start; x < end; x += 1 / OBSERVE_FPS) times.push(x);
    if (!times.length) times.push(start);

    const observations: Observation[] = [];
    const frames: FrameFeatures[] = [];
    let previous: Float32Array | null = null;

    // Observation (3 images/s) : visages, mouvement, contours, à partir de l'image en grand.
    const observe = (at: number) => {
      wctx?.drawImage(canvas, 0, 0, whole.width, whole.height);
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
          zctx.drawImage(canvas, view.x * canvas.width, view.y * canvas.height, sw, sh, 0, 0, zoom.width, zoom.height);
          const found = facesIn(detector, zoom).map((f) => fromView(f, view));
          if (found.length) lastSeen[v] = frame;
          extra.push(...found);
        }
        faces = mergeFaces(faces, extra);
      }
      // Plusieurs personnes à l'image : ouverture de la bouche de chacune (qui parle ?).
      if (mouth) {
        const big = faces
          .filter((f) => f.h >= MOUTH_FACE.h && f.score >= MOUTH_FACE.score)
          .sort((a, b) => b.h - a.h)
          .slice(0, MOUTH_FACE.max);
        if (big.length >= 2)
          for (const f of big) {
            const v = mouth(canvas, f);
            if (v !== null) f.mouth = v;
          }
      }
      sctx.drawImage(canvas, 0, 0, MOTION_W, MOTION_H);
      const lum = luminance(sctx.getImageData(0, 0, MOTION_W, MOTION_H).data);
      const { motion, diff } = motionBetween(previous, lum);
      previous = lum;
      const { px, sig } = signature(canvas);
      const edgeLum = luminance(px);
      edges.add(edgeLum);
      edgeFrames.frames.push(Uint8Array.from(edgeLum, (v) => Math.round(v * 255)));
      observations.push({ t: at, faces, motion, diff, detail: detailOf(lum), sig });
    };

    let lastPause = performance.now();
    let next = 0;
    const span = Math.max(1e-3, end - start);
    for await (const sample of new m.VideoSampleSink(track).samples(start, end)) {
      try {
        stop();
        const ts = sample.timestamp;
        // Toutes les images : caractéristiques du diviseur de scènes, à leur instant réel.
        sample.draw(fctx, 0, 0, FEATURE_W, FEATURE_H);
        frames.push(frameFeatures(fctx.getImageData(0, 0, FEATURE_W, FEATURE_H).data, ts));
        // Instants d'observation couverts par cette image (celle affichée à cet instant).
        if (next < times.length && times[next] < ts + Math.max(sample.duration, 1e-3) - 1e-6) {
          sample.draw(cctx, 0, 0, canvas.width, canvas.height);
          while (next < times.length && times[next] < ts + Math.max(sample.duration, 1e-3) - 1e-6) observe(times[next++]);
        }
      } finally {
        sample.close();
      }
      onProgress?.(Math.min(0.97, ((frames[frames.length - 1]?.t ?? start) - start) / span));
      if (performance.now() - lastPause > 50) {
        await yieldToMain();
        lastPause = performance.now();
      }
    }
    // Instants sans image (fin de fichier) : même image que la précédente (pas de faux changement).
    while (next < times.length) {
      const last = observations.at(-1);
      observations.push({ t: times[next++], faces: [], motion: new Array(GRID_COLS * GRID_ROWS).fill(0), diff: 0, sig: last?.sig });
      edgeFrames.frames.push(null);
    }
    onProgress?.(1);
    return { observations, edges: edges.result(), edgeFrames, frames, width, height, seconds: (performance.now() - startedAt) / 1000 };
  } finally {
    input.dispose();
  }
}
