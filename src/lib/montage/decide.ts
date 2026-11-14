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
 * Calcul pur (tests/montage.test.ts).
 */
import { MONTAGE_ENGINE, type Composition, type CompositionMode, type CompositionSegment, type Rect } from "../edit-plan";
import type { FaceBox } from "../ai/faces";
import { cellsIn, type LiveScene, type Moment, type Traits } from "./analyze";
import { CAM_FACE_BOTTOM_DEFAULT, clampRect, fitAspect, largestWindow, rectAround, splitScreenRect } from "./geometry";
import { t } from "../../i18n";

/** Sortie 9:16 (pixels de l'export). */
const OUT_W = 1080;
const OUT_H = 1920;

export const MODES: CompositionMode[] = ["full", "square", "fit", "split"];

/**
 * Live avec webcam : cadrage de chaque scène, par ordre de préférence (le premier possible est
 * retenu). Webcam visible : écran partagé (gros plan sur la webcam s'il n'y a pas la place pour
 * l'écran) ; écran seul : carré flouté ; streamer en plein écran : plein écran sur lui. Jamais
 * d'image entière (d'un extrême à l'autre avec l'écran partagé).
 */
export const LIVE_MODES: Record<LiveScene, CompositionMode[]> = {
  overlay: ["split", "full"],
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
  /** Écran partagé : part de la hauteur pour la webcam. */
  splitShare: 0.42,
  /** Taille de visage visée à l'écran (part de la hauteur) pour lire une expression. */
  targetFace: 0.18,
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
  parts: { rect: Rect; outW: number; outH: number; role: "subject" | "screen" | "cam" }[];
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

/** Ce qu'il faut garder à l'image : les visages importants, sinon la zone d'action. */
export function subjectOf(m: Moment, kind: Traits["kind"]): { rect: Rect; face: FaceBox | null } {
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

/** Cadres de chaque composition à cet instant (null = composition impossible). */
export function viewsAt(m: Moment, t: Traits): Record<CompositionMode, View | null> {
  const { srcW, srcH, kind } = t;
  // Live : la webcam de la scène de cet instant (elle peut changer de place, ou être absente).
  const cam = m.cam !== undefined ? m.cam : t.cam;
  const subject = subjectOf(m, kind);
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
  };

  // Écran partagé : webcam en haut, écran (jeu, logiciel) en bas. Le bas montre le centre de
  // l'écran sans jamais remontrer la webcam (voir splitScreenRect).
  const topH = Math.round(OUT_H * MONTAGE.splitShare);
  const camView = cam && toFraction(fitAspect(cam, OUT_W / topH, srcW, srcH), srcW, srcH);
  const bottom = camView && splitScreenRect(camView, srcW, srcH, MONTAGE.splitShare);
  if (camView && bottom) {
    views.split = {
      parts: [
        { rect: camView, outW: OUT_W, outH: topH, role: "cam" },
        { rect: bottom, outW: OUT_W, outH: OUT_H - topH, role: "screen" },
      ],
    };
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
export function measureView(mode: CompositionMode, view: View, m: Moment, t: Traits, time: number, start: number): ModeMetrics {
  const w = MONTAGE.weights;
  const subject = subjectOf(m, t.kind);
  const shown = view.parts;

  // visible : en live, le visage doit être dans la webcam montrée ET l'action dans l'écran montré.
  const visibleIn = (target: Rect, parts: typeof shown) =>
    area(target) <= 0 ? 1 : Math.max(0, ...parts.map((p) => overlap(target, p.rect) / area(target)));
  let visible: number;
  if (t.kind === "live-webcam" && mode !== "full") {
    const face = subject.face ? faceRect(subject.face) : null;
    const actionHalf = Math.max(0.12, m.activity.spread * 1.5);
    const action = clampRect({ x: m.activity.x - actionHalf, y: m.activity.y - 0.25, w: actionHalf * 2, h: 0.5 });
    visible = 0.5 * (face ? visibleIn(face, shown) : 0.5) + 0.5 * visibleIn(action, shown.filter((p) => p.role !== "cam"));
  } else {
    visible = visibleIn(subject.rect, shown);
  }

  // size : visage à l'écran (hauteur affichée / hauteur de l'écran).
  let size = 0.5;
  if (subject.face) {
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
  const moment =
    mode === "full"
      ? subject.face
        ? Math.max(0.6, reaction)
        : 0.3
      : mode === "split"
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

const REASONS: Record<CompositionMode, (ctx: { reaction: boolean; kind: Traits["kind"] }) => string> = {
  full: ({ reaction, kind }) => (reaction ? t.montageReasons.reaction : kind === "vertical" ? t.montageReasons.vertical : t.montageReasons.full),
  square: ({ kind }) => (kind === "podcast" ? t.montageReasons.podcast : t.montageReasons.square),
  fit: () => t.montageReasons.fit,
  split: () => t.montageReasons.split,
};

/** Live : raison affichée selon la scène et le cadrage choisi. */
const liveReason = (scene: LiveScene, mode: CompositionMode) =>
  scene === "camera"
    ? t.montageReasons.sceneCamera
    : scene === "screen"
      ? t.montageReasons.sceneScreen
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
export function decide(traits: Traits, start: number, end: number): Decision {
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
    const inScene: DecisionStep[] = times.map((time) => {
      const m = momentAt(time, scene.index);
      const views = viewsAt(m, traits);
      const scores: DecisionStep["scores"] = {};
      for (const mode of MODES) {
        const v = views[mode];
        if (v) scores[mode] = measureView(mode, v, m, traits, time, start);
      }
      return { t: time, scores, chosen: "full" };
    });

    // Le cadrage de la scène : parmi les compositions possibles sur toute la scène.
    const kind: LiveScene = scene.kind ?? "overlay";
    const everywhere = (x: CompositionMode) => inScene.every((s) => s.scores[x]);
    const possible = MODES.filter(everywhere);
    let mode: CompositionMode;
    if (live) mode = LIVE_MODES[kind].find(everywhere) ?? possible[0] ?? "full";
    else {
      const total = (x: CompositionMode) => inScene.reduce((sum, s) => sum + (s.scores[x]?.score ?? 0), 0);
      mode = possible.reduce<CompositionMode>((best, x) => (total(x) > total(best) ? x : best), possible[0] ?? "full");
    }
    inScene.forEach((s) => (s.chosen = mode));
    steps.push(...inScene);

    // Cadres à chaque pas (un pas sans cadre possible garde celui du pas voisin).
    const raw = inScene.map((s) => viewsAt(momentAt(s.t, scene.index), traits)[mode]);
    const fallback = raw.find(Boolean) ?? viewsAt(momentAt(scene.start, scene.index), traits).square ?? viewsAt(momentAt(scene.start, scene.index), traits).full!;
    let last = fallback;
    const views = raw.map((v) => (last = v ?? last));
    const reaction = mode === "full" && inScene.some((s) => momentAt(s.t, scene.index).reaction >= MONTAGE.reactionThreshold);
    const first = views[0].parts;
    const seg: CompositionSegment = {
      start: scene.start,
      end: scene.end,
      mode,
      main: mode === "split" ? first[1].rect : first[0].rect,
      reason: live ? liveReason(kind, mode) : REASONS[mode]({ reaction, kind: traits.kind }),
      ...(live ? { scene: kind } : {}),
      // Changement de scène sur une coupure de l'image : le cadrage change net, sans fondu.
      ...(k > 0 && scene.cut ? { cut: true } : {}),
    };
    if (mode === "split") {
      seg.cam = first[0].rect;
      seg.camShare = MONTAGE.splitShare;
      seg.camFaceBottom = faceBottom(first[0].rect, moments.filter((m) => m.t >= scene.start - step && m.t < scene.end + step && (m.sceneIndex ?? scene.index) === scene.index));
    }
    // Suivi du sujet en plein écran et en carré. Pas en écran partagé : l'écran du bas reste fixe.
    if (mode === "full" || mode === "square") {
      const centers = inScene.map((s, i) => {
        const r = views[i].parts[0].rect;
        return { t: s.t, x: r.x + r.w / 2, y: r.y + r.h / 2, cut: momentAt(s.t, scene.index).cut };
      });
      const track = trackPoints(centers);
      if (track.length > 1) seg.track = track;
    }
    return seg;
  });

  // Webcam (même si l'écran partagé n'a pas été choisi : activable à la main) et bas du visage du
  // streamer dans la zone montrée en haut, pour placer l'accroche en dessous.
  const camView = traits.cam ? viewsAt({ ...moments[0], cam: traits.cam }, traits).split?.parts[0].rect : undefined;
  const firstSplit = segments.find((s) => s.mode === "split" && s.cam && camView && Math.abs(s.cam.x - camView.x) < 1e-9 && Math.abs(s.cam.y - camView.y) < 1e-9);
  const camFaceBottom = camView
    ? (firstSplit?.camFaceBottom ?? faceBottom(camView, moments.filter((m) => m.t >= start - step && m.t <= end + step && (!m.scene || m.scene === "overlay"))))
    : undefined;

  // Résumé (mesurable) du montage obtenu.
  const share = { full: 0, square: 0, fit: 0, split: 0 } as Record<CompositionMode, number>;
  steps.forEach((s) => (share[s.chosen] += 1 / steps.length));
  const meanScore = steps.reduce((s, x) => s + (x.scores[x.chosen]?.score ?? 0), 0) / steps.length;
  return {
    composition: {
      version: 1,
      kind: traits.kind,
      segments,
      auto: true,
      engine: MONTAGE_ENGINE,
      ...(camView ? { cam: camView, camFaceBottom } : {}),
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

/** Bas du visage du streamer dans la zone montrée en haut (0 à 1), au plus bas : l'accroche va dessous. */
function faceBottom(camView: Rect, moments: Moment[]): number {
  const bottoms = moments.filter((m) => m.subject && !m.subjectHeld).map((m) => (m.subject!.cy + m.subject!.h / 2 - camView.y) / camView.h);
  return bottoms.length ? Math.min(1, Math.max(0, Math.max(...bottoms))) : CAM_FACE_BOTTOM_DEFAULT;
}
