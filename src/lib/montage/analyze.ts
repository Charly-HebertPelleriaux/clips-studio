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
import type { ContentKind, LiveSceneKind, Rect } from "../edit-plan";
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
  /**
   * Webcam incrustée : un visage au même endroit, vers un bord de l'image, une bonne partie du
   * temps. Deux degrés de preuve :
   * - dans un coin (zone « coin ») et visage moyen : le visage seul suffit ;
   * - ailleurs le long d'un bord (milieu d'un côté, bas ou haut au centre) ou très gros visage :
   *   il faut en plus les bords nets d'une incrustation, collée à un bord de l'image.
   */
  camMaxFaceHeight: 0.3,
  camMaxFaceHeightWithEdges: 0.42,
  /** Coin : |x − 0,5| > 0,22 et |y − 0,5| > 0,1, ou |x − 0,5| > 0,15 et |y − 0,5| > 0,2. */
  camCornerX: 0.22,
  camCornerY: 0.1,
  camCornerWideX: 0.15,
  camCornerWideY: 0.2,
  /** Long d'un bord (preuve des bords exigée) : |x − 0,5| > 0,3 ou |y − 0,5| > 0,28. */
  camSideX: 0.3,
  camSideY: 0.28,
  /** Visage de webcam : plus petit et moins net que les autres (le streamer est loin, l'image compressée). */
  camMinFaceHeight: 0.025,
  camCandidateScore: 0.45,
  camStableDistance: 0.06,
  /** Présence minimale du streamer (images où il est repéré, ou ratées entre deux images où il l'est). */
  camMinShare: 0.35,
  /** Présence plus faible acceptée si les bords de l'incrustation sont nets (webcam confirmée). */
  camMinShareWithEdges: 0.15,
  /** Deuxième personne dans la webcam : repérée au moins à cette fraction de la présence de la première. */
  camCompanionShare: 0.5,
  /**
   * Sans bords nets (jeu calme, webcam sans liseré), cadre estimé autour du visage, si le streamer
   * est vu au moins la moitié du temps :
   * - grosse « face cam » dans un coin (visage jusqu'à 42 % de la hauteur) ;
   * - webcam le long d'un bord (milieu d'un côté, bas ou haut au centre) : visage d'au plus 20 %,
   *   proche du bord de l'image, et aucun autre visage semblable ailleurs (sinon : podcast, interview).
   */
  camEstimatedShare: 0.5,
  camSideMaxFaceHeight: 0.2,
  /** Déplacement toléré du streamer dans sa webcam, en hauteurs de visage. */
  camMoveFaces: 0.9,
  /** Visage du streamer non repéré sur une image : on garde le dernier vu jusqu'à cette durée (s). */
  camHoldSeconds: 3,
  /** Hauteur du cadre de la webcam, en hauteurs de visage (tête et épaules). */
  camCropFaces: 2.2,
  /** Recherche des bords de la webcam : jusqu'à cette distance du visage (en hauteurs de visage). */
  camEdgeReach: 1.6,
  camEdgeMinReach: 0.12,
  /** Un bord de webcam : écart moyen de luminance d'au moins 0,03, et 2,5 fois le niveau ambiant. */
  camEdgeMin: 0.03,
  camEdgeContrast: 2.5,
  /**
   * Bord trouvé mais l'extérieur reste aussi immobile que l'intérieur d'une webcam (moins de 35 %
   * de l'agitation de l'image) : c'est un contour DANS la webcam (la tête qui bouge), on continue
   * plus loin, jusqu'au vrai bord ou au bord de l'image.
   */
  camEdgeStillOutside: 0.35,
  /** Taille maximale d'une webcam (fraction de l'image) : les grosses webcams « face cam » vont jusque-là. */
  camMaxSize: 0.8,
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
  /**
   * Live avec webcam : ce que montre l'image à cet instant (voir liveScenes) :
   * - overlay : la webcam incrustée et l'écran (cas habituel) ;
   * - screen : l'écran seul (le streamer a retiré sa webcam pour montrer son écran) ;
   * - camera : le streamer en plein écran (on ne voit que lui).
   */
  scene?: LiveScene;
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
  /** Écart type de chaque pixel dans le temps (ce qui bouge : jeu, personne). Absent des anciens calculs. */
  std?: ArrayLike<number>;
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

/** Le visage est-il dans une zone « coin » (preuve suffisante seule) ? */
function inCorner(f: FaceBox): boolean {
  const a = ANALYSIS;
  const dx = Math.abs(f.cx - 0.5);
  const dy = Math.abs(f.cy - 0.5);
  return (dx > a.camCornerX && dy > a.camCornerY) || (dx > a.camCornerWideX && dy > a.camCornerWideY);
}

/** Le visage est-il le long d'un bord de l'image (webcam possible si ses bords le confirment) ? */
function nearSide(f: FaceBox): boolean {
  return inCorner(f) || Math.abs(f.cx - 0.5) > ANALYSIS.camSideX || Math.abs(f.cy - 0.5) > ANALYSIS.camSideY;
}

/**
 * Regroupe les visages par position : le groupe le plus souvent vu est le streamer. Les autres
 * visages (personnages du jeu, vidéo regardée, invités d'un chat vidéo) forment d'autres groupes
 * et ne déplacent plus la webcam (auparavant, une médiane de TOUS les visages des coins pouvait
 * tomber entre deux groupes et faire perdre la webcam).
 */
function stableGroups(candidates: { f: FaceBox; i: number }[], frames: number) {
  const a = ANALYSIS;
  const reachOf = (h: number) => Math.max(a.camStableDistance, h * a.camMoveFaces);
  const groups: { cx: number; cy: number; h: number; members: { f: FaceBox; i: number }[]; frames: Set<number> }[] = [];
  // Graines : les visages qui ont le plus de voisins proches, en premier.
  const order = candidates
    .map((c) => ({ c, n: candidates.filter((d) => Math.hypot(d.f.cx - c.f.cx, d.f.cy - c.f.cy) <= reachOf(c.f.h)).length }))
    .sort((x, y) => y.n - x.n || x.c.i - y.c.i || x.c.f.cx - y.c.f.cx);
  const used = new Set<{ f: FaceBox; i: number }>();
  for (const { c } of order) {
    if (used.has(c)) continue;
    // Deux passes : centre provisoire (la graine), puis médiane du groupe.
    let cx = c.f.cx;
    let cy = c.f.cy;
    let members: { f: FaceBox; i: number }[] = [];
    for (let pass = 0; pass < 2; pass++) {
      const reach = reachOf(median(members.length ? members.map((m) => m.f.h) : [c.f.h]));
      members = candidates.filter((d) => !used.has(d) && Math.hypot(d.f.cx - cx, d.f.cy - cy) <= reach);
      if (!members.length) break;
      cx = median(members.map((m) => m.f.cx));
      cy = median(members.map((m) => m.f.cy));
    }
    if (!members.length) continue;
    members.forEach((m) => used.add(m));
    groups.push({ cx, cy, h: median(members.map((m) => m.f.h)), members, frames: new Set(members.map((m) => m.i)) });
  }
  // Présence : une image ratée entre deux images où le visage est là compte comme présente.
  const presence = (g: (typeof groups)[number]) => {
    let n = 0;
    for (let i = 0; i < frames; i++) if (g.frames.has(i) || (g.frames.has(i - 1) && g.frames.has(i + 1))) n++;
    return n / Math.max(1, frames);
  };
  return groups.map((g) => ({ ...g, presence: presence(g) })).sort((x, y) => y.presence - x.presence || x.cx - y.cx);
}

/**
 * Webcam incrustée : un visage au même endroit, vers un bord de l'image, une bonne partie de
 * l'extrait (voir ANALYSIS). Renvoie la zone de la webcam :
 * - avec `edges`, les vrais bords de l'incrustation (lignes droites fixes autour du visage),
 *   légèrement rentrés pour ne pas montrer le liseré ;
 * - sinon (ou si les bords ne ressortent pas), un cadre serré tête et épaules qui couvre
 *   toutes les positions prises par le visage (et une éventuelle deuxième personne à côté).
 */
export function findWebcam(observations: Observation[], srcW: number, srcH: number, edges?: EdgeMap): Rect | null {
  const a = ANALYSIS;
  if (!observations.length) return null;
  const candidates = observations.flatMap((o, i) =>
    o.faces
      .filter((f) => f.score >= a.camCandidateScore && f.h >= a.camMinFaceHeight && f.h <= a.camMaxFaceHeightWithEdges && nearSide(f))
      .map((f) => ({ f, i })),
  );
  if (!candidates.length) return null;
  const groups = stableGroups(candidates, observations.length);

  // Le groupe le plus présent qui passe les règles de preuve (le premier qui échoue n'empêche pas
  // un autre groupe, moins présent mais mieux placé, d'être la webcam).
  for (const g of groups) {
    if (g.presence < a.camMinShareWithEdges) break;
    const center: FaceBox = { cx: g.cx, cy: g.cy, h: g.h, w: 0, score: 1 };
    const corner = inCorner(center) && g.h <= a.camMaxFaceHeight;
    // Deuxième personne dans la même webcam (duo) : un groupe voisin, de même taille, souvent vu.
    const companions = groups.filter(
      (o) =>
        o !== g &&
        o.presence >= g.presence * a.camCompanionShare &&
        Math.abs(o.h - g.h) <= g.h * 0.5 &&
        Math.abs(o.cy - g.cy) <= g.h &&
        Math.abs(o.cx - g.cx) <= ((g.h * 3 * srcH) / srcW),
    );
    const kept = [g, ...companions].flatMap((x) => x.members.map((m) => m.f));
    const h = g.h;
    // Positions prises par le(s) visage(s) pendant l'extrait (sans les valeurs extrêmes).
    const x0 = Math.min(...[g, ...companions].map((x) => percentile(x.members.map((m) => m.f.cx - m.f.w / 2), 0.1)));
    const x1 = Math.max(...[g, ...companions].map((x) => percentile(x.members.map((m) => m.f.cx + m.f.w / 2), 0.9)));
    const y0 = Math.min(...[g, ...companions].map((x) => percentile(x.members.map((m) => m.f.cy - m.f.h / 2), 0.1)));
    const y1 = Math.max(...[g, ...companions].map((x) => percentile(x.members.map((m) => m.f.cy + m.f.h / 2), 0.9)));

    if (edges) {
      const found = webcamFromEdges(edges, { x0, x1, y0, y1, h, w: median(kept.map((f) => f.w)) }, srcW, srcH);
      // Hors des coins : l'incrustation doit toucher un bord de l'image (une webcam y est accrochée).
      const anchored = (r: Rect) => r.x <= 0.04 || r.y <= 0.04 || r.x + r.w >= 0.96 || r.y + r.h >= 0.96;
      if (found && (corner || anchored(found))) return found;
    }
    // Sans bords confirmés : cadre estimé autour du visage, selon les règles de preuve.
    const faceW = (g.h * srcH) / srcW;
    const byEdge = Math.min(g.cx, 1 - g.cx) <= faceW * 2.2 || Math.min(g.cy, 1 - g.cy) <= g.h * 1.6;
    const twin = groups.some(
      (o) => o !== g && !companions.includes(o) && o.presence >= g.presence * 0.6 && Math.abs(o.h - g.h) <= g.h * 0.5,
    );
    const estimated =
      (corner && g.presence >= a.camMinShare) ||
      (inCorner(center) && g.presence >= a.camEstimatedShare) ||
      (g.h <= a.camSideMaxFaceHeight && g.presence >= a.camEstimatedShare && byEdge && !twin);
    if (!estimated) continue;

    // Cadre serré : la tête et les épaules, au format du haut de l'écran partagé (4:3 environ),
    // assez large pour toutes les positions du visage.
    const rh = Math.min(1, Math.max(h * a.camCropFaces, y1 - y0 + h));
    const rw = Math.min(1, Math.max((rh * srcH * 4) / 3 / srcW, x1 - x0 + h * 0.6 * (srcH / srcW)));
    return clampRect({ x: (x0 + x1) / 2 - rw / 2, y: (y0 + y1) / 2 + h * 0.1 - rh / 2, w: rw, h: rh });
  }
  return null;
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
  // Petits visages : la webcam fait souvent plusieurs hauteurs de visage, on cherche au moins à 12 % de l'image.
  const reachY = Math.max(face.h * a.camEdgeReach, a.camEdgeMinReach);
  const reachX = (reachY * srcH) / srcW;
  const band = { r0: row(face.y0), r1: row(face.y1), c0: col(face.x0), c1: col(face.x1) };

  // Agitation habituelle de l'image (le jeu) : médiane de l'écart type des pixels.
  const busy = e.std ? percentile(Array.from(e.std), 0.5) : 0;
  // Agitation moyenne de la bande [a, b] (colonnes si vertical, sinon lignes), sur les lignes / colonnes du visage.
  const stillness = (vertical: boolean, from: number, to: number) => {
    if (!e.std) return Infinity;
    const lo = Math.max(0, Math.min(from, to));
    const hi = Math.min((vertical ? e.w : e.h) - 1, Math.max(from, to));
    let sum = 0;
    let n = 0;
    for (let i = lo; i <= hi; i++)
      for (let j = vertical ? band.r0 : band.c0; j <= (vertical ? band.r1 : band.c1); j++) {
        sum += vertical ? e.std[j * e.w + i] : e.std[i * e.w + j];
        n++;
      }
    return n ? sum / n : Infinity;
  };
  // Pour chaque côté : le bord net le plus fort (bord entre i et i + 1) ; sinon le bord de
  // l'image, s'il est à portée (webcam collée au bord). Résultat : premier ou dernier pixel de la webcam.
  // Un bord dont l'extérieur est aussi immobile que l'intérieur d'une webcam est un contour de la
  // personne : on cherche plus loin.
  const side = (vertical: boolean, first: boolean, near: number, far: number, imageEdge: number) => {
    let from = near;
    for (let tries = 0; tries < 3; tries++) {
      const i = vertical
        ? strongestEdge(e, true, from, far, band.r0, band.r1)
        : strongestEdge(e, false, from, far, band.c0, band.c1);
      if (i === null) break;
      const outside = first ? stillness(vertical, far, i) : stillness(vertical, i + 1, far);
      if (!(busy > 0 && outside < busy * a.camEdgeStillOutside)) return first ? i + 1 : i;
      from = first ? i - 1 : i + 2;
      if (first ? from < far : from > far) break;
    }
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
  if (w <= 0 || hh <= 0 || hh > a.camMaxSize || w > a.camMaxSize || ratio < 0.5 || ratio > 2.4) return null;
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

export type LiveScene = LiveSceneKind;

/** Réglages du repérage des changements de scène d'un live (hypothèses explicites). */
export const SCENES = {
  /** Écran seul : au moins ce temps sans visage dans la webcam, entre deux changements de plan. */
  screenMinSeconds: 2.5,
  /** Plein écran du streamer : au moins ce temps. */
  cameraMinSeconds: 1,
  /**
   * Visage « gros » pour le plein écran : part de la hauteur de l'image, et rapport à son visage
   * dans la webcam. Un streamer assis à son bureau, filmé en plein écran : visage de 12 à 35 %.
   */
  cameraFace: 0.12,
  cameraFaceRatio: 1.4,
  /**
   * Une scène est jugée sur l'ensemble de ses images (le repérage des visages rate souvent une
   * image sur deux) : plein écran si le gros visage est vu sur au moins cette part des images, et
   * plus souvent que le visage de la webcam ; écran seul si le visage de la webcam est vu sur
   * au plus `screenCamShare` des images.
   */
  cameraShare: 0.25,
  screenCamShare: 0.15,
  /** Écran seul : gros visage presque jamais vu (sinon c'est un plein écran mal repéré). */
  screenBigShare: 0.1,
  /**
   * Webcam « absente » : visage de la webcam vu sur au plus `screenCamShare` des images dans
   * ± `fadeWindow` s. Plein écran arrivé sans coupure nette (fondu lent) : accepté s'il dure au
   * moins `fadeMinSeconds`.
   */
  fadeWindow: 1.5,
  fadeMinSeconds: 3,
  /** Une scène plus courte rejoint sa voisine (pas de bascule éclair). */
  minSeconds: 2,
  /** Un changement de scène se recale sur un changement de plan proche (secondes). */
  snapToCut: 0.8,
  /** Images de transition (fondu, animation) : un plan plus court que ça rejoint le suivant. */
  transitionSeconds: 0.7,
  /**
   * Bascule de scène vue dans l'image : un pic de différence avec l'image précédente, nettement
   * au-dessus du mouvement habituel autour (`spike` fois la médiane des images voisines, et au
   * moins `minDiff`). Sur toute l'image (changement de scène complet) ou seulement dans la zone de
   * la webcam (incrustation retirée ou remise pendant que le jeu continue). Mesuré sur de vraies
   * vidéos : mouvement habituel 0,01 à 0,04 ; bascules 0,10 à 0,26.
   */
  spike: 3,
  minDiff: 0.07,
  /** Images voisines comparées, de chaque côté (à 3 images/s : 1,5 s). */
  spikeWindow: 4,
};

/** Indices des images qui sont un pic franc de `values` par rapport à leurs voisines. */
export function spikes(values: readonly number[]): boolean[] {
  return values.map((v, i) => {
    if (i === 0 || v < SCENES.minDiff) return false;
    const around = values
      .slice(Math.max(0, i - SCENES.spikeWindow), i + SCENES.spikeWindow + 1)
      .filter((_, k) => k !== Math.min(i, SCENES.spikeWindow))
      .sort((a, b) => a - b);
    const med = around.length ? around[Math.floor(around.length / 2)] : 0;
    return v >= SCENES.spike * Math.max(med, 0.005);
  });
}

export interface SceneFrame {
  t: number;
  /** Visage du streamer vu dans sa webcam. */
  camFace: boolean;
  /** Gros visage (streamer en plein écran), où qu'il soit. */
  bigFace: boolean;
  /** Changement de plan (bascule de scène dans le logiciel du streamer). */
  cut: boolean;
}

/**
 * Scène de chaque instant d'un live avec webcam (moteur 10).
 * 1. L'extrait est découpé en plans aux changements d'image (`cut`) ; les images de transition
 *    (fondu, animation) rejoignent le plan suivant.
 * 2. Chaque période où la webcam n'est plus vue (sur ± 1,5 s, sans franchir une coupure) est
 *    mise à part comme une scène, et jugée sur l'ensemble de ses images, pas image par image :
 *    un visage raté une image sur deux ou un mouvement brusque ne la découpe plus.
 *    - gros visage assez souvent → `camera` (streamer en plein écran), même arrivé en fondu lent ;
 *    - sinon, assez longue et entourée de coupures nettes → `screen` (écran seul) ;
 *    - sinon → `overlay` (un streamer qui regarde ailleurs, sans coupure, ne change rien).
 *    Écran seul puis plein écran sans retour de la webcam : chaque plan net à part.
 * 3. Scène trop courte : elle rejoint sa voisine ; chaque changement se cale sur la coupure.
 * Calcul pur (tests/montage.test.ts).
 */
export function liveScenes(frames: SceneFrame[]): LiveScene[] {
  const n = frames.length;
  if (!n) return [];
  const dt = n > 1 ? (frames[n - 1].t - frames[0].t) / (n - 1) : 0;
  const spanOf = (from: number, to: number) => frames[to].t - frames[from].t + dt;

  // 1. Plans entre deux changements d'image ; images de transition rattachées au plan suivant.
  type Shot = { from: number; to: number };
  let shots: Shot[] = [];
  frames.forEach((f, i) => {
    const last = shots[shots.length - 1];
    if (last && !(f.cut && i > 0)) last.to = i;
    else shots.push({ from: i, to: i });
  });
  shots = shots.reduce<Shot[]>((out, s, k) => {
    const prev = out[out.length - 1];
    // Plan de transition (fondu, animation) : il rejoint le suivant (ou le précédent en fin d'extrait).
    if (prev && spanOf(prev.from, prev.to) < SCENES.transitionSeconds) {
      prev.to = s.to;
      return out;
    }
    if (k === shots.length - 1 && prev && spanOf(s.from, s.to) < SCENES.transitionSeconds) {
      prev.to = s.to;
      return out;
    }
    out.push({ ...s });
    return out;
  }, []);

  const shotOf: number[] = new Array(n);
  shots.forEach((s, k) => {
    for (let i = s.from; i <= s.to; i++) shotOf[i] = k;
  });

  // 2. Webcam absente : visage de la webcam vu sur au plus `screenCamShare` des images autour
  //    (± fadeWindow s, sans franchir un changement de plan : la bascule reste nette).
  const absent = frames.map((f, i) => {
    let cam = 0;
    let count = 0;
    for (let j = i; j >= 0 && shotOf[j] === shotOf[i] && f.t - frames[j].t <= SCENES.fadeWindow; j--, count++) if (frames[j].camFace) cam++;
    for (let j = i + 1; j < n && shotOf[j] === shotOf[i] && frames[j].t - f.t <= SCENES.fadeWindow; j++, count++) if (frames[j].camFace) cam++;
    return cam / count <= SCENES.screenCamShare;
  });

  // 3. Chaque période sans webcam est une scène à part, jugée sur l'ensemble de ses images (le
  //    repérage des visages rate souvent une image sur deux, des mouvements brusques créent de
  //    fausses coupures : ni l'un ni l'autre ne la découpe).
  const labels: LiveScene[] = new Array(n).fill("overlay");
  const share = (from: number, to: number, key: "bigFace" | "camFace") => {
    let c = 0;
    for (let i = from; i <= to; i++) if (frames[i][key]) c++;
    return c / (to - from + 1);
  };
  for (let i = 0; i < n; ) {
    if (!absent[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < n && absent[j + 1]) j++;
    const span = spanOf(i, j);
    const big = share(i, j, "bigFace");
    // Bascule franche : changement de plan (ou début / fin de l'extrait) aux deux bouts.
    const sharpStart = i === 0 || shotOf[i] !== shotOf[i - 1];
    const sharpEnd = j === n - 1 || shotOf[j] !== shotOf[j + 1];
    const sharp = sharpStart && sharpEnd && shots.length > 1;
    let verdict: LiveScene = "overlay";
    if (big >= SCENES.cameraShare && span >= SCENES.cameraMinSeconds && (sharpStart || sharpEnd || span >= SCENES.fadeMinSeconds))
      verdict = "camera";
    else if (big <= SCENES.screenBigShare && sharp && span >= SCENES.screenMinSeconds) verdict = "screen";
    else if (sharp && span >= SCENES.screenMinSeconds) verdict = big >= SCENES.screenBigShare * 2 ? "camera" : "screen";
    for (let q = i; q <= j; q++) labels[q] = verdict;
    // Écran seul puis plein écran sans retour de la webcam entre les deux : chaque plan net à part.
    if (verdict !== "overlay")
      for (let k = shotOf[i]; k <= shotOf[j]; k++) {
        const from = Math.max(shots[k].from, i);
        const to = Math.min(shots[k].to, j);
        const b = share(from, to, "bigFace");
        const sharpShot = (from > i || sharpStart) && (to < j || sharpEnd);
        if (verdict === "camera" && b <= SCENES.screenBigShare && spanOf(from, to) >= SCENES.screenMinSeconds && sharpShot)
          for (let q = from; q <= to; q++) labels[q] = "screen";
        if (verdict === "screen" && b >= SCENES.cameraShare * 2 && spanOf(from, to) >= SCENES.minSeconds) for (let q = from; q <= to; q++) labels[q] = "camera";
      }
    i = j + 1;
  }

  // 4. Scènes trop courtes : elles rejoignent la voisine la plus longue.
  type Run = { scene: LiveScene; from: number; to: number };
  const runsOf = () => {
    const runs: Run[] = [];
    labels.forEach((l, i) => {
      const last = runs[runs.length - 1];
      if (last && last.scene === l) last.to = i;
      else runs.push({ scene: l, from: i, to: i });
    });
    return runs;
  };
  let runs = runsOf();
  for (;;) {
    const k = runs.findIndex((r) => spanOf(r.from, r.to) < SCENES.minSeconds);
    if (k < 0 || runs.length < 2) break;
    const prev = runs[k - 1];
    const next = runs[k + 1];
    const into = !prev ? next : !next ? prev : spanOf(prev.from, prev.to) >= spanOf(next.from, next.to) ? prev : next;
    for (let i = runs[k].from; i <= runs[k].to; i++) labels[i] = into.scene;
    runs = runsOf();
  }
  // Chaque changement se cale sur le changement de plan le plus proche.
  for (let r = 1; r < runs.length; r++) {
    const at = runs[r].from;
    const cuts = frames
      .map((f, i) => ({ i, d: Math.abs(f.t - frames[at].t) }))
      .filter(({ i, d }) => frames[i].cut && d <= SCENES.snapToCut && i > runs[r - 1].from && i < runs[r].to);
    if (!cuts.length) continue;
    const to = cuts.sort((a, b) => a.d - b.d)[0].i;
    if (to < at) for (let i = to; i < at; i++) labels[i] = runs[r].scene;
    else for (let i = at; i < to; i++) labels[i] = runs[r - 1].scene;
  }
  return labels;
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
          .filter((f) => f.score >= a.camCandidateScore && f.h >= a.camMinFaceHeight && inCam(f))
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

  // Live : scène de chaque instant (webcam incrustée, écran seul, streamer en plein écran).
  const camFaceH = seenCam.length ? median(seenCam.map((f) => f.h)) : 0;
  // Gros visage : bien plus grand que celui de la webcam (où qu'il soit : en plein écran, le
  // visage du streamer peut passer devant l'ancienne zone de la webcam).
  const bigLimit = Math.max(SCENES.cameraFace, camFaceH * SCENES.cameraFaceRatio);
  // Repérage plus tolérant que pour les autres visages : en plein écran, le streamer bouge, se
  // tourne, l'image est compressée ; le jugement se fait ensuite sur toute la scène.
  const bigFaceOf = (o: Observation) =>
    o.faces
      .filter((f) => f.score >= a.camCandidateScore && f.h >= bigLimit)
      .sort((x, y) => y.h - x.h)[0] ?? null;
  // Changement de plan pour les scènes : toute l'image, ou seulement la zone de la webcam
  // (incrustation retirée ou remise pendant que le jeu continue).
  const camCellIndexes = camCells ? camCells.flatMap((inside, k) => (inside ? [k] : [])) : [];
  const camDiff = observations.map((o) =>
    camCellIndexes.length ? camCellIndexes.reduce((sum, k) => sum + (o.motion[k] ?? 0), 0) / camCellIndexes.length : 0,
  );
  const wholeSpike = spikes(observations.map((o) => o.diff));
  const camSpike = spikes(camDiff);
  const scenes = cam
    ? liveScenes(
        observations.map((o, i) => ({
          t: o.t,
          // Visage de la taille de celui de la webcam (un gros visage n'est pas la webcam).
          camFace: camFaces[i] !== null && camFaces[i]!.h < bigLimit,
          bigFace: bigFaceOf(o) !== null,
          cut: i > 0 && (o.diff >= a.sceneCutDiff || wholeSpike[i] || camSpike[i]),
        })),
      )
    : [];

  // Plein écran : visage raté sur une image → le gros visage repéré le plus proche dans la même
  // scène (jamais l'ancienne position de la webcam), sinon le visage suivi.
  const heldBigFace = (i: number): FaceBox | null => {
    let best: FaceBox | null = null;
    let gap = Infinity;
    for (let j = i; j >= 0 && scenes[j] === "camera"; j--) {
      const f = bigFaceOf(observations[j]);
      if (f) {
        best = f;
        gap = i - j;
        break;
      }
    }
    for (let j = i; j < observations.length && scenes[j] === "camera" && j - i < gap; j++) {
      const f = bigFaceOf(observations[j]);
      if (f) {
        best = f;
        break;
      }
    }
    return best ?? followed[i];
  };

  let previous: FaceBox | null = null;
  const moments: Moment[] = observations.map((o, i) => {
    const faces = o.faces.filter(valid);
    const scene = cam ? scenes[i] : undefined;
    // Écran seul : pas de streamer (on n'en suppose pas) ; plein écran : son gros visage.
    const live =
      scene === "screen"
        ? { face: null, held: true }
        : scene === "camera"
          ? { face: bigFaceOf(o) ?? heldBigFace(i), held: !bigFaceOf(o) }
          : camSubject(i);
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
      ...(scene ? { scene } : {}),
      // L'action se cherche hors de la webcam, sauf quand elle n'est plus là (écran seul, plein écran).
      activity: activityOf(o.motion, scene && scene !== "overlay" ? undefined : camCells),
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
