/**
 * Montage intelligent, ÉTAPE 2 : le cadrage de chaque scène (les scènes viennent de l'étape 1,
 * analyze.ts). Chaque scène est recalculée pour elle seule. Depuis le moteur 15, les « scènes » du
 * cadrage sont les PLANS du diviseur (analyze.ts, exactShots) : un cadrage optimal par plan.
 *
 * Mesures : toutes les 0,5 s, chaque composition possible reçoit des mesures OBJECTIVES (0 à 1) :
 *    - visible : part du sujet (visage(s) ou zone d'action) qui reste à l'image ;
 *    - size : taille du visage à l'écran du téléphone (lisibilité d'une expression) ;
 *    - safe : part de l'information gardée : mouvement ET détails immobiles (textes, objets)
 *      (1 = rien d'important coupé) ;
 *    - readable : netteté (ni trop réduit, ni trop agrandi) ;
 *    - fill : part de l'écran 9:16 occupée par la vidéo (le reste est flouté) ;
 *    - moment : adéquation au moment (réaction → gros plan ; jeu actif → écran partagé…).
 * Ces mesures sont combinées avec des PONDÉRATIONS qui sont des hypothèses éditoriales
 * (MONTAGE.weights) : à ajuster avec de vraies statistiques, pas une prédiction de TikTok.
 *
 * Live avec webcam : règle explicite selon la scène (LIVE_MODES). Webcam visible : écran partagé ;
 * streamer en plein écran : plein écran sur lui ; webcam retirée : carré flouté. Jamais d'image
 * entière : on ne passe pas d'un extrême (écran partagé) à l'autre.
 * Autres vidéos : la composition la mieux notée en moyenne sur la scène.
 *
 * Plusieurs personnes à l'image (moteur 16) : compositions « duo », « trio », « quad » (une case par
 * visage), possibles seulement quand le plan montre exactement ce nombre de personnes, du début à
 * la fin. Notées comme les autres : tout le monde visible et lisible.
 *
 * Préférences de l'utilisateur (lib/montage/framing.ts) : un style EXCLU n'est jamais choisi
 * (obligatoire) ; le style PRÉFÉRÉ reçoit un bonus (indication : il gagne quand il convient, pas
 * quand il est impossible ou nettement moins bon). Sans aucun cadrage permis possible : image
 * entière, sinon plein cadre (Fill et Fit ne peuvent pas être exclus tous les deux).
 *
 * Calcul pur (tests/montage.test.ts).
 */
import { isCamMode, isPeopleMode, MONTAGE_ENGINE, PEOPLE_MODES, type Composition, type CompositionMode, type CompositionSegment, type Rect } from "../edit-plan";
import type { FaceBox } from "../ai/faces";
import { cellsIn, percentile, type LiveScene, type Moment, type Traits } from "./analyze";
import { DEFAULT_FRAMING, modeAllowed, modePreferred, type FramingPrefs } from "./framing";
import { CAM_FACE_BOTTOM_DEFAULT, camShareOf, clampRect, headIn, insideAspect, largestWindow, PEOPLE_CELLS, personRect, rectAround, seatPeople, splitScreenRect } from "./geometry";
import { activeSpeaker, planPerson, trackPersons } from "./people";
import { t } from "../../i18n";

/** Sortie 9:16 (pixels de l'export). */
const OUT_W = 1080;
const OUT_H = 1920;

export const MODES: CompositionMode[] = ["full", "square", "fit", "split", "screen", "duo", "trio", "quad"];

/**
 * Live avec webcam : cadrage de chaque scène, par ordre de préférence (le premier possible est
 * retenu). Webcam visible : écran partagé (gros plan sur la webcam s'il n'y a pas la place pour
 * l'écran) ; écran seul : carré flouté ; streamer en plein écran : plein écran sur lui. Jamais
 * d'image entière (d'un extrême à l'autre avec l'écran partagé).
 */
export const LIVE_MODES: Record<LiveScene, CompositionMode[]> = {
  // Gameplay d'abord. Screen Share s'il est le style préféré (ou choisi à la main), ou si la bande du
  // Gameplay coupe la tête du streamer (decide › headKept).
  overlay: ["split", "screen", "full"],
  screen: ["square"],
  camera: ["full"],
};

export const MONTAGE = {
  /** Pas de décision, en secondes. */
  step: 0.5,
  /** Hypothèses éditoriales (somme = 1). */
  weights: { visible: 0.3, size: 0.15, safe: 0.2, readable: 0.15, fill: 0.1, moment: 0.1 },
  /** Bonus du gros plan sur une réaction forte (hypothèse : l'émotion se lit sur le visage). */
  reactionBonus: 0.5,
  reactionThreshold: 0.55,
  /** Bonus des compositions qui montrent le visage pendant les 2 premières secondes (accroche). */
  openingBonus: 0.05,
  openingSeconds: 2,
  /** Durée minimale d'un plan (= d'une scène, SCENES.minSeconds), en secondes. */
  minSegment: 2,
  /** Taille de visage visée à l'écran (part de la hauteur) pour lire une expression. */
  targetFace: 0.18,
  /** Personnes à l'image : visages au moins aussi grands que cette part du plus grand (décor écarté). */
  peopleMinRatio: 0.6,
  /** Plusieurs personnes : adéquation au moment quand tout le monde est à l'image (hypothèse éditoriale). */
  peopleMoment: 0.9,
  /** Style préféré de l'utilisateur : bonus à chaque pas (indication, pas une obligation). */
  preferredBonus: 0.15,
  /** Live : part de la tête du streamer en dessous de laquelle le Gameplay le coupe (Screen Share à la place). */
  headKept: 0.9,
  /** … et gain minimal de Screen Share (une webcam mal repérée, plus petite que le visage, n'est aidée par aucune). */
  headGain: 0.1,
};

export interface ModeMetrics {
  visible: number;
  size: number;
  safe: number;
  readable: number;
  fill: number;
  moment: number;
  score: number;
}

/** Fenêtres de la source montrées par une composition à un instant. */
interface View {
  /** Zones montrées, avec la largeur et la hauteur qu'elles occupent à l'écran (pixels). */
  parts: { rect: Rect; outW: number; outH: number; role: "subject" | "screen" | "cam" | "person" }[];
  /** Plusieurs personnes : le visage de chaque personne montrée, dans l'ordre des cases. */
  people?: FaceBox[];
}

const area = (r: Rect) => r.w * r.h;
function overlap(a: Rect, b: Rect): number {
  const w = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const h = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return w * h;
}
const faceRect = (f: FaceBox): Rect => ({ x: f.cx - f.w / 2, y: f.cy - f.h / 2, w: f.w, h: f.h });
const union = (rs: Rect[]): Rect => {
  const x = Math.min(...rs.map((r) => r.x));
  const y = Math.min(...rs.map((r) => r.y));
  return { x, y, w: Math.max(...rs.map((r) => r.x + r.w)) - x, h: Math.max(...rs.map((r) => r.y + r.h)) - y };
};
const toFraction = (p: { left: number; top: number; width: number; height: number }, W: number, H: number): Rect => ({
  x: p.left / W,
  y: p.top / H,
  w: p.width / W,
  h: p.height / H,
});

/** Personnes à l'image : les visages importants (les petits visages du décor écartés), de gauche à droite. */
export function peopleOf(m: Moment): FaceBox[] {
  const big = Math.max(0, ...m.faces.map((f) => f.h));
  return m.faces.filter((f) => f.h >= big * MONTAGE.peopleMinRatio).sort((a, b) => a.cx - b.cx);
}

export { personRect };

/**
 * Ce qu'il faut garder à l'image : la personne qui parle (`focus`, plusieurs personnes à l'image),
 * sinon les visages importants, sinon la zone d'action.
 */
export function subjectOf(m: Moment, kind: Traits["kind"], focus?: FaceBox | null): { rect: Rect; face: FaceBox | null } {
  if (focus) return { rect: faceRect(focus), face: focus };
  if (kind === "podcast") {
    const big = Math.max(0, ...m.faces.map((f) => f.h));
    const main = m.faces.filter((f) => f.h >= big * 0.6);
    if (main.length) return { rect: union(main.map(faceRect)), face: m.subject ?? main[0] };
  }
  if (m.subject) return { rect: faceRect(m.subject), face: m.subject };
  const a = m.activity;
  const half = Math.max(0.12, a.spread * 1.5);
  return { rect: clampRect({ x: a.x - half, y: a.y - 0.25, w: half * 2, h: 0.5 }), face: null };
}

/**
 * Cadres de chaque composition à cet instant (null = composition impossible). `tracked` : les
 * personnes suivies sur le plan (people.ts), avec leur visage à cet instant, de la plus importante à
 * la moins importante ; sans elles, les visages de cette seule image.
 */
export function viewsAt(m: Moment, t: Traits, tracked?: FaceBox[], focus?: FaceBox | null): Record<CompositionMode, View | null> {
  const { srcW, srcH, kind } = t;
  // Live : la webcam de la scène de cet instant (elle peut changer de place, ou être absente).
  const cam = m.cam !== undefined ? m.cam : t.cam;
  const subject = subjectOf(m, kind, focus);
  const sx = subject.rect.x + subject.rect.w / 2;
  const sy = subject.rect.y + subject.rect.h / 2;
  const face = subject.face;

  // Plein écran : cadre 9:16. En live, gros plan sur la webcam (zoom limité à ce qui reste net).
  const win916 = largestWindow(9 / 16, srcW, srcH);
  let full: Rect;
  if (kind === "live-webcam" && face && cam && m.scene !== "camera") {
    // Le plus grand cadre 9:16 contenu dans la webcam, centré sur le visage : le gros plan
    // ne déborde jamais sur le jeu.
    let h = cam.h;
    let w = (h * srcH * 9) / 16 / srcW;
    if (w > cam.w) {
      w = cam.w;
      h = (w * srcW * 16) / 9 / srcH;
    }
    const x = Math.min(Math.max(face.cx - w / 2, cam.x), cam.x + cam.w - w);
    const y = Math.min(Math.max(face.cy + face.h * 0.15 - h / 2, cam.y), cam.y + cam.h - h);
    full = { x, y, w, h };
  } else {
    // Visage placé dans le tiers haut quand le cadre est plus petit que l'image.
    const cy = face ? face.cy + win916.h * 0.12 : sy;
    full = rectAround(sx, cy, win916.w, win916.h);
  }
  const canFull = Boolean(face) || m.activity.energy > 0 || kind === "vertical";

  // Carré centré sur le sujet (fond flouté au-dessus et au-dessous).
  const winSq = largestWindow(1, srcW, srcH);
  const square = rectAround(sx, sy, winSq.w, winSq.h);

  // Image entière.
  const fit: Rect = { x: 0, y: 0, w: 1, h: 1 };

  const views: Record<CompositionMode, View | null> = {
    full: canFull ? { parts: [{ rect: full, outW: OUT_W, outH: OUT_H, role: "subject" }] } : null,
    square: kind === "vertical" ? null : { parts: [{ rect: square, outW: OUT_W, outH: OUT_W, role: "subject" }] },
    fit: kind === "vertical" ? null : { parts: [{ rect: fit, outW: OUT_W, outH: (OUT_W * srcH) / srcW, role: "subject" }] },
    split: null,
    screen: null,
    duo: null,
    trio: null,
    quad: null,
  };

  // Plusieurs personnes : une case chacune, si le plan montre exactement 2, 3 ou 4 personnes
  // (jamais en live : la webcam et le jeu ont leur propre composition). Trio : la personne la plus
  // importante en haut, les deux autres en bas, de gauche à droite (geometry.ts › seatPeople).
  if (kind !== "live-webcam") {
    const people = tracked ?? [...peopleOf(m)].sort((a, b) => b.h - a.h);
    const mode = (Object.keys(PEOPLE_MODES) as (keyof typeof PEOPLE_MODES)[]).find((x) => PEOPLE_MODES[x] === people.length);
    const seated = mode && seatPeople(mode, people);
    if (mode && seated) {
      views[mode] = {
        people: seated,
        parts: PEOPLE_CELLS[mode].map((cell, i) => {
          const outW = cell.w * OUT_W;
          const outH = cell.h * OUT_H;
          return { rect: personRect(seated[i], outW / outH, srcW, srcH), outW, outH, role: "person" as const };
        }),
      };
    }
  }

  // Écran partagé, deux dispositions, webcam en haut : Gameplay (`split` : un tiers) et Screen Share
  // (`screen` : bande plus haute, pour un streamer qui ne tient pas dans un tiers). L'écran montre le centre de
  // l'image sans jamais remontrer la webcam (voir splitScreenRect).
  for (const mode of ["split", "screen"] as const) {
    const share = camShareOf(mode);
    const camH = Math.round(OUT_H * share);
    // La webcam montrée est rognée à l'intérieur de l'incrustation (jamais élargie sur le jeu),
    // autour de la tête du streamer (pas au centre : tête coupée, bas sombre) ; l'écran évite
    // l'incrustation entière.
    const camView = cam && insideAspect(cam, OUT_W / camH, srcW, srcH, headIn(cam, face));
    const screen = cam && splitScreenRect(cam, srcW, srcH, share);
    if (camView && screen) {
      views[mode] = {
        parts: [
          { rect: camView, outW: OUT_W, outH: camH, role: "cam" },
          { rect: screen, outW: OUT_W, outH: OUT_H - camH, role: "screen" },
        ],
      };
    }
  }
  return views;
}


/**
 * Lisibilité : deux risques mesurés séparément.
 * - `contentScale` : taille du contenu à l'écran, comparée à la même vidéo en 1080p
 *   (moins de 1 : texte et détails rapetissent) ;
 * - `pixelScale` : agrandissement des pixels réels (au-delà de 2 : l'image devient floue).
 * Une vidéo 4K réduite pour l'export reste donc parfaitement lisible.
 */
export function readability(contentScale: number, pixelScale = contentScale): number {
  const text = Math.min(1, contentScale);
  const sharp = pixelScale <= 2 ? 1 : Math.max(0.2, 1 - (pixelScale - 2) / 3);
  return Math.min(text, sharp);
}

/** Mesures objectives d'une composition à un instant, et sa note pondérée. */
export function measureView(mode: CompositionMode, view: View, m: Moment, t: Traits, time: number, start: number, focus?: FaceBox | null): ModeMetrics {
  const w = MONTAGE.weights;
  const subject = subjectOf(m, t.kind, focus);
  const shown = view.parts;

  // visible : en live, le visage doit être dans la webcam montrée ET l'action dans l'écran montré.
  const visibleIn = (target: Rect, parts: typeof shown) =>
    area(target) <= 0 ? 1 : Math.max(0, ...parts.map((p) => overlap(target, p.rect) / area(target)));
  let visible: number;
  const people = isPeopleMode(mode) ? (view.people ?? peopleOf(m)) : null;
  if (people) {
    // Chaque personne doit être dans une case (moyenne sur toutes les personnes).
    visible = people.reduce((sum, f) => sum + visibleIn(faceRect(f), shown), 0) / Math.max(1, people.length);
  } else if (t.kind === "live-webcam" && mode !== "full") {
    const face = subject.face ? faceRect(subject.face) : null;
    const actionHalf = Math.max(0.12, m.activity.spread * 1.5);
    const action = clampRect({ x: m.activity.x - actionHalf, y: m.activity.y - 0.25, w: actionHalf * 2, h: 0.5 });
    visible = 0.5 * (face ? visibleIn(face, shown) : 0.5) + 0.5 * visibleIn(action, shown.filter((p) => p.role !== "cam"));
  } else {
    visible = visibleIn(subject.rect, shown);
  }

  // size : visage à l'écran (hauteur affichée / hauteur de l'écran).
  let size = 0.5;
  if (people) {
    // Taille moyenne des visages, chacun dans sa case.
    size =
      people.reduce((sum, f) => {
        const holder = shown.find((p) => overlap(faceRect(f), p.rect) > 0);
        if (!holder) return sum;
        const scale = holder.outH / (holder.rect.h * t.srcH);
        return sum + Math.min(1, (f.h * t.srcH * scale) / OUT_H / MONTAGE.targetFace);
      }, 0) / Math.max(1, people.length);
  } else if (subject.face) {
    const f = subject.face;
    const holder = shown.find((p) => overlap(faceRect(f), p.rect) > 0);
    if (holder) {
      const scale = holder.outH / (holder.rect.h * t.srcH);
      size = Math.min(1, (f.h * t.srcH * scale) / OUT_H / MONTAGE.targetFace);
    } else size = 0;
  }

  // safe : information gardée à l'image (ce qui bouge, et les détails immobiles : textes, objets).
  const covered = shown.map((p) => cellsIn(p.rect));
  const keptShare = (grid: number[] | undefined): number | null => {
    if (!grid?.length) return null;
    const total = grid.reduce((s, v) => s + v, 0);
    if (total <= 1e-6) return null;
    let kept = 0;
    grid.forEach((v, i) => {
      if (covered.some((c) => c[i])) kept += v;
    });
    return kept / total;
  };
  const motionKept = keptShare(m.motion);
  const detailKept = keptShare(m.detail);
  // Avec un visage, le décor compte moins (on ne pénalise pas le gros plan d'une personne).
  const detailWeight = subject.face ? 0.3 : 0.5;
  const safe =
    motionKept === null && detailKept === null
      ? 1
      : detailKept === null
        ? motionKept!
        : motionKept === null
          ? detailKept
          : (1 - detailWeight) * motionKept + detailWeight * detailKept;
  // Sans visage, le sujet principal est l'information de l'image elle-même.
  if (!subject.face && detailKept !== null) visible = Math.min(visible, safe);

  // readable : échelle de la partie principale (écran en split, sinon le sujet).
  const main = shown.find((p) => p.role !== "cam") ?? shown[0];
  const pixelScale = main.outW / (main.rect.w * t.srcW);
  const readable = readability((pixelScale * Math.min(t.srcW, t.srcH)) / 1080, pixelScale);

  // fill : part de l'écran 9:16 occupée par la vidéo.
  const fill = Math.min(1, shown.reduce((s, p) => s + p.outW * p.outH, 0) / (OUT_W * OUT_H));

  // moment : adéquation au moment présent (hypothèses explicites) :
  // - plein écran : une personne qui parle (et d'autant plus si elle réagit) ;
  // - carré : sujet plus large qu'un cadre 9:16 (deux personnes, action étendue) ;
  // - image entière : action répartie sur toute la largeur ;
  // - écran partagé : la composition de référence d'un live avec webcam (le streamer et le jeu,
  //   que le jeu soit agité ou calme) ; pendant une réaction forte, le jeu passe au second plan.
  const reaction = subject.face ? m.reaction : 0;
  const wide = subject.rect.w > largestWindow(9 / 16, t.srcW, t.srcH).w;
  const moment = people
    ? MONTAGE.peopleMoment
    : mode === "full"
      ? subject.face
        ? Math.max(0.6, reaction)
        : 0.3
      : isCamMode(mode)
        ? 1 - 0.5 * reaction
        : mode === "fit"
          ? Math.min(1, m.activity.spread / 0.25)
          : wide
            ? 0.7
            : 0.4;

  let score =
    w.visible * visible + w.size * size + w.safe * safe + w.readable * readable + w.fill * fill + w.moment * moment;
  if (mode === "full" && reaction >= MONTAGE.reactionThreshold) score += MONTAGE.reactionBonus * reaction;
  if (time - start < MONTAGE.openingSeconds && subject.face && size > 0.3) score += MONTAGE.openingBonus;
  return { visible, size, safe, readable, fill, moment, score };
}

export interface DecisionStep {
  t: number;
  scores: Partial<Record<CompositionMode, ModeMetrics>>;
  chosen: CompositionMode;
}

export interface Decision {
  composition: Composition;
  steps: DecisionStep[];
  summary: {
    switches: number;
    meanSegment: number;
    share: Record<CompositionMode, number>;
    /** Note moyenne de la composition choisie (0 à ~1,4). */
    meanScore: number;
  };
}

const nearest = (moments: Moment[], t: number) => {
  let best = moments[0];
  for (const m of moments) if (Math.abs(m.t - t) < Math.abs(best.t - t)) best = m;
  return best;
};

/**
 * Suit le centre du sujet sans trembler : médiane glissante, puis le cadre ne bouge que si le
 * sujet s'est vraiment déplacé (zone morte) ; coupe nette sur un changement de plan.
 */
export function trackPoints(
  centers: { t: number; x: number; y: number; cut: boolean }[],
  deadZone = 0.06,
  panSeconds = 0.6,
): { t: number; x: number; y: number }[] {
  if (!centers.length) return [];
  const med = (vals: number[]) => [...vals].sort((a, b) => a - b)[Math.floor(vals.length / 2)];
  const smoothX = centers.map((_, i) => med(centers.slice(Math.max(0, i - 2), i + 3).map((c) => c.x)));
  const smoothY = centers.map((_, i) => med(centers.slice(Math.max(0, i - 2), i + 3).map((c) => c.y)));
  const pts = [{ t: centers[0].t, x: smoothX[0], y: smoothY[0] }];
  let held = pts[0];
  let away = 0;
  for (let i = 1; i < centers.length; i++) {
    const c = { t: centers[i].t, x: smoothX[i], y: smoothY[i] };
    const moved = Math.hypot(c.x - held.x, c.y - held.y) > deadZone;
    if (centers[i].cut && moved) {
      pts.push({ t: c.t - 0.01, x: held.x, y: held.y }, c);
      held = c;
      away = 0;
    } else if (moved && ++away >= 2) {
      pts.push({ t: c.t, x: held.x, y: held.y }, { t: c.t + panSeconds, x: c.x, y: c.y });
      held = { ...c, t: c.t + panSeconds };
      away = 0;
    } else if (!moved) away = 0;
  }
  return pts;
}

const REASONS: Record<CompositionMode, (ctx: { reaction: boolean; kind: Traits["kind"]; speaker: boolean }) => string> = {
  full: ({ reaction, kind, speaker }) =>
    speaker ? t.montageReasons.speaker : reaction ? t.montageReasons.reaction : kind === "vertical" ? t.montageReasons.vertical : t.montageReasons.full,
  square: ({ kind }) => (kind === "podcast" ? t.montageReasons.podcast : t.montageReasons.square),
  fit: () => t.montageReasons.fit,
  split: () => t.montageReasons.split,
  screen: () => t.montageReasons.screen,
  duo: () => t.montageReasons.duo,
  trio: () => t.montageReasons.trio,
  quad: () => t.montageReasons.quad,
};

/** Live : raison affichée selon la scène et le cadrage choisi. */
const liveReason = (scene: LiveScene, mode: CompositionMode) =>
  scene === "camera"
    ? t.montageReasons.sceneCamera
    : scene === "screen"
      ? t.montageReasons.sceneScreen
      : mode === "screen"
        ? t.montageReasons.sceneOverlayScreen
        : mode === "split"
        ? t.montageReasons.sceneOverlay
        : t.montageReasons.sceneOverlayClose;

/**
 * ÉTAPE 2 du montage intelligent : le cadrage de chaque scène (étape 1 : analyze.ts), recalculé
 * pour elle seule. Une scène = un plan, un seul cadrage, coupé pile au changement de scène.
 * - Live avec webcam (règle explicite, LIVE_MODES) : webcam visible → écran partagé avec la
 *   webcam de CETTE scène (gros plan sur la webcam s'il n'y a pas la place) ; streamer en plein
 *   écran → plein écran sur lui ; webcam retirée → l'écran seul en carré flouté.
 * - Autres vidéos : chaque composition est notée toutes les 0,5 s sur la scène (mesures
 *   objectives pondérées, measureView) ; la meilleure en moyenne sur la scène est retenue.
 */
export function decide(traits: Traits, start: number, end: number, framing: FramingPrefs = DEFAULT_FRAMING): Decision {
  // Préférences de l'utilisateur : styles exclus (jamais choisis), style préféré (bonus).
  const allowed = (x: CompositionMode) => modeAllowed(x, framing);
  const preferred = (x: CompositionMode) => modePreferred(x, framing);
  const step = MONTAGE.step;
  const moments = traits.moments.length
    ? traits.moments
    : [{ t: start, faces: [], subject: null, activity: { x: 0.5, y: 0.5, spread: 0, energy: 0 }, cut: false, reaction: 0, motion: [] }];
  const live = traits.kind === "live-webcam" && Boolean(traits.cam);

  // Scènes bornées au clip (sans observation : une seule scène).
  const raw = traits.scenes?.length ? traits.scenes : [{ from: 0, to: moments.length - 1, start, end, cut: false, change: 1 }];
  const scenes = raw
    .map((s, k) => ({ ...s, index: k, start: k === 0 ? start : Math.min(end, Math.max(start, s.start)), end: k === raw.length - 1 ? end : Math.min(end, Math.max(start, s.end)) }))
    .filter((s) => s.end - s.start > 1e-6);
  if (!scenes.length) scenes.push({ ...raw[0], index: 0, start, end });

  // Moment le plus proche d'un instant, dans la même scène.
  const momentAt = (time: number, scene: number) => {
    const own = moments.filter((m) => m.sceneIndex === undefined || m.sceneIndex === scene);
    return nearest(own.length ? own : moments, time);
  };

  const steps: DecisionStep[] = [];
  const segments: CompositionSegment[] = scenes.map((scene, k) => {
    // Pas de 0,5 s dans la scène (au moins un).
    const times: number[] = [];
    for (let i = Math.ceil((scene.start - start) / step - 1e-6); start + i * step < scene.end - 1e-6; i++) times.push(start + i * step);
    if (!times.length) times.push(scene.start);

    // Personnes du plan, suivies d'une image à l'autre (people.ts) ; pas en live (webcam et jeu).
    const own = moments.filter((m) => (m.sceneIndex === undefined || m.sceneIndex === scene.index) && m.t >= scene.start - step / 2 && m.t < scene.end + step / 2);
    const persons = live ? [] : trackPersons(own.map((m) => m.faces), traits.srcW / traits.srcH, own.map((m) => m.voice));
    // Personne qui parle (bouches lues, plusieurs personnes) : suivie en plein écran et en carré.
    const speaker = persons.length >= 2 && persons.some((p) => p.talking.some(Boolean)) ? activeSpeaker(persons, own.length) : null;
    const speakerAt = (m: Moment): number => {
      const k = own.indexOf(m);
      return speaker && k >= 0 ? speaker[k] : -1;
    };
    const focusAt = (m: Moment): FaceBox | null => {
      const s = speakerAt(m);
      return s >= 0 ? persons[s].faces[own.indexOf(m)] : null;
    };
    /** Visage de chaque personne suivie à l'instant du moment m (position médiane hors du plan). */
    const trackedAt = (m: Moment): FaceBox[] | undefined => {
      if (live) return undefined;
      const k = own.indexOf(m);
      return persons.map((p) => (k >= 0 ? p.faces[k] : { cx: p.cx, cy: p.cy, w: p.w, h: p.h, score: 1 }));
    };
    const viewsFor = (time: number) => {
      const m = momentAt(time, scene.index);
      return viewsAt(m, traits, trackedAt(m), focusAt(m));
    };
    /** Part moyenne de la tête du streamer (visage, cheveux, menton) gardée dans la webcam montrée. */
    const headKept = (x: "split" | "screen") => {
      const kept = times.flatMap((time) => {
        const f = momentAt(time, scene.index).subject;
        const cam = viewsFor(time)[x]?.parts[0].rect;
        if (!f || !cam) return [];
        const head = { x: f.cx - f.w * 0.6, y: f.cy - f.h * 0.8, w: f.w * 1.2, h: f.h * 1.4 };
        return [overlap(head, cam) / area(head)];
      });
      return kept.length ? kept.reduce((a, b) => a + b, 0) / kept.length : 1;
    };

    const inScene: DecisionStep[] = times.map((time) => {
      const m = momentAt(time, scene.index);
      const focus = focusAt(m);
      const views = viewsAt(m, traits, trackedAt(m), focus);
      const scores: DecisionStep["scores"] = {};
      for (const mode of MODES) {
        const v = views[mode];
        if (v) scores[mode] = measureView(mode, v, m, traits, time, start, focus);
      }
      return { t: time, scores, chosen: "full" };
    });

    // Le cadrage de la scène : parmi les compositions possibles sur toute la scène.
    const kind: LiveScene = scene.kind ?? "overlay";
    const everywhere = (x: CompositionMode) => inScene.every((s) => s.scores[x]);
    // Seules les compositions permises par l'utilisateur (exclusion : obligatoire).
    const possible = MODES.filter(everywhere).filter(allowed);
    // Rien de permis n'est possible sur tout le plan : image entière, sinon plein cadre (l'un des deux
    // est toujours permis), même si le cadre manque à certains pas (le pas voisin prend le relais).
    const fallbackMode: CompositionMode =
      (["fit", "full", "square"] as CompositionMode[]).find((x) => allowed(x) && inScene.some((s) => s.scores[x])) ?? (allowed("fit") ? "fit" : "full");
    let mode: CompositionMode;
    if (live) {
      // Live : règle explicite par scène ; le style préféré passe devant s'il est possible.
      const order = LIVE_MODES[kind].filter(allowed);
      mode = order.find((x) => preferred(x) && everywhere(x)) ?? order.find(everywhere) ?? possible[0] ?? fallbackMode;
      // La bande du Gameplay coupe la tête du streamer : Screen Share (bande plus haute) s'il la montre nettement mieux.
      if (mode === "split" && allowed("screen") && everywhere("screen")) {
        const split = headKept("split");
        if (split < MONTAGE.headKept && headKept("screen") >= split + MONTAGE.headGain) mode = "screen";
      }
    } else {
      const total = (x: CompositionMode) =>
        inScene.reduce((sum, s) => sum + (s.scores[x]?.score ?? 0) + (preferred(x) ? MONTAGE.preferredBonus : 0), 0);
      mode = possible.length ? possible.reduce<CompositionMode>((best, x) => (total(x) > total(best) ? x : best), possible[0]) : fallbackMode;
    }
    inScene.forEach((s) => (s.chosen = mode));
    steps.push(...inScene);

    // Cadres à chaque pas (un pas sans cadre possible garde celui du pas voisin).
    const raw = inScene.map((s) => viewsFor(s.t)[mode]);
    const fallback = raw.find(Boolean) ?? viewsFor(scene.start).square ?? viewsFor(scene.start).full!;
    let last = fallback;
    const views = raw.map((v) => (last = v ?? last));
    const reaction = mode === "full" && inScene.some((s) => momentAt(s.t, scene.index).reaction >= MONTAGE.reactionThreshold);
    const first = views[0].parts;
    const followsSpeaker = Boolean(speaker) && new Set(inScene.map((s) => speakerAt(momentAt(s.t, scene.index)))).size > 1;
    const reasonText = live ? liveReason(kind, mode) : REASONS[mode]({ reaction, kind: traits.kind, speaker: followsSpeaker });
    const seg: CompositionSegment = {
      start: scene.start,
      end: scene.end,
      mode,
      main: isCamMode(mode) ? first[1].rect : first[0].rect,
      reason: preferred(mode) ? `${reasonText} (${t.montageReasons.preferred})` : reasonText,
      ...(live ? { scene: kind } : {}),
      // Changement de scène sur une coupure de l'image : le cadrage change net, sans fondu.
      ...(k > 0 && scene.cut ? { cut: true } : {}),
    };
    // Personnes repérées : gardées dans le plan (le studio s'en sert pour proposer Deux, Trois,
    // Quatre personnes, même si un autre cadrage a été choisi).
    if (persons.length) seg.persons = persons.map(planPerson);
    if (isCamMode(mode)) {
      // Cadre médian du plan (il suit la tête à chaque pas) : stable, pas pris sur une seule image.
      seg.cam = medianRect(views.map((v) => v.parts[0].rect));
      seg.camShare = camShareOf(mode);
      seg.camFaceBottom = faceBottom(seg.cam,moments.filter((m) => m.t >= scene.start - step && m.t < scene.end + step && (m.sceneIndex ?? scene.index) === scene.index));
    }
    // Plusieurs personnes : un cadre fixe par personne pour tout le plan (médiane de chaque case).
    if (isPeopleMode(mode)) seg.people = first.map((_, i) => medianRect(views.map((v) => v.parts[i]?.rect ?? first[i].rect)));
    // Suivi du sujet en plein écran et en carré. Pas en écran partagé : l'écran du bas reste fixe.
    if (mode === "full" || mode === "square") {
      const centers = inScene.map((s, i) => {
        const r = views[i].parts[0].rect;
        const m = momentAt(s.t, scene.index);
        // Une autre personne prend la parole : coupe nette sur elle (pas de glissement d'un visage à l'autre).
        const handover = i > 0 && speakerAt(m) !== speakerAt(momentAt(inScene[i - 1].t, scene.index));
        return { t: s.t, x: r.x + r.w / 2, y: r.y + r.h / 2, cut: m.cut || handover };
      });
      const track = trackPoints(centers);
      if (track.length > 1) seg.track = track;
    }
    return seg;
  });

  // Webcam (même si l'écran partagé n'a pas été choisi : activable à la main) et bas du visage du
  // streamer dans la zone montrée en haut, pour placer l'accroche en dessous.
  // Cadre médian sur les moments où la webcam est incrustée (il suit la tête du streamer).
  const overlayMoments = moments.filter((m) => !m.scene || m.scene === "overlay");
  const camRects = traits.cam
    ? (overlayMoments.length ? overlayMoments : moments.slice(0, 1)).flatMap((m) => viewsAt({ ...m, cam: traits.cam }, traits).split?.parts[0].rect ?? [])
    : [];
  const camView = camRects.length ? medianRect(camRects) : undefined;
  const firstSplit = segments.find((s) => s.mode === "split" && s.cam && camView && Math.abs(s.cam.x - camView.x) < 1e-9 && Math.abs(s.cam.y - camView.y) < 1e-9);
  const camFaceBottom = camView
    ? (firstSplit?.camFaceBottom ?? faceBottom(camView, moments.filter((m) => m.t >= start - step && m.t <= end + step && (!m.scene || m.scene === "overlay"))))
    : undefined;

  // Résumé (mesurable) du montage obtenu.
  const share = Object.fromEntries(MODES.map((m) => [m, 0])) as Record<CompositionMode, number>;
  steps.forEach((s) => (share[s.chosen] += 1 / steps.length));
  const meanScore = steps.reduce((s, x) => s + (x.scores[x.chosen]?.score ?? 0), 0) / steps.length;
  return {
    composition: {
      version: 1,
      kind: traits.kind,
      segments,
      auto: true,
      engine: MONTAGE_ENGINE,
      ...(camView ? { cam: camView, camFaceBottom, webcam: traits.cam! } : {}),
    },
    steps,
    summary: {
      switches: segments.filter((s, i) => i > 0 && s.mode !== segments[i - 1].mode).length,
      meanSegment: (end - start) / segments.length,
      share,
      meanScore,
    },
  };
}

/** Rectangle médian (chaque coordonnée prise séparément) : un cadre stable malgré les visages qui bougent un peu. */
function medianRect(rects: Rect[]): Rect {
  const med = (vals: number[]) => {
    const v = [...vals].sort((a, b) => a - b);
    return v[Math.floor(v.length / 2)];
  };
  return clampRect({ x: med(rects.map((r) => r.x)), y: med(rects.map((r) => r.y)), w: med(rects.map((r) => r.w)), h: med(rects.map((r) => r.h)) });
}

/**
 * Bas du visage du streamer dans la zone montrée en haut (0 à 1) : l'accroche va dessous. Pas le
 * plus bas de tout le clip (une image penché ou un faux repérage la pousserait sous la jonction) :
 * le bas atteint 90 % du temps.
 */
function faceBottom(camView: Rect, moments: Moment[]): number {
  const bottoms = moments.filter((m) => m.subject && !m.subjectHeld).map((m) => (m.subject!.cy + m.subject!.h / 2 - camView.y) / camView.h);
  return bottoms.length ? Math.min(1, Math.max(0, percentile(bottoms, 0.9))) : CAM_FACE_BOTTOM_DEFAULT;
}
