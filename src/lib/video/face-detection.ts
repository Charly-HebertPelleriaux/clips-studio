/**
 * Repérage des visages dans un extrait, entièrement dans le navigateur (MediaPipe, gratuit) :
 * la vidéo ne quitte pas l'appareil.
 *
 * Les fichiers de MediaPipe sont servis par le site lui-même (dossier public/mediapipe),
 * jamais chargés depuis un serveur extérieur.
 */
import type { FaceBox, FaceSample } from "@/lib/ai/faces";
import { t } from "../../i18n";
import { yieldToMain } from "../async";

/** Modèle « longue portée » : repère aussi les visages éloignés (plans larges). */
export const FACE_MODEL = "blaze_face_full_range";
export const WASM_PATH = "/mediapipe/wasm";
export const MODEL_PATH = `/mediapipe/models/${FACE_MODEL}.tflite`;
/** Images analysées par seconde de vidéo. */
export const FACE_SAMPLES_PER_SECOND = 2;
/** Taille des images analysées (le modèle travaille de toute façon en petit). */
const ANALYSIS_SIZE = 640;

export class FaceDetectionError extends Error {}

export type Detector = {
  detect(image: unknown): {
    detections: { boundingBox?: { originX: number; originY: number; width: number; height: number }; categories: { score: number }[] }[];
  };
};

let detector: Promise<Detector> | null = null;

/** Visages repérés dans une image, en fractions de sa taille (0 à 1). Commun au cadrage et au montage. */
export function facesIn(detector: Detector, canvas: { width: number; height: number }): FaceBox[] {
  const found: FaceBox[] = [];
  for (const d of detector.detect(canvas).detections) {
    const b = d.boundingBox;
    if (!b) continue;
    found.push({
      cx: (b.originX + b.width / 2) / canvas.width,
      cy: (b.originY + b.height / 2) / canvas.height,
      w: b.width / canvas.width,
      h: b.height / canvas.height,
      score: d.categories[0]?.score ?? 0,
    });
  }
  return found;
}

/**
 * MediaPipe écrit un message d'information (« INFO: Created TensorFlow Lite XNNPACK delegate
 * for CPU ») dans console.error lors du premier repérage, et Next.js l'affiche comme une erreur
 * en développement. MediaPipe garde la fonction console.error qu'il trouve en se chargeant :
 * on lui confie, pendant le chargement, une version qui écarte ces seuls messages « INFO: ».
 */
let quieting = 0;
let original = console.error;
const filtered = (...args: unknown[]) => {
  if (typeof args[0] === "string" && args[0].startsWith("INFO:")) return;
  original(...args);
};

// Compteur : deux chargements simultanés (visages + réactions) ne doivent pas laisser le filtre en place.
export function quietInfo<T>(load: () => Promise<T>): Promise<T> {
  if (quieting++ === 0) {
    original = console.error;
    console.error = filtered;
  }
  return load().finally(() => {
    if (--quieting === 0) console.error = original;
  });
}

/** Charge MediaPipe une seule fois (environ 10 Mo la première fois, puis en cache). */
export function loadDetector(): Promise<Detector> {
  detector ??= quietInfo(async () => {
    const { FilesetResolver, FaceDetector } = await import("@mediapipe/tasks-vision");
    const fileset = await FilesetResolver.forVisionTasks(WASM_PATH);
    const ready = (await FaceDetector.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL_PATH, delegate: "CPU" },
      runningMode: "IMAGE",
      minDetectionConfidence: 0.5,
    })) as unknown as Detector;
    // Premier repérage sur une image vide : le message d'information sort maintenant.
    try {
      if (typeof document !== "undefined")
        ready.detect(Object.assign(document.createElement("canvas"), { width: 16, height: 16 }));
    } catch {
      // Sans importance : le vrai repérage signalera un éventuel problème.
    }
    return ready;
  }).catch((e) => {
    detector = null;
    console.error(e);
    throw new FaceDetectionError(
      t.errors.faceTool,
    );
  });
  return detector;
}

export interface FaceDetectionProgress {
  step: "loading" | "analysis";
  /** 0 à 1. */
  progress: number;
}

export interface FaceDetectionResult {
  samples: FaceSample[];
  /** Dimensions affichées de la vidéo (rotation comprise). */
  width: number;
  height: number;
  seconds: number;
}

/** Repère les visages entre `start` et `end` (secondes depuis le début de la vidéo). */
export async function detectFaces(
  file: File,
  start: number,
  end: number,
  options: { signal?: AbortSignal; onProgress?: (p: FaceDetectionProgress) => void } = {},
): Promise<FaceDetectionResult> {
  const { signal, onProgress } = options;
  const startedAt = performance.now();
  const stopIfAborted = () => {
    if (signal?.aborted) throw new DOMException("Analyse annulée", "AbortError");
  };

  onProgress?.({ step: "loading", progress: 0 });
  const [faces, m] = await Promise.all([loadDetector(), import("mediabunny")]);
  stopIfAborted();

  const input = new m.Input({ formats: m.ALL_FORMATS, source: new m.BlobSource(file) });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new FaceDetectionError(t.errors.noVideoTrack);
    const [width, height] = await Promise.all([track.getDisplayWidth(), track.getDisplayHeight()]);
    const scale = Math.min(1, ANALYSIS_SIZE / Math.max(width, height));
    const sink = new m.CanvasSink(track, {
      width: Math.max(2, Math.round(width * scale)),
      height: Math.max(2, Math.round(height * scale)),
      fit: "fill",
    });

    const times: number[] = [];
    for (let t = start; t < end; t += 1 / FACE_SAMPLES_PER_SECOND) times.push(t);
    if (times.length === 0) times.push(start);

    const samples: FaceSample[] = [];
    let lastPause = performance.now();
    for await (const wrapped of sink.canvasesAtTimestamps(times)) {
      stopIfAborted();
      const t = times[samples.length];
      if (!wrapped) {
        samples.push({ t, faces: [] });
        continue;
      }
      samples.push({ t, faces: facesIn(faces, wrapped.canvas) });
      onProgress?.({ step: "analysis", progress: samples.length / times.length });
      // Laisse l'interface respirer (affichage de la progression, bouton Annuler).
      if (performance.now() - lastPause > 50) {
        await yieldToMain();
        lastPause = performance.now();
      }
    }
    return { samples, width, height, seconds: (performance.now() - startedAt) / 1000 };
  } finally {
    input.dispose();
  }
}
