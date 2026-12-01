/**
 * Bords de la webcam vérifiés par l'IA (analyse approfondie, 29 novembre 2026).
 *
 * Le repérage sur l'appareil (analyze.ts, findWebcam) peut se tromper de bord : un décor de jeu
 * immobile à côté de la webcam ressemble à l'intérieur de la webcam, et la zone déborde sur le jeu.
 * Avec l'accord pour l'envoi des images (préférence visualAnalysis), UNE image du live où le
 * streamer est dans sa webcam part à la fonction serveur « vision » (Gemini), avec la zone trouvée
 * ici comme indice. La réponse est contrôlée (taille, format, visage du streamer dedans), puis
 * chaque côté est calé sur le bord net mesuré ici (snapWebcam). Gardé pour la vidéo : un seul
 * envoi, quel que soit le nombre de clips. Sans accord, hors offre ou en cas de panne : la zone
 * trouvée sur l'appareil, comme avant.
 */
import type { Rect } from "../edit-plan";
import { aiConfigured, functionHeaders, functionUrl } from "../ai/config";
import { readPreferences } from "../preferences";
import { loadValue, saveValue } from "../storage/transcripts";
import { ANALYSIS, camZone, snapWebcam, type EdgeMap, type Traits } from "./analyze";

const TIMEOUT_MS = 30_000;

/** Réponse de Gemini [ymin, xmin, ymax, xmax] (millièmes) → cadre en fractions ; null si illisible. */
export function boxToRect(box: unknown): Rect | null {
  if (!Array.isArray(box) || box.length !== 4 || !box.every((v) => Number.isFinite(v))) return null;
  const [y0, x0, y1, x1] = box.map((v) => Math.min(1000, Math.max(0, Number(v))) / 1000);
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

export const rectToBox = (r: Rect): number[] =>
  [r.y, r.x, r.y + r.h, r.x + r.w].map((v) => Math.round(Math.min(1, Math.max(0, v)) * 1000));

/**
 * Cadre crédible pour la webcam ? Taille et format d'une incrustation (comme findWebcam), et le
 * visage du streamer dedans, entier en hauteur.
 */
export function plausibleWebcam(r: Rect, face: { cx: number; cy: number; h: number }, srcW: number, srcH: number): boolean {
  const ratio = (r.w * srcW) / (r.h * srcH);
  return (
    r.w > 0 &&
    r.h > 0 &&
    r.w <= ANALYSIS.camMaxSize &&
    r.h <= ANALYSIS.camMaxSize &&
    ratio >= 0.5 &&
    ratio <= 2.4 &&
    face.cx >= r.x &&
    face.cx <= r.x + r.w &&
    face.cy >= r.y &&
    face.cy <= r.y + r.h &&
    face.h <= r.h
  );
}

/** Instant et visage du streamer bien visible dans la webcam repérée (milieu de ces instants). */
export function webcamMoment(traits: Traits): { t: number; face: { cx: number; cy: number; h: number } } | null {
  const cam = traits.cam;
  if (!cam) return null;
  const zone = camZone(cam);
  const seen = traits.moments.filter(
    (m) => m.subject && !m.subjectHeld && (m.scene ?? "overlay") === "overlay" && m.subject.cx >= zone.x && m.subject.cx <= zone.x + zone.w && m.subject.cy >= zone.y && m.subject.cy <= zone.y + zone.h,
  );
  const m = seen[Math.floor(seen.length / 2)];
  return m?.subject ? { t: m.t, face: m.subject } : null;
}

/** Refus du serveur (hors offre, non connecté) : plus de demande pendant cette visite. */
let refused = false;

/** Envoi d'images accepté (bouton « Réflexion » › Analyse approfondie) ; le serveur vérifie l'offre. */
export const webcamAIWanted = () => aiConfigured && !refused && readPreferences().visualAnalysis === "on";

/** Appel à la fonction serveur « vision » (demande « webcam ») : cadre de l'IA, ou null (pas de webcam). */
async function requestWebcamBox(frame: string, hint: Rect, signal?: AbortSignal): Promise<Rect | null> {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const res = await fetch(functionUrl("vision"), {
    method: "POST",
    headers: { ...(await functionHeaders()), "Content-Type": "application/json" },
    body: JSON.stringify({ kind: "webcam", frame, hint: rectToBox(hint) }),
    signal: signal && "any" in AbortSignal ? AbortSignal.any([signal, timeout]) : (signal ?? timeout),
  });
  if (res.status === 401 || res.status === 403) refused = true;
  if (!res.ok) throw new Error(`vision webcam ${res.status}`);
  const data = (await res.json()) as { found?: unknown; box?: unknown };
  return data.found === true ? boxToRect(data.box) : null;
}

/**
 * Webcam de référence vérifiée par l'IA, calée sur les bords mesurés ; null : garder celle trouvée
 * sur l'appareil (pas d'accord, pas de visage, réponse écartée, panne). `request` : pour les tests.
 */
export async function verifyWebcam(
  file: File,
  traits: Traits,
  edges: EdgeMap | undefined,
  options: { signal?: AbortSignal; request?: (frame: string, hint: Rect, signal?: AbortSignal) => Promise<Rect | null>; frameAt?: (t: number) => Promise<string | null> } = {},
): Promise<Rect | null> {
  const cam = traits.cam;
  const moment = webcamMoment(traits);
  if (!cam || !moment || (!options.request && !webcamAIWanted())) return null;
  const { srcW, srcH } = traits;
  const key = `webcam-ai|v1|${file.name}|${file.size}|${rectToBox(cam).join(",")}`;
  const saved = await loadValue<{ box: Rect | null }>(key);
  let ai = saved ? saved.box : undefined;
  if (ai === undefined) {
    try {
      const frame = await (options.frameAt ?? ((t) => frameOf(file, t, options.signal)))(moment.t);
      if (!frame) return null;
      ai = await (options.request ?? requestWebcamBox)(frame, cam, options.signal);
    } catch (e) {
      if (options.signal?.aborted) throw e;
      console.warn("Webcam : vérification par l'IA impossible", e);
      return null;
    }
    void saveValue(key, { box: ai });
  }
  if (!ai || !plausibleWebcam(ai, moment.face, srcW, srcH)) return null;
  const snapped = snapWebcam(ai, edges, srcW, srcH);
  return plausibleWebcam(snapped, moment.face, srcW, srcH) ? snapped : null;
}

/** Image de l'instant t, réduite et compressée comme celles de l'analyse visuelle. */
async function frameOf(file: File, t: number, signal?: AbortSignal): Promise<string | null> {
  const { extractVisualFrames } = await import("../video/visual-frames");
  const r = await extractVisualFrames(file, [{ id: "w", start: t, end: t + 0.1, times: [t], text: "", signals: "" }], { signal });
  return r.candidates[0]?.frames[0]?.data ?? null;
}
