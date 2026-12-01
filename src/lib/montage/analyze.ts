/**
 * Analyse du contenu d'un extrait, à partir d'observations d'images (visages, mouvement,
 * empreinte de l'image) et du volume de la voix. Calcul pur (tests/montage.test.ts) : la lecture
 * de la vidéo est dans ./observe.ts.
 *
 * Montage intelligent en deux étapes :
 * 1. ici : découpage de l'extrait en SCÈNES (coupures de l'image : ./scenes.ts ; puis ce que
 *    montre chaque scène : webcam incrustée, écran seul, streamer en plein écran) ;
 * 2. ./decide.ts : le cadrage de chaque scène, recalculé pour elle seule.
 *
 * Ce qui est MESURÉ : position et taille des visages, mouvement par zone, empreinte de l'image,
 * pics de voix. Ce qui est DÉDUIT (règles explicites, réglables) : scènes, nature de la vidéo,
 * webcam incrustée, sujet principal, intensité des réactions.
 */
import { followSubject, type FaceBox } from "../ai/faces";
import type { ContentKind, LiveSceneKind, Rect } from "../edit-plan";
import type { Loudness } from "../video/loudness";
import { edgesOver, type EdgeFrames } from "./edges";
import { clampRect } from "./geometry";
import { findCuts } from "./scenes";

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
   * Empreinte de l'image (couleurs par zone et répartition des couleurs : scenes.ts) : sert à
   * trouver les changements de scène. Absente des observations simulées : on se fie à `diff`.
   */
  sig?: ArrayLike<number>;
  /**
   * Détails par case (contours, textes, objets), même immobiles (0 à 1) : la « densité
   * d'information » de l'image. Absent des observations simulées : on se fie alors au mouvement.
   */
  detail?: number[];
}

export const ANALYSIS = {
  minFaceScore: 0.6,
  minFaceHeight: 0.04,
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
  /**
   * Sauf si ce bord se prolonge, droit, au-delà du visage (au moins à cette part de sa netteté) :
   * c'est le vrai bord de l'incrustation devant un décor de jeu immobile (ciel) ; un contour de
   * tête, courbe, ne se prolonge pas.
   */
  camEdgeStraight: 0.4,
  /** Cadre de l'IA calé sur un bord net à moins de cette distance (part de la largeur). */
  camSnapReach: 0.03,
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
   * Live avec webcam : ce que montre la scène de cet instant (voir analyze) :
   * - overlay : la webcam incrustée et l'écran (cas habituel) ;
   * - screen : l'écran seul (le streamer a retiré sa webcam pour montrer son écran) ;
   * - camera : le streamer en plein écran (on ne voit que lui).
   */
  scene?: LiveScene;
  /** Live : webcam de la scène de cet instant (null : pas de webcam dans cette scène). */
  cam?: Rect | null;
  /** Numéro de la scène de cet instant (Traits.scenes). */
  sceneIndex?: number;
  activity: Activity;
  /** Coupure de l'image juste avant cet instant (début d'un plan). */
  cut: boolean;
  /** Intensité de réaction estimée (0 à 1) : voix qui monte, visage qui bouge. */
  reaction: number;
  /**
   * Une voix est entendue à cet instant (volume proche du niveau habituel de la parole) ; absent
   * quand le volume n'a pas été mesuré. Sert à repérer la personne qui parle (people.ts).
   */
  voice?: boolean;
  motion: number[];
  detail?: number[];
}

export interface Traits {
  kind: ContentKind;
  srcW: number;
  srcH: number;
  /** Webcam incrustée (live) : zone de la webcam (celle de la scène principale). */
  cam: Rect | null;
  /** Part des instants avec au moins un visage. */
  faceCoverage: number;
  moments: Moment[];
  /** Étape 1 : scènes de l'extrait, dans l'ordre, sans trou (vide sans observation). */
  scenes: SceneSpan[];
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

export const percentile = (values: number[], p: number) => {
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
  // Netteté moyenne du bord i le long de [from, to] (lignes si vertical, sinon colonnes).
  const along = (vertical: boolean, i: number, from: number, to: number) => {
    const lo = Math.max(0, from);
    const hi = Math.min((vertical ? e.h : e.w) - 1, to);
    let sum = 0;
    for (let j = lo; j <= hi; j++) sum += vertical ? e.gx[j * e.w + i] : e.gy[i * e.w + j];
    return hi >= lo ? sum / (hi - lo + 1) : 0;
  };
  // Le bord se prolonge-t-il au-delà du visage (d'un côté ou de l'autre, sur une demi-bande) ?
  const straight = (vertical: boolean, i: number) => {
    const [b0, b1] = vertical ? [band.r0, band.r1] : [band.c0, band.c1];
    const half = Math.max(1, Math.round((b1 - b0 + 1) / 2));
    const inBand = along(vertical, i, b0, b1);
    return inBand > 0 && Math.max(along(vertical, i, b0 - half, b0 - 1), along(vertical, i, b1 + 1, b1 + half)) >= inBand * a.camEdgeStraight;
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
      if (!(busy > 0 && outside < busy * a.camEdgeStillOutside) || straight(vertical, i)) return first ? i + 1 : i;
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

/**
 * Cadre de webcam donné par l'IA (précis à 1 ou 2 % près), calé sur les bords nets mesurés ici :
 * chaque côté va au bord le plus net à moins de `camSnapReach` (part de la largeur) du côté de
 * l'IA ; sans bord net, il reste où l'IA l'a mis. Puis rentré comme un bord trouvé (liseré).
 */
export function snapWebcam(ai: Rect, e: EdgeMap | undefined, srcW: number, srcH: number): Rect {
  const a = ANALYSIS;
  const inset = a.camEdgeInset;
  if (!e) return clampRect({ x: ai.x + inset, y: ai.y + inset * (srcW / srcH), w: ai.w - 2 * inset, h: ai.h - 2 * inset * (srcW / srcH) });
  const reachX = Math.max(1, Math.round(a.camSnapReach * e.w));
  const reachY = Math.max(1, Math.round(((a.camSnapReach * srcW) / srcH) * e.h));
  // Le long de chaque côté, sans les coins (un pseudo ou un logo y est souvent collé).
  const rows = [Math.round((ai.y + ai.h * 0.15) * e.h), Math.round((ai.y + ai.h * 0.85) * e.h)];
  const cols = [Math.round((ai.x + ai.w * 0.15) * e.w), Math.round((ai.x + ai.w * 0.85) * e.w)];
  // Bord entre i et i + 1, ramené en fraction (`after` : premier pixel au-delà du bord).
  const near = (vertical: boolean, at: number) => {
    const n = vertical ? e.w : e.h;
    const reach = vertical ? reachX : reachY;
    const c = Math.round(at * n);
    const [b0, b1] = vertical ? rows : cols;
    const i = strongestEdge(e, vertical, c - reach, c + reach, b0, b1);
    return i === null ? at : (i + 1) / n;
  };
  const x0 = near(true, ai.x);
  const x1 = near(true, ai.x + ai.w);
  const y0 = near(false, ai.y);
  const y1 = near(false, ai.y + ai.h);
  const insetY = inset * (srcW / srcH);
  return clampRect({ x: x0 + inset, y: y0 + insetY, w: x1 - x0 - 2 * inset, h: y1 - y0 - 2 * insetY });
}

/** Zone occupée par l'incrustation (plus large que le cadre serré) : son mouvement n'est pas l'action du jeu. */
export function camZone(cam: Rect): Rect {
  const grow = 0.15;
  return clampRect({ x: cam.x - cam.w * grow, y: cam.y - cam.h * grow, w: cam.w * (1 + 2 * grow), h: cam.h * (1 + 2 * grow) });
}

/**
 * Voix entendue à l'instant t : volume au plus à 14 dB sous le niveau habituel de la parole (et
 * au-dessus de -50 dB). undefined sans mesure du volume.
 */
export function voiceAt(loudness: Loudness | undefined, t: number, typical: number): boolean | undefined {
  if (!loudness?.db.length) return undefined;
  const i = Math.floor(t / loudness.step);
  const db = Math.max(loudness.db[i] ?? -100, loudness.db[i + 1] ?? -100);
  return db >= Math.max(-50, typical - 14);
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

/**
 * Réglages du découpage en scènes (hypothèses explicites, réglables). Les coupures de l'image
 * sont trouvées par ./scenes.ts ; ici on regroupe les plans en scènes selon ce qu'ils montrent.
 */
export const SCENES = {
  /** Images de transition (fondu, animation) : un plan plus court que ça rejoint le suivant. */
  transitionSeconds: 0.7,
  /** Une scène plus courte rejoint sa voisine (pas de bascule éclair). */
  minSeconds: 2,
  /** Webcam cherchée dans un plan seul (elle a pu changer de place) : plan d'au moins tant de secondes. */
  ownCamSeconds: 2,
  /**
   * Visage « gros » (streamer en plein écran) : part de la hauteur de l'image, et rapport à son
   * visage dans la webcam. Un streamer assis à son bureau, filmé en plein écran : visage de 12 à 35 %.
   */
  cameraFace: 0.12,
  cameraFaceRatio: 1.4,
  /** Plein écran : gros visage sur au moins cette part des images du plan (le repérage en rate souvent). */
  cameraShare: 0.25,
  /** Webcam visible dans un plan : visage de la webcam sur plus de cette part de ses images. */
  camShare: 0.15,
  /** Écran seul : gros visage presque jamais vu (sinon c'est un plein écran mal repéré). */
  screenBigShare: 0.1,
  /** Écran seul : au moins ce temps, entre deux coupures nettes. */
  screenMinSeconds: 2.5,
  /** Plein écran : au moins ce temps. */
  cameraMinSeconds: 1,
  /**
   * Plans exacts (moteur 15) : un plan est un vrai changement de plan, jugé seul. Plein écran dès
   * que le gros visage est vu (une image lue suffit) ; écran seul s'il dure au moins tant de
   * secondes (plus court et sans indice : la webcam du plan voisin reste montrée, car le repérage
   * des visages rate souvent une image sur deux).
   */
  exactCameraMinSeconds: 0,
  exactScreenMinSeconds: 1,
  /**
   * Passage en plein écran sans coupure (fondu lent) : chaque image est jugée sur ± fadeWindow s ;
   * le plan est coupé en deux si chaque partie dure au moins fadeMinSeconds.
   */
  fadeWindow: 1.5,
  fadeMinSeconds: 3,
};

/**
 * Une scène de l'extrait (résultat de l'étape 1) : une période où l'image montre la même chose
 * (même disposition), entre deux changements de scène.
 */
export interface SceneSpan {
  /** Images de la scène (indices des observations, bornes comprises). */
  from: number;
  to: number;
  /** Début et fin, en secondes de la vidéo source (la fin = le début de la scène suivante). */
  start: number;
  end: number;
  /** Commence sur une coupure de l'image (sinon : début de l'extrait, ou fondu lent). */
  cut: boolean;
  /** Force de la coupure du début (0 à 1). */
  change: number;
  /** Live : ce que montre la scène (webcam incrustée, écran seul, streamer en plein écran). */
  kind?: LiveScene;
  /** Live : zone de la webcam dans cette scène (elle peut changer de place d'une scène à l'autre). */
  cam?: Rect | null;
}

/** Coupure trouvée : première image de la nouvelle scène et instant exact (secondes). */
export interface FoundCut {
  index: number;
  t: number;
  change?: number;
}

export interface AnalyzeExtras {
  /** Coupures déjà trouvées, à l'instant exact (moteur : relecture image par image). Sinon : findCuts. */
  cuts?: FoundCut[];
  /** Luminance de chaque image : contours d'une seule scène (webcam qui change de place). */
  edgeFrames?: EdgeFrames;
  /**
   * Les coupures sont les PLANS exacts du diviseur de scènes (moteur 15) : chaque plan est jugé
   * seul et garde ses bornes (aucun plan court rattaché à son voisin, aucune scène minimale), pour
   * que chaque plan reçoive son propre cadrage.
   */
  exactShots?: boolean;
  /** Webcam de référence vérifiée par l'IA (montage/webcam-ai.ts) : remplace celle trouvée ici. */
  webcam?: Rect;
}

const insideRect = (f: { cx: number; cy: number }, r: Rect) => f.cx >= r.x && f.cx <= r.x + r.w && f.cy >= r.y && f.cy <= r.y + r.h;
function iou(a: Rect, b: Rect): number {
  const w = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const h = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const inter = w * h;
  return inter / Math.max(1e-9, a.w * a.h + b.w * b.h - inter);
}
/** Même webcam (même zone, à peu près) ? */
const sameCam = (a: Rect | null | undefined, b: Rect | null | undefined, min = 0.5) => (!a && !b) || (!!a && !!b && iou(a, b) >= min);

/** Plan : images entre deux coupures. */
interface Shot {
  from: number;
  to: number;
  /** Commence sur une coupure de l'image. */
  cut: boolean;
  change: number;
  start: number;
}

/**
 * Analyse complète d'un extrait.
 *
 * ÉTAPE 1 — découpage en scènes :
 * 1. l'image est coupée en plans à chaque changement franc (coupure ou fondu court : scenes.ts) ;
 *    les images de transition (animation, fondu) rejoignent le plan suivant ;
 * 2. chaque plan est examiné SEUL : la webcam est-elle là (et où : elle peut changer de place),
 *    le streamer est-il en plein écran (gros visage), ou ne voit-on que l'écran ? Le repérage des
 *    visages rate souvent une image sur deux : chaque plan est jugé sur l'ensemble de ses images ;
 *    une suite de plans sans webcam est jugée d'un bloc. Un passage en plein écran par un fondu
 *    lent (sans coupure) coupe aussi le plan ;
 * 3. les plans voisins qui montrent la même chose forment une scène (un nouveau sujet du jeu,
 *    une nouvelle image montrée sous la webcam ne changent pas la scène) ; une scène de moins de
 *    2 s rejoint sa voisine.
 * L'ÉTAPE 2 (cadrage de chaque scène) est dans ./decide.ts.
 */
export function analyze(
  observations: Observation[],
  srcW: number,
  srcH: number,
  loudness?: Loudness,
  edges?: EdgeMap,
  extras: AnalyzeExtras = {},
): Traits {
  const a = ANALYSIS;
  const n = observations.length;
  const valid = (f: FaceBox) => f.score >= a.minFaceScore && f.h >= a.minFaceHeight;
  const landscape = srcW / srcH >= 0.8;
  const dt = n > 1 ? (observations[n - 1].t - observations[0].t) / (n - 1) : 1 / 3;
  const clipEnd = n ? observations[n - 1].t + dt : 0;

  // ---------- Étape 1.1 : plans, entre deux coupures de l'image ----------
  const found: FoundCut[] =
    extras.cuts ?? findCuts(observations).map((c) => ({ index: c.index, t: observations[c.index].t, change: c.change }));
  const cutAt = new Map(found.filter((c) => c.index > 0 && c.index < n).map((c) => [c.index, c]));
  let shots: Shot[] = [];
  for (let i = 0; i < n; i++) {
    const c = cutAt.get(i);
    const last = shots[shots.length - 1];
    if (last && !c) last.to = i;
    else shots.push({ from: i, to: i, cut: Boolean(c), change: c?.change ?? 1, start: c ? Math.min(Math.max(c.t, observations[i - 1].t), observations[i].t) : observations[i].t });
  }
  const startOf = (s: { from: number; start: number }) => s.start;
  const endOf = (list: { start: number }[], k: number) => (k + 1 < list.length ? list[k + 1].start : clipEnd);
  // Images de transition : un plan très court rejoint le suivant (le dernier rejoint le précédent).
  // Plans exacts du diviseur : gardés tels quels (chacun aura son cadrage).
  const exact = Boolean(extras.exactShots);
  for (let k = 0; k < shots.length && shots.length > 1 && !exact; ) {
    if (endOf(shots, k) - startOf(shots[k]) >= SCENES.transitionSeconds) {
      k++;
      continue;
    }
    if (k + 1 < shots.length) {
      shots[k + 1] = { ...shots[k + 1], from: shots[k].from, start: shots[k].start, cut: shots[k].cut, change: Math.max(shots[k].change, shots[k + 1].change) };
    } else shots[k - 1].to = shots[k].to;
    shots.splice(k, 1);
  }

  // ---------- Étape 1.2 : ce que montre chaque plan ----------
  // Webcam de tout l'extrait (référence), puis visages « de webcam » et « gros visages ».
  let refCam = landscape ? (extras.webcam ?? findWebcam(observations, srcW, srcH, edges)) : null;
  const candidate = (f: FaceBox) => f.score >= a.camCandidateScore && f.h >= a.camMinFaceHeight;
  const faceHeightIn = (cam: Rect, from: number, to: number) => {
    const zone = camZone(cam);
    const hs: number[] = [];
    for (let i = from; i <= to; i++) {
      const f = observations[i].faces.filter((x) => candidate(x) && insideRect(x, zone)).sort((x, y) => y.score - x.score)[0];
      if (f) hs.push(f.h);
    }
    return median(hs);
  };
  let bigLimit = Math.max(SCENES.cameraFace, (refCam ? faceHeightIn(refCam, 0, n - 1) : 0) * SCENES.cameraFaceRatio);
  const camFaceIn = (o: Observation, cam: Rect | null | undefined, maxH = Infinity): FaceBox | null => {
    if (!cam) return null;
    const zone = camZone(cam);
    return o.faces.filter((f) => candidate(f) && f.h < maxH && insideRect(f, zone)).sort((x, y) => y.score - x.score)[0] ?? null;
  };
  // Repérage plus tolérant que pour les autres visages : en plein écran, le streamer bouge, se
  // tourne, l'image est compressée ; le jugement se fait ensuite sur tout le plan.
  const bigFaceOf = (o: Observation) =>
    o.faces.filter((f) => f.score >= a.camCandidateScore && f.h >= bigLimit).sort((x, y) => y.h - x.h)[0] ?? null;
  const spanOf = (from: number, to: number) => observations[to].t - observations[from].t + dt;

  // Webcam d'un plan, cherchée dans ses seules images (elle a pu changer de place, ou n'être là
  // qu'une partie de l'extrait). Un « webcam » dont le visage est gros est un plein écran.
  const ownCams = new Map<number, Rect | null>();
  const ownCamOf = (k: number): Rect | null => {
    if (ownCams.has(k)) return ownCams.get(k)!;
    const s = shots[k];
    let cam: Rect | null = null;
    if (landscape && spanOf(s.from, s.to) >= SCENES.ownCamSeconds) {
      const e = extras.edgeFrames ? (edgesOver(extras.edgeFrames, s.from, s.to) ?? undefined) : edges;
      const c = findWebcam(observations.slice(s.from, s.to + 1), srcW, srcH, e);
      if (c && faceHeightIn(c, s.from, s.to) < bigLimit) cam = refCam && sameCam(c, refCam, 0.3) ? refCam : c;
    }
    ownCams.set(k, cam);
    return cam;
  };
  // Pas de webcam sur tout l'extrait (streamer en plein écran la plupart du temps) : celle du plus
  // long plan où elle se voit sert de référence.
  if (landscape && !refCam) {
    const order = shots.map((_, k) => k).sort((x, y) => spanOf(shots[y].from, shots[y].to) - spanOf(shots[x].from, shots[x].to));
    for (const k of order) {
      const c = ownCamOf(k);
      if (c) {
        refCam = c;
        bigLimit = Math.max(SCENES.cameraFace, faceHeightIn(c, shots[k].from, shots[k].to) * SCENES.cameraFaceRatio);
        ownCams.clear();
        break;
      }
    }
  }

  const evidence = (from: number, to: number, cam: Rect | null) => {
    let c = 0;
    let b = 0;
    for (let i = from; i <= to; i++) {
      if (camFaceIn(observations[i], cam, bigLimit)) c++;
      if (bigFaceOf(observations[i])) b++;
    }
    const len = Math.max(1, to - from + 1);
    return { camShare: c / len, bigShare: b / len };
  };
  const camVisible = (e: { camShare: number; bigShare: number }) =>
    e.camShare > SCENES.camShare && !(e.bigShare >= SCENES.cameraShare && e.bigShare >= e.camShare);

  // Passage en plein écran (ou retour) par un fondu lent, sans coupure : le plan est coupé là où
  // le visage de la webcam laisse durablement la place à un gros visage.
  if (refCam && !exact) {
    const split: Shot[] = [];
    for (const s of shots) {
      if (spanOf(s.from, s.to) < 2 * SCENES.fadeMinSeconds) {
        split.push(s);
        continue;
      }
      const labels: ("cam" | "big" | null)[] = [];
      for (let i = s.from; i <= s.to; i++) {
        let lo = i;
        let hi = i;
        while (lo > s.from && observations[i].t - observations[lo - 1].t <= SCENES.fadeWindow) lo--;
        while (hi < s.to && observations[hi + 1].t - observations[i].t <= SCENES.fadeWindow) hi++;
        const e = evidence(lo, hi, refCam);
        labels.push(e.bigShare >= SCENES.cameraShare && e.bigShare >= e.camShare ? "big" : e.camShare > SCENES.camShare ? "cam" : null);
      }
      // Images sans indice : comme la précédente (ou la suivante au début).
      const firstKnown = labels.find((l) => l !== null) ?? null;
      let lastLabel = firstKnown;
      const filled = labels.map((l) => (lastLabel = l ?? lastLabel));
      type Run = { label: "cam" | "big" | null; from: number; to: number };
      let runs: Run[] = [];
      filled.forEach((l, j) => {
        const last = runs[runs.length - 1];
        if (last && last.label === l) last.to = s.from + j;
        else runs.push({ label: l, from: s.from + j, to: s.from + j });
      });
      // Parties trop courtes : elles rejoignent la précédente.
      for (let r = 0; r < runs.length && runs.length > 1; ) {
        if (spanOf(runs[r].from, runs[r].to) >= SCENES.fadeMinSeconds) {
          r++;
          continue;
        }
        if (r > 0) runs[r - 1].to = runs[r].to;
        else runs[1].from = runs[0].from;
        runs.splice(r, 1);
        runs = runs.reduce<Run[]>((out, x) => {
          const last = out[out.length - 1];
          if (last && last.label === x.label) last.to = x.to;
          else out.push({ ...x });
          return out;
        }, []);
        r = 0;
      }
      if (runs.length <= 1) {
        split.push(s);
        continue;
      }
      runs.forEach((r, k) =>
        split.push(k === 0 ? { ...s, to: r.to } : { from: r.from, to: r.to, cut: false, change: 0, start: observations[r.from].t }),
      );
    }
    shots = split;
  }

  // Chaque plan : webcam visible (et laquelle), sinon « absente ».
  const shotCam: (Rect | null)[] = [];
  const visible: boolean[] = shots.map((s, k) => {
    let e = evidence(s.from, s.to, refCam);
    let cam = refCam;
    if (!camVisible(e)) {
      const own = ownCamOf(k);
      if (own && !sameCam(own, refCam)) {
        const e2 = evidence(s.from, s.to, own);
        if (camVisible(e2)) {
          e = e2;
          cam = own;
        }
      }
    }
    shotCam.push(cam);
    return camVisible(e);
  });
  const live = landscape && Boolean(refCam);

  // Suites de plans sans webcam : jugées d'un bloc (plein écran, écran seul, ou rien ne change :
  // le streamer regarde ailleurs, sans coupure).
  const kinds: LiveScene[] = shots.map(() => "overlay");
  const share = (from: number, to: number) => {
    let b = 0;
    for (let i = from; i <= to; i++) if (bigFaceOf(observations[i])) b++;
    return b / Math.max(1, to - from + 1);
  };
  if (live)
    for (let k = 0; k < shots.length; ) {
      if (visible[k]) {
        k++;
        continue;
      }
      // Plans exacts : chaque plan jugé seul (ses bornes sont de vrais changements de plan).
      let j = k;
      while (!exact && j + 1 < shots.length && !visible[j + 1]) j++;
      const from = shots[k].from;
      const to = shots[j].to;
      const span = spanOf(from, to);
      const big = share(from, to);
      const sharpStart = k === 0 || shots[k].cut || exact;
      const sharpEnd = j === shots.length - 1 || shots[j + 1].cut || exact;
      const sharp = sharpStart && sharpEnd && (shots.length > 1 || exact);
      const cameraMin = exact ? SCENES.exactCameraMinSeconds : SCENES.cameraMinSeconds;
      const screenMin = exact ? SCENES.exactScreenMinSeconds : SCENES.screenMinSeconds;
      let verdict: LiveScene = "overlay";
      if (big >= SCENES.cameraShare && span >= cameraMin && (sharpStart || sharpEnd || span >= SCENES.fadeMinSeconds))
        verdict = "camera";
      else if (big <= SCENES.screenBigShare && sharp && span >= screenMin) verdict = "screen";
      else if (sharp && span >= screenMin) verdict = big >= SCENES.screenBigShare * 2 ? "camera" : "screen";
      for (let q = k; q <= j; q++) {
        kinds[q] = verdict;
        if (verdict === "overlay") continue;
        // Écran seul puis plein écran sans retour de la webcam : chaque plan net à part.
        const s = shots[q];
        const b = share(s.from, s.to);
        const sharpShot = (q > k || sharpStart) && (q < j || sharpEnd);
        if (verdict === "camera" && b <= SCENES.screenBigShare && spanOf(s.from, s.to) >= screenMin && sharpShot) kinds[q] = "screen";
        if (verdict === "screen" && b >= SCENES.cameraShare * 2 && spanOf(s.from, s.to) >= SCENES.minSeconds) kinds[q] = "camera";
      }
      // Rien ne change : la webcam du plan voisin reste montrée.
      if (verdict === "overlay") {
        const neighbor = shotCam[k - 1] ?? shotCam[j + 1] ?? refCam;
        for (let q = k; q <= j; q++) shotCam[q] = neighbor;
      }
      k = j + 1;
    }

  // ---------- Étape 1.3 : scènes = plans voisins qui montrent la même chose ----------
  let spans: SceneSpan[] = shots.map((s, k) => ({
    from: s.from,
    to: s.to,
    start: s.start,
    end: 0,
    cut: s.cut,
    change: s.change,
    ...(live ? { kind: kinds[k], cam: kinds[k] === "overlay" ? shotCam[k] : null } : {}),
  }));
  const same = (x: SceneSpan, y: SceneSpan) => live && x.kind === y.kind && sameCam(x.cam, y.cam);
  const regroup = () => {
    spans = spans.reduce<SceneSpan[]>((out, s) => {
      const last = out[out.length - 1];
      if (last && same(last, s)) last.to = s.to;
      else out.push({ ...s });
      return out;
    }, []);
  };
  regroup();
  // Scène trop courte : elle rejoint une voisine. Live : la plus longue (elle en prend la
  // disposition) ; sinon : de l'autre côté de la coupure la moins nette. Plans exacts : aucune
  // durée minimale (chaque plan garde son cadrage, même court).
  for (; !exact; ) {
    const k = spans.findIndex((s, i) => endOf(spans, i) - s.start < SCENES.minSeconds - 1e-6);
    if (k < 0 || spans.length < 2) break;
    const prev = spans[k - 1];
    const next = spans[k + 1];
    const into = !prev
      ? "next"
      : !next
        ? "prev"
        : live
          ? endOf(spans, k - 1) - prev.start >= endOf(spans, k + 1) - next.start
            ? "prev"
            : "next"
          : spans[k].change <= next.change
            ? "prev"
            : "next";
    if (into === "prev") prev.to = spans[k].to;
    else spans[k + 1] = { ...next, from: spans[k].from, start: spans[k].start, cut: spans[k].cut, change: spans[k].change };
    spans.splice(k, 1);
    regroup();
  }
  spans.forEach((s, k) => (s.end = endOf(spans, k)));

  // ---------- Ce que l'on voit à chaque instant (sujet, action, réaction) ----------
  const sceneOf: number[] = new Array(n);
  spans.forEach((s, k) => {
    for (let i = s.from; i <= s.to; i++) sceneOf[i] = k;
  });
  const followed = followSubject(observations.map((o) => ({ t: o.t, faces: o.faces.filter(valid) })));
  const typical = loudness
    ? median(loudness.db.slice(Math.floor((observations[0]?.t ?? 0) / loudness.step), Math.ceil((observations.at(-1)?.t ?? 0) / loudness.step) + 1).filter((v) => v > -55))
    : 0;

  // Webcam : une image où le repérage rate le streamer ne doit pas faire croire qu'il a disparu :
  // on garde le visage repéré le plus proche dans la même scène (jusqu'à camHoldSeconds), sinon un
  // visage supposé au centre de la webcam.
  const camFaces = observations.map((o, i) => (live ? camFaceIn(o, spans[sceneOf[i]].cam) : null));
  const assumedIn = (cam: Rect): FaceBox => {
    const seen = camFaces.filter((f): f is FaceBox => f !== null && insideRect(f, camZone(cam)));
    return {
      cx: cam.x + cam.w / 2,
      cy: cam.y + cam.h * 0.45,
      h: seen.length ? median(seen.map((f) => f.h)) : cam.h * 0.4,
      w: seen.length ? median(seen.map((f) => f.w)) : ((cam.h * 0.4 * srcH) / srcW) * 0.8,
      score: 0,
    };
  };
  const nearestIn = (i: number, pick: (j: number) => FaceBox | null, maxGap = Infinity): FaceBox | null => {
    let best: FaceBox | null = null;
    let gap = Infinity;
    const s = spans[sceneOf[i]];
    for (let j = s.from; j <= s.to; j++) {
      const f = pick(j);
      const d = Math.abs(observations[j].t - observations[i].t);
      if (f && d <= maxGap && d < gap) {
        best = f;
        gap = d;
      }
    }
    return best;
  };

  let previous: FaceBox | null = null;
  const moments: Moment[] = observations.map((o, i) => {
    const faces = o.faces.filter(valid);
    const span = spans[sceneOf[i]];
    const scene = live ? span.kind : undefined;
    const cam = live ? (span.cam ?? null) : undefined;
    let subject: FaceBox | null;
    let held = false;
    if (scene === "screen") {
      // Écran seul : pas de streamer (on n'en suppose pas).
      subject = null;
      held = true;
    } else if (scene === "camera") {
      // Plein écran : son gros visage ; raté sur une image → le plus proche dans la même scène.
      const own = bigFaceOf(o);
      subject = own ?? nearestIn(i, (j) => bigFaceOf(observations[j])) ?? followed[i];
      held = !own;
    } else if (scene === "overlay" && cam) {
      subject = camFaces[i] ?? nearestIn(i, (j) => camFaces[j], a.camHoldSeconds) ?? assumedIn(cam);
      held = !camFaces[i];
    } else subject = followed[i];
    // Mouvement du visage : seulement entre deux visages réellement repérés.
    const faceMove =
      subject && previous && !held ? Math.min(1, (Math.abs(subject.cx - previous.cx) + Math.abs(subject.h - previous.h) * 2) / 0.08) : 0;
    if (!held) previous = subject ?? previous;
    const reaction = Math.min(1, 0.75 * voicePeak(loudness, o.t, typical) + 0.25 * faceMove);
    return {
      t: o.t,
      faces,
      subject,
      subjectHeld: live ? held : undefined,
      ...(scene ? { scene } : {}),
      ...(live ? { cam } : {}),
      sceneIndex: sceneOf[i],
      // L'action se cherche hors de la webcam, sauf quand elle n'est plus là (écran seul, plein écran).
      activity: activityOf(o.motion, scene === "overlay" && cam ? cellsIn(camZone(cam)) : undefined),
      cut: cutAt.has(i),
      reaction,
      ...(loudness ? { voice: voiceAt(loudness, o.t, typical) } : {}),
      motion: o.motion,
      detail: o.detail,
    };
  });

  const count = Math.max(1, moments.length);
  const faceCoverage = moments.filter((m) => m.faces.length > 0).length / count;
  const twoFaces = moments.filter((m) => m.faces.filter((f) => f.h >= 0.08).length >= 2).length / count;
  const largeFaces = moments.filter((m) => m.faces.some((f) => f.h >= a.largeFace)).length / count;
  const meanEnergy = moments.reduce((s, m) => s + m.activity.energy, 0) / count;
  const cam = live ? refCam : null;
  const kind = classify({ srcW, srcH, cam, faceCoverage, twoFaces, largeFaces, meanEnergy });
  return { kind, srcW, srcH, cam, faceCoverage, moments, scenes: spans };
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
