/**
 * Analyse du contenu d'un extrait, à partir d'observations d'images (visages, mouvement, coupes)
 * et du volume de la voix. Calcul pur (tests/montage.test.ts) : la lecture de la vidéo est
 * dans ./observe.ts.
 *
 * Ce qui est MESURÉ : position et taille des visages, mouvement par zone, changements de plan,
 * pics de voix. Ce qui est DÉDUIT (règles explicites, réglables) : nature de la vidéo, webcam
 * incrustée, sujet principal, intensité des réactions.
 */
import { followSubject, type FaceBox } from "../ai/faces";
import type { ContentKind, Rect } from "../edit-plan";
import type { Loudness } from "../video/loudness";
import { clampRect } from "./geometry";

/** Grille de mesure du mouvement. */
export const GRID_COLS = 8;
export const GRID_ROWS = 6;

/** Ce que l'on voit à un instant (secondes depuis le début de la vidéo source). */
export interface Observation {
  t: number;
  faces: FaceBox[];
  /** Mouvement par case (GRID_COLS × GRID_ROWS, ligne par ligne), 0 à 1. */
  motion: number[];
  /** Différence moyenne avec l'image précédente (0 à 1) : forte = changement de plan. */
  diff: number;
  /**
   * Détails par case (contours, textes, objets), même immobiles (0 à 1) : la « densité
   * d'information » de l'image. Absent des observations simulées : on se fie alors au mouvement.
   */
  detail?: number[];
}

export const ANALYSIS = {
  minFaceScore: 0.6,
  minFaceHeight: 0.04,
  /** Au-delà, la différence entre deux images signe un changement de plan. */
  sceneCutDiff: 0.28,
  /** Webcam incrustée : visage petit, dans un coin, au même endroit la plupart du temps. */
  camMaxFaceHeight: 0.3,
  camCornerX: 0.22,
  camCornerY: 0.1,
  camStableDistance: 0.06,
  camMinShare: 0.5,
  /** Présence plus faible acceptée si les bords de l'incrustation sont nets (webcam confirmée). */
  camMinShareWithEdges: 0.3,
  /** Score de repérage suffisant pour compter le streamer présent (déjà repéré au même endroit). */
  camPresenceScore: 0.5,
  /** Déplacement toléré du streamer dans sa webcam, en hauteurs de visage. */
  camMoveFaces: 0.9,
  /** Visage du streamer non repéré sur une image : on garde le dernier vu jusqu'à cette durée (s). */
  camHoldSeconds: 3,
  /** Hauteur du cadre de la webcam, en hauteurs de visage (tête et épaules). */
  camCropFaces: 2.2,
  /** Recherche des bords de la webcam : jusqu'à cette distance du visage (en hauteurs de visage). */
  camEdgeReach: 1.6,
  /** Un bord de webcam : écart moyen de luminance d'au moins 0,03, et 2,5 fois le niveau ambiant. */
  camEdgeMin: 0.03,
  camEdgeContrast: 2.5,
  /** Marge rentrée depuis les bords trouvés (fraction de la largeur) : cache le liseré. */
  camEdgeInset: 0.008,
  /** Visage « grand » (interview, face caméra). */
  largeFace: 0.14,
  /** Mouvement moyen au-delà duquel l'écran est actif (jeu, défilement). */
  activeMotion: 0.02,
};

export interface Activity {
  /** Centre de l'action (fractions). */
  x: number;
  y: number;
  /** Étendue horizontale de l'action (écart type, fraction de la largeur). */
  spread: number;
  /** Mouvement moyen (0 à 1). */
  energy: number;
}

export interface Moment {
  t: number;
  /** Visages retenus (assez nets et assez grands). */
  faces: FaceBox[];
  /** Sujet principal suivi (ou null). */
  subject: FaceBox | null;
  /** Live : visage du streamer non repéré sur cette image, gardé d'une image voisine (ou supposé). */
  subjectHeld?: boolean;
  activity: Activity;
  /** Changement de plan juste avant cet instant. */
  cut: boolean;
  /** Intensité de réaction estimée (0 à 1) : voix qui monte, visage qui bouge. */
  reaction: number;
  motion: number[];
  detail?: number[];
}

export interface Traits {
  kind: ContentKind;
  srcW: number;
  srcH: number;
  /** Webcam incrustée (live) : zone de la webcam. */
  cam: Rect | null;
  /** Part des instants avec au moins un visage. */
  faceCoverage: number;
  moments: Moment[];
}

const median = (values: number[]) => {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

/** Case de la grille couverte par la zone ? (au moins en partie) */
export function cellsIn(rect: Rect): boolean[] {
  const out: boolean[] = [];
  for (let r = 0; r < GRID_ROWS; r++)
    for (let c = 0; c < GRID_COLS; c++) {
      const cx = (c + 0.5) / GRID_COLS;
      const cy = (r + 0.5) / GRID_ROWS;
      out.push(cx >= rect.x && cx <= rect.x + rect.w && cy >= rect.y && cy <= rect.y + rect.h);
    }
  return out;
}

/** Centre, étendue et énergie du mouvement, en ignorant les cases `skip` (la webcam). */
export function activityOf(motion: number[], skip?: boolean[]): Activity {
  let sum = 0;
  let sx = 0;
  let sy = 0;
  let n = 0;
  motion.forEach((m, i) => {
    if (skip?.[i]) return;
    n++;
    sum += m;
    sx += m * ((i % GRID_COLS) + 0.5) / GRID_COLS;
    sy += m * (Math.floor(i / GRID_COLS) + 0.5) / GRID_ROWS;
  });
  if (sum <= 1e-6) return { x: 0.5, y: 0.5, spread: 0, energy: 0 };
  const x = sx / sum;
  const y = sy / sum;
  let v = 0;
  motion.forEach((m, i) => {
    if (skip?.[i]) return;
    v += m * (((i % GRID_COLS) + 0.5) / GRID_COLS - x) ** 2;
  });
  return { x, y, spread: Math.sqrt(v / sum), energy: sum / Math.max(1, n) };
}

/**
 * Contours stables de l'extrait : écart de luminance entre pixels voisins, en moyenne sur toutes
 * les images analysées, signe compris (puis valeur absolue) : ce qui bouge (jeu, personne)
 * s'annule ; les bords fixes d'une incrustation (webcam) ressortent. `gx` : bord vertical entre
 * la colonne x et x + 1 ; `gy` : bord horizontal entre la ligne y et y + 1.
 */
export interface EdgeMap {
  w: number;
  h: number;
  gx: ArrayLike<number>;
  gy: ArrayLike<number>;
}

const percentile = (values: number[], p: number) => {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round((s.length - 1) * p)))];
};

/**
 * Bord le plus net d'une incrustation entre `from` et `to` (indices de colonnes ou de lignes),
 * mesuré sur la bande [b0, b1] de l'autre axe. Renvoie l'indice (bord entre i et i + 1) ou null
 * si aucun bord ne se détache nettement du reste.
 */
function strongestEdge(e: EdgeMap, vertical: boolean, from: number, to: number, b0: number, b1: number): number | null {
  const lo = Math.max(0, Math.min(from, to));
  const hi = Math.min((vertical ? e.w : e.h) - 2, Math.max(from, to));
  const band0 = Math.max(0, b0);
  const band1 = Math.min((vertical ? e.h : e.w) - 1, b1);
  if (hi < lo || band1 < band0) return null;
  const scores: number[] = [];
  let best = -1;
  let bestScore = 0;
  for (let i = lo; i <= hi; i++) {
    let sum = 0;
    for (let j = band0; j <= band1; j++) sum += vertical ? e.gx[j * e.w + i] : e.gy[i * e.w + j];
    const score = sum / (band1 - band0 + 1);
    scores.push(score);
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  const typical = percentile(scores, 0.5);
  return best >= 0 && bestScore >= ANALYSIS.camEdgeMin && bestScore >= typical * ANALYSIS.camEdgeContrast ? best : null;
}

/**
 * Webcam incrustée : un visage dans un coin, au même endroit pendant au moins la moitié de
 * l'extrait (30 % si les bords de l'incrustation sont nets). Renvoie la zone de la webcam :
 * - avec `edges`, les vrais bords de l'incrustation (lignes droites fixes autour du visage),
 *   légèrement rentrés pour ne pas montrer le liseré ;
 * - sinon (ou si les bords ne ressortent pas), un cadre serré tête et épaules qui couvre
 *   toutes les positions prises par le visage.
 */
export function findWebcam(observations: Observation[], srcW: number, srcH: number, edges?: EdgeMap): Rect | null {
  const a = ANALYSIS;
  const candidates = observations.flatMap((o) =>
    o.faces.filter(
      (f) =>
        f.score >= a.minFaceScore &&
        f.h >= a.minFaceHeight &&
        f.h <= a.camMaxFaceHeight &&
        Math.abs(f.cx - 0.5) > a.camCornerX &&
        Math.abs(f.cy - 0.5) > a.camCornerY,
    ),
  );
  if (!candidates.length || !observations.length) return null;
  const mx = median(candidates.map((f) => f.cx));
  const my = median(candidates.map((f) => f.cy));
  // « Au même endroit » : le streamer bouge dans sa webcam (se penche, recule) ; la tolérance
  // suit la taille du visage.
  const reach = Math.max(a.camStableDistance, median(candidates.map((f) => f.h)) * a.camMoveFaces);
  const near = (f: FaceBox) => Math.hypot(f.cx - mx, f.cy - my) <= reach;
  // Présence : le repérage rate parfois une image (visage de profil, flou, petit) ; une image
  // ratée entre deux images où le visage est là compte comme présente.
  const seen = observations.map((o) => o.faces.some((f) => f.score >= a.camPresenceScore && near(f)));
  const present = seen.filter((v, i) => v || (seen[i - 1] && seen[i + 1])).length / observations.length;
  if (present < a.camMinShare && !(present >= a.camMinShareWithEdges && edges)) return null;
  const kept = candidates.filter(near);
  if (!kept.length) return null;
  const h = median(kept.map((f) => f.h));
  // Positions prises par le visage pendant l'extrait (sans les valeurs extrêmes).
  const x0 = percentile(kept.map((f) => f.cx - f.w / 2), 0.1);
  const x1 = percentile(kept.map((f) => f.cx + f.w / 2), 0.9);
  const y0 = percentile(kept.map((f) => f.cy - f.h / 2), 0.1);
  const y1 = percentile(kept.map((f) => f.cy + f.h / 2), 0.9);

  if (edges) {
    const found = webcamFromEdges(edges, { x0, x1, y0, y1, h, w: median(kept.map((f) => f.w)) }, srcW, srcH);
    if (found) return found;
  }
  // Présence faible : acceptée seulement si les bords de l'incrustation confirment la webcam.
  if (present < a.camMinShare) return null;

  // Cadre serré : la tête et les épaules, au format du haut de l'écran partagé (4:3 environ),
  // assez large pour toutes les positions du visage.
  const rh = Math.min(1, Math.max(h * a.camCropFaces, y1 - y0 + h));
  const rw = Math.min(1, Math.max((rh * srcH * 4) / 3 / srcW, x1 - x0 + h * 0.6 * (srcH / srcW)));
  return clampRect({ x: (x0 + x1) / 2 - rw / 2, y: (y0 + y1) / 2 + h * 0.1 - rh / 2, w: rw, h: rh });
}

/** Bords de l'incrustation autour des positions du visage (fractions de l'image), ou null. */
function webcamFromEdges(
  e: EdgeMap,
  face: { x0: number; x1: number; y0: number; y1: number; h: number; w: number },
  srcW: number,
  srcH: number,
): Rect | null {
  const a = ANALYSIS;
  const col = (f: number) => Math.round(f * e.w);
  const row = (f: number) => Math.round(f * e.h);
  // Jusqu'où chercher les bords : quelques hauteurs de visage autour de lui.
  const reachY = face.h * a.camEdgeReach;
  const reachX = (reachY * srcH) / srcW;
  const band = { r0: row(face.y0), r1: row(face.y1), c0: col(face.x0), c1: col(face.x1) };

  // Pour chaque côté : le bord net le plus fort (bord entre i et i + 1) ; sinon le bord de
  // l'image, s'il est à portée (webcam collée au bord). Résultat : premier ou dernier pixel de la webcam.
  const side = (vertical: boolean, first: boolean, near: number, far: number, imageEdge: number) => {
    const i = vertical
      ? strongestEdge(e, true, near, far, band.r0, band.r1)
      : strongestEdge(e, false, near, far, band.c0, band.c1);
    if (i !== null) return first ? i + 1 : i;
    return Math.abs(far - imageEdge) <= 1 ? imageEdge : null;
  };
  // On commence un peu à l'intérieur du visage : penché, il peut frôler le bord de la webcam.
  const sx = face.w * 0.3;
  const sy = face.h * 0.3;
  const left = side(true, true, col(face.x0 + sx), Math.max(0, col(face.x0 - reachX)), 0);
  const right = side(true, false, col(face.x1 - sx), Math.min(e.w - 1, col(face.x1 + reachX)), e.w - 1);
  const top = side(false, true, row(face.y0 + sy), Math.max(0, row(face.y0 - reachY)), 0);
  const bottom = side(false, false, row(face.y1 - sy), Math.min(e.h - 1, row(face.y1 + reachY)), e.h - 1);
  if (left === null || right === null || top === null || bottom === null) return null;

  // Bords trouvés → fractions ; on rentre un peu pour ne pas montrer le liseré.
  const inset = a.camEdgeInset;
  const x = left / e.w + inset;
  const y = top / e.h + inset * (srcW / srcH);
  const w = (right + 1) / e.w - inset - x;
  const hh = (bottom + 1) / e.h - inset * (srcW / srcH) - y;
  const ratio = (w * srcW) / (hh * srcH);
  // Vraisemblance : une webcam contient le visage et reste une petite zone, à peu près 4:3 à 16:9.
  if (w <= 0 || hh <= 0 || hh > 0.7 || w > 0.7 || ratio < 0.5 || ratio > 2.4) return null;
  if (x > face.x0 + sx || x + w < face.x1 - sx || y > face.y0 + sy || y + hh < face.y1 - sy) return null;
  return clampRect({ x, y, w, h: hh });
}

/** Zone occupée par l'incrustation (plus large que le cadre serré) : son mouvement n'est pas l'action du jeu. */
export function camZone(cam: Rect): Rect {
  const grow = 0.15;
  return clampRect({ x: cam.x - cam.w * grow, y: cam.y - cam.h * grow, w: cam.w * (1 + 2 * grow), h: cam.h * (1 + 2 * grow) });
}

/** Intensité de la voix à l'instant t par rapport à son niveau habituel (0 à 1). */
function voicePeak(loudness: Loudness | undefined, t: number, typical: number): number {
  if (!loudness) return 0;
  const i = Math.floor(t / loudness.step);
  const db = Math.max(loudness.db[i] ?? -100, loudness.db[i + 1] ?? -100);
  if (db < -55) return 0;
  return Math.min(1, Math.max(0, (db - typical - 3) / 9));
}

/** Nature de la vidéo, à partir des mesures (règles explicites). */
export function classify(ctx: {
  srcW: number;
  srcH: number;
  cam: Rect | null;
  faceCoverage: number;
  twoFaces: number;
  largeFaces: number;
  meanEnergy: number;
}): ContentKind {
  if (ctx.srcW / ctx.srcH < 0.8) return "vertical";
  if (ctx.cam) return "live-webcam";
  if (ctx.twoFaces >= 0.4) return "podcast";
  if (ctx.largeFaces >= 0.5) return "interview";
  if (ctx.faceCoverage < 0.15 && ctx.meanEnergy >= ANALYSIS.activeMotion) return "screen";
  return "classic";
}

/** Analyse complète d'un extrait. */
export function analyze(
  observations: Observation[],
  srcW: number,
  srcH: number,
  loudness?: Loudness,
  edges?: EdgeMap,
): Traits {
  const a = ANALYSIS;
  const valid = (f: FaceBox) => f.score >= a.minFaceScore && f.h >= a.minFaceHeight;
  const cam = srcW / srcH >= 0.8 ? findWebcam(observations, srcW, srcH, edges) : null;
  const zone = cam ? camZone(cam) : null;
  const camCells = zone ? cellsIn(zone) : undefined;
  const inCam = (f: FaceBox) =>
    !!zone && f.cx >= zone.x && f.cx <= zone.x + zone.w && f.cy >= zone.y && f.cy <= zone.y + zone.h;

  // Sujet principal : la webcam en live ; sinon le visage suivi (même logique que le cadrage auto).
  const followed = followSubject(observations.map((o) => ({ t: o.t, faces: o.faces.filter(valid) })));
  const typical = loudness
    ? median(loudness.db.slice(Math.floor((observations[0]?.t ?? 0) / loudness.step), Math.ceil((observations.at(-1)?.t ?? 0) / loudness.step) + 1).filter((v) => v > -55))
    : 0;

  // En live, le streamer reste dans sa webcam pendant tout le clip. Une image où le repérage le
  // rate ne doit pas faire croire qu'il a disparu : on garde le visage repéré le plus proche dans
  // le temps (jusqu'à camHoldSeconds), sinon un visage supposé au centre de la webcam.
  const camFaces: (FaceBox | null)[] = observations.map((o) =>
    cam
      ? (o.faces
          .filter((f) => f.score >= a.camPresenceScore && f.h >= a.minFaceHeight && inCam(f))
          .sort((x, y) => y.score - x.score)[0] ?? null)
      : null,
  );
  const seenCam = camFaces.filter((f): f is FaceBox => f !== null);
  const assumed: FaceBox | null = cam
    ? {
        cx: cam.x + cam.w / 2,
        cy: cam.y + cam.h * 0.45,
        h: seenCam.length ? median(seenCam.map((f) => f.h)) : cam.h * 0.4,
        w: seenCam.length ? median(seenCam.map((f) => f.w)) : ((cam.h * 0.4 * srcH) / srcW) * 0.8,
        score: 0,
      }
    : null;
  const camSubject = (i: number): { face: FaceBox | null; held: boolean } => {
    if (!cam) return { face: null, held: false };
    if (camFaces[i]) return { face: camFaces[i], held: false };
    let best: FaceBox | null = null;
    let gap = Infinity;
    camFaces.forEach((f, j) => {
      const d = Math.abs(observations[j].t - observations[i].t);
      if (f && d <= a.camHoldSeconds && d < gap) {
        best = f;
        gap = d;
      }
    });
    return { face: best ?? assumed, held: true };
  };

  let previous: FaceBox | null = null;
  const moments: Moment[] = observations.map((o, i) => {
    const faces = o.faces.filter(valid);
    const live = camSubject(i);
    const subject = cam ? live.face : followed[i];
    // Mouvement du visage : seulement entre deux visages réellement repérés.
    const faceMove =
      subject && previous && !live.held
        ? Math.min(1, (Math.abs(subject.cx - previous.cx) + Math.abs(subject.h - previous.h) * 2) / 0.08)
        : 0;
    if (!live.held) previous = subject ?? previous;
    const reaction = Math.min(1, 0.75 * voicePeak(loudness, o.t, typical) + 0.25 * faceMove);
    return {
      t: o.t,
      faces,
      subject,
      subjectHeld: cam ? live.held : undefined,
      activity: activityOf(o.motion, camCells),
      cut: i > 0 && o.diff >= a.sceneCutDiff,
      reaction,
      motion: o.motion,
      detail: o.detail,
    };
  });

  const n = Math.max(1, moments.length);
  const faceCoverage = moments.filter((m) => m.faces.length > 0).length / n;
  const twoFaces = moments.filter((m) => m.faces.filter((f) => f.h >= 0.08).length >= 2).length / n;
  const largeFaces = moments.filter((m) => m.faces.some((f) => f.h >= a.largeFace)).length / n;
  const meanEnergy = moments.reduce((s, m) => s + m.activity.energy, 0) / n;
  const kind = classify({ srcW, srcH, cam, faceCoverage, twoFaces, largeFaces, meanEnergy });
  return { kind, srcW, srcH, cam, faceCoverage, moments };
}
