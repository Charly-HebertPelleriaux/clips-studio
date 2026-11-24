/**
 * Repérage des réactions visibles (sourire, surprise, bouche ouverte…) dans le navigateur, avec
 * MediaPipe (gratuit) : la vidéo ne quitte pas l'ordinateur, et rien n'est envoyé à un service.
 *
 * Seulement aux instants choisis par `planReactionSamples` (lib/ai/reactions.ts) : quelques images
 * par passage candidat, plafonnées pour toute la vidéo, et 30 s de travail au plus.
 *
 * Pour chaque image, une seule lecture :
 * 1. visages repérés par l'outil existant (BlazeFace « longue portée », lib/video/face-detection.ts),
 *    avec, pour les webcams incrustées, les vues agrandies des bords du montage (lib/montage/observe.ts) ;
 * 2. chaque visage (deux au plus, les plus grands), agrandi, est confié à MediaPipe Face Landmarker,
 *    qui donne ses coefficients d'expression ; on n'en garde que 6 indices (pas de repères du
 *    visage, pas d'image, rien qui permette de reconnaître quelqu'un) ;
 * 3. changement de l'image depuis l'image précédente (mouvement), sauf changement de plan
 *    (empreinte des images du diviseur de scènes, lib/montage/scenes.ts).
 * Une image sans visage n'est pas confiée au second modèle. Sans aucun visage dans les 40 premières
 * images (jeu sans webcam…), on s'arrête : le mouvement seul ne justifie pas de continuer.
 *
 * Le résultat est gardé avec la transcription (state/transcript.tsx) : jamais recalculé.
 */
import type { FaceBox } from "../ai/faces";
import {
  expressionIndices,
  REACTION_SETTINGS,
  type FaceReading,
  type ReactionFrame,
  type ReactionPlan,
  type ReactionStats,
  type ReactionTrack,
} from "../ai/reactions";
import { borderViews, fromView, mergeFaces, viewsToScan } from "../montage/observe";
import { signatureDistance, signatureOf } from "../montage/scenes";
import { t } from "../../i18n";
import { yieldToMain } from "../async";
import { facesIn, loadDetector, MODEL_PATH as FACE_MODEL_PATH, quietInfo, WASM_PATH } from "./face-detection";

/** Modèle d'expressions de MediaPipe (détection + repères + coefficients d'expression, ≈ 3,6 Mo). */
export const LANDMARKER_MODEL = "/mediapipe/models/face_landmarker.task";
/** Taille des images lues (plus grand côté) : un visage de webcam incrustée y reste lisible. */
const READ_SIZE = 854;
/** Côté de l'image agrandie d'un visage confiée au modèle d'expressions (sa taille de travail). */
const CROP = 256;
/** Marge autour du visage dans l'image agrandie (le modèle attend un visage entier, front et menton). */
const CROP_MARGIN = 2.2;
/** Image réduite pour le mouvement et les changements de plan (taille du diviseur de scènes). */
const SIG_W = 160;
const SIG_H = 90;
const MAX_FACES = 2;
/** Confiance minimale d'un visage repéré (comme le cadrage automatique). */
const MIN_SCORE = 0.6;
/** Temps de travail maximal (ms) : au-delà, les passages restants ne sont pas examinés. */
const MAX_MS = 30_000;
/** Images sans aucun visage après lesquelles on abandonne. */
const NO_FACE_STOP = 40;
/** Écart d'empreinte entre deux images proches qui signe un changement de plan. */
const CUT_DISTANCE = 0.25;

export class ReactionDetectionError extends Error {}

type Landmarker = {
  detect(image: unknown): { faceBlendshapes?: { categories: { categoryName: string; score: number }[] }[] };
};

let landmarker: Promise<Landmarker> | null = null;
let filesCheck: Promise<boolean> | null = null;

/** Les fichiers nécessaires sont-ils servis par le site ? (sinon : repérage simplement ignoré) */
export function reactionFilesPresent(): Promise<boolean> {
  if (typeof document === "undefined" || typeof fetch !== "function") return Promise.resolve(false);
  filesCheck ??= Promise.all(
    [LANDMARKER_MODEL, FACE_MODEL_PATH, `${WASM_PATH}/vision_wasm_internal.wasm`].map((url) =>
      fetch(url, { method: "HEAD" }).then((r) => r.ok, () => false),
    ),
  ).then((all) => {
    const ok = all.every(Boolean);
    if (!ok) console.warn("Réactions visibles : fichiers absents (lancez scripts/installer-reactions.sh). Analyse sans elles.");
    return ok;
  });
  return filesCheck;
}

/** Réessayer (page Diagnostic, après une installation). */
export function resetReactionFiles(): void {
  filesCheck = null;
}

/** Charge le modèle d'expressions une seule fois (puis en cache). */
function loadLandmarker(): Promise<Landmarker> {
  landmarker ??= quietInfo(async () => {
    const { FilesetResolver, FaceLandmarker } = await import("@mediapipe/tasks-vision");
    const fileset = await FilesetResolver.forVisionTasks(WASM_PATH);
    const ready = (await FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: LANDMARKER_MODEL, delegate: "CPU" },
      runningMode: "IMAGE",
      numFaces: 1,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: false,
      minFaceDetectionConfidence: 0.4,
      minFacePresenceConfidence: 0.5,
    })) as unknown as Landmarker;
    // Premier calcul sur une image vide : le message d'information de MediaPipe sort maintenant.
    try {
      ready.detect(Object.assign(document.createElement("canvas"), { width: 16, height: 16 }));
    } catch {
      // Sans importance.
    }
    return ready;
  }).catch((e) => {
    landmarker = null;
    console.error(e);
    throw new ReactionDetectionError(t.errors.reactionTool);
  });
  return landmarker;
}

const round = (v: number, d = 3) => Math.round(v * 10 ** d) / 10 ** d;

/** Lit l'ouverture de la bouche d'un visage d'une image (0 à 1), ou null si le modèle ne le lit pas. */
export type MouthReader = (image: HTMLCanvasElement | OffscreenCanvas, face: FaceBox) => number | null;

/**
 * Lecteur de l'ouverture de la bouche (montage : personne qui parle), avec le même modèle que les
 * réactions. null si les fichiers du modèle ne sont pas servis ou s'il ne se charge pas : le montage
 * se fait alors sans (comme avant). Seuls deux coefficients sont lus (mâchoire, lèvre inférieure) :
 * rien qui permette de reconnaître quelqu'un.
 */
export async function loadMouthReader(): Promise<MouthReader | null> {
  if (!(await reactionFilesPresent())) return null;
  let marks: Landmarker;
  try {
    marks = await loadLandmarker();
  } catch {
    return null;
  }
  const crop = document.createElement("canvas");
  crop.width = CROP;
  crop.height = CROP;
  const cctx = crop.getContext("2d");
  if (!cctx) return null;
  cctx.imageSmoothingQuality = "high";
  return (image, f) => {
    const cw = image.width;
    const ch = image.height;
    const side = Math.min(cw, ch, Math.max(f.w * cw, f.h * ch) * CROP_MARGIN);
    const sx = Math.min(Math.max(0, f.cx * cw - side / 2), cw - side);
    const sy = Math.min(Math.max(0, f.cy * ch - side / 2), ch - side);
    cctx.clearRect(0, 0, CROP, CROP);
    cctx.drawImage(image as CanvasImageSource, sx, sy, side, side, 0, 0, CROP, CROP);
    const shapes = marks.detect(crop).faceBlendshapes?.[0]?.categories;
    if (!shapes?.length) return null;
    const score = (name: string) => shapes.find((c) => c.categoryName === name)?.score ?? 0;
    const lower = (score("mouthLowerDownLeft") + score("mouthLowerDownRight")) / 2;
    return round(Math.min(1, 0.6 * score("jawOpen") + 0.4 * lower));
  };
}

/** Luminance moyenne de chaque pixel (0 à 1). */
function luma(px: Uint8ClampedArray): Float32Array {
  const out = new Float32Array(px.length / 4);
  for (let i = 0; i < out.length; i++) out[i] = (0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]) / 255;
  return out;
}

function meanDiff(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s / Math.max(1, a.length);
}

export interface ReactionProgress {
  step: "loading" | "analysis";
  /** 0 à 1. */
  progress: number;
}

/** Repère les réactions visibles aux instants prévus par `plan`. */
export async function detectReactions(
  file: File,
  plan: ReactionPlan,
  options: { signal?: AbortSignal; onProgress?: (p: ReactionProgress) => void; maxMs?: number } = {},
): Promise<ReactionTrack> {
  const { signal, onProgress } = options;
  const maxMs = options.maxMs ?? MAX_MS;
  const startedAt = performance.now();
  const stop = () => {
    if (signal?.aborted) throw new DOMException("Analyse annulée", "AbortError");
  };
  onProgress?.({ step: "loading", progress: 0 });
  const [detector, marks, m] = await Promise.all([loadDetector(), loadLandmarker(), import("mediabunny")]);
  const loadMs = Math.round(performance.now() - startedAt);
  stop();

  const input = new m.Input({ formats: m.ALL_FORMATS, source: new m.BlobSource(file) });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new ReactionDetectionError(t.errors.noVideoTrack);
    const [width, height] = await Promise.all([track.getDisplayWidth(), track.getDisplayHeight()]);
    const scale = Math.min(1, READ_SIZE / Math.max(width, height));
    const sink = new m.CanvasSink(track, {
      width: Math.max(2, Math.round(width * scale)),
      height: Math.max(2, Math.round(height * scale)),
      fit: "fill",
    });
    const crop = document.createElement("canvas");
    crop.width = CROP;
    crop.height = CROP;
    const cctx = crop.getContext("2d");
    const small = document.createElement("canvas");
    small.width = SIG_W;
    small.height = SIG_H;
    const sctx = small.getContext("2d", { willReadFrequently: true });
    const zoom = document.createElement("canvas");
    const zctx = zoom.getContext("2d");
    if (!cctx || !sctx || !zctx) throw new ReactionDetectionError(t.errors.canvasRefused);
    cctx.imageSmoothingQuality = "high";
    // Webcam incrustée : vues agrandies des bords, comme le montage (aucune pour une vidéo verticale).
    const views = borderViews(width, height);
    const lastSeen = views.map(() => -Infinity);

    const frames: ReactionFrame[] = [];
    const windows: [number, number][] = [];
    const stats: ReactionStats = { loadMs, totalMs: 0, frames: 0, faceFrames: 0, landmarks: 0 };
    let lastPause = performance.now();

    outer: for (const w of plan.windows) {
      let prev: { t: number; sig: Float32Array; lum: Float32Array } | null = null;
      let k = 0;
      for await (const wrapped of sink.canvasesAtTimestamps(w.times)) {
        stop();
        const time = w.times[k++];
        if (!wrapped) {
          prev = null;
          continue;
        }
        const canvas = wrapped.canvas as HTMLCanvasElement | OffscreenCanvas;
        const cw = canvas.width;
        const ch = canvas.height;

        // 1. Visages : image entière, puis bords agrandis si nécessaire (outil de repérage existant).
        let found: FaceBox[] = facesIn(detector, canvas);
        if (views.length) {
          const extra: FaceBox[] = [];
          for (const v of viewsToScan(stats.frames, lastSeen, views, found)) {
            const view = views[v];
            const sw = view.w * cw;
            const sh = view.h * ch;
            zoom.width = Math.round(sw);
            zoom.height = Math.round(sh);
            zctx.drawImage(canvas, view.x * cw, view.y * ch, sw, sh, 0, 0, zoom.width, zoom.height);
            const inView = facesIn(detector, zoom).map((f) => fromView(f, view));
            if (inView.length) lastSeen[v] = stats.frames;
            extra.push(...inView);
          }
          found = mergeFaces(found, extra);
        }
        const usable = found
          .filter((f) => f.score >= MIN_SCORE && f.h >= REACTION_SETTINGS.minFace)
          .sort((a, b) => b.w * b.h - a.w * a.h)
          .slice(0, MAX_FACES);

        // 2. Expression de chaque visage, sur une image agrandie autour de lui.
        const faces: FaceReading[] = [];
        for (const f of usable) {
          const side = Math.min(cw, ch, Math.max(f.w * cw, f.h * ch) * CROP_MARGIN);
          const sx = Math.min(Math.max(0, f.cx * cw - side / 2), cw - side);
          const sy = Math.min(Math.max(0, f.cy * ch - side / 2), ch - side);
          cctx.clearRect(0, 0, CROP, CROP);
          cctx.drawImage(canvas, sx, sy, side, side, 0, 0, CROP, CROP);
          stats.landmarks++;
          const shapes = marks.detect(crop).faceBlendshapes?.[0]?.categories;
          if (!shapes?.length) continue;
          const scores: Record<string, number> = {};
          for (const c of shapes) scores[c.categoryName] = c.score;
          faces.push({ x: round(f.cx), y: round(f.cy), h: round(f.h), e: expressionIndices(scores) });
        }

        // 3. Mouvement depuis l'image précédente du passage (si elle est proche), hors changement de plan.
        sctx.drawImage(canvas, 0, 0, SIG_W, SIG_H);
        const px = sctx.getImageData(0, 0, SIG_W, SIG_H).data;
        const sig = signatureOf(px, SIG_W, SIG_H);
        const lum = luma(px);
        const frame: ReactionFrame = { t: time, faces };
        if (prev && time - prev.t <= REACTION_SETTINGS.pairGap) {
          if (signatureDistance(prev.sig, sig) >= CUT_DISTANCE) frame.cut = true;
          else frame.motion = round(meanDiff(prev.lum, lum) * 100, 1);
        }
        prev = { t: time, sig, lum };
        frames.push(frame);
        stats.frames++;
        if (faces.length) stats.faceFrames++;
        onProgress?.({ step: "analysis", progress: Math.min(1, stats.frames / Math.max(1, plan.total)) });

        if (stats.frames >= NO_FACE_STOP && stats.faceFrames === 0) {
          stats.stopped = "no-face";
          break outer;
        }
        if (performance.now() - startedAt > maxMs) {
          stats.stopped = "time";
          break outer;
        }
        if (performance.now() - lastPause > 50) {
          await yieldToMain();
          lastPause = performance.now();
        }
      }
      // Passage examiné jusqu'au bout : on sait ce qui s'y voit (ou ne s'y voit pas).
      windows.push([round(w.start, 2), round(w.end, 2)]);
    }
    stats.totalMs = Math.round(performance.now() - startedAt);
    onProgress?.({ step: "analysis", progress: 1 });
    return { version: 1, model: "face_landmarker", windows, frames, stats };
  } finally {
    input.dispose();
  }
}
