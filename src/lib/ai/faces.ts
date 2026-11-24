/**
 * Cadrage automatique : à partir des visages repérés image par image, calcule des
 * points de cadrage qui gardent la personne principale dans le cadre.
 *
 * Tout est ici en calcul pur (testable sans navigateur) ; la détection elle-même
 * est dans `lib/video/face-detection.ts`.
 *
 * Principe, pour une caméra calme :
 * 1. on suit un seul visage (le plus grand, puis celui qui reste au même endroit) ;
 * 2. on écarte les détections isolées (souvent des erreurs : logo, dessin) ;
 * 3. on lisse (médiane, qui garde les changements de plan nets) ;
 * 4. le cadre ne bouge que si le visage sort d'une zone centrale pendant au moins 1 s ;
 *    un saut brusque (changement de plan) donne une coupe, sinon un glissement doux.
 */
import { ASPECT_RATIOS, clamp, type AspectRatio, type Framing, type FramingKeyframe } from "@/lib/edit-plan";

/** Un visage, en fractions de l'image (0 à 1) : centre, taille, confiance. */
export interface FaceBox {
  cx: number;
  cy: number;
  w: number;
  h: number;
  score: number;
  /**
   * Ouverture de la bouche (0 à 1), mesurée par MediaPipe Face Landmarker quand plusieurs personnes
   * sont à l'image (montage : repérage de la personne qui parle). Absente sinon.
   */
  mouth?: number;
}

/** Les visages repérés à un instant (secondes depuis le début de la vidéo source). */
export interface FaceSample {
  t: number;
  faces: FaceBox[];
}

export const FACE_SETTINGS = {
  /** Confiance minimale d'un visage. */
  minScore: 0.6,
  /** Hauteur minimale d'un visage (fraction de la hauteur de l'image). */
  minHeight: 0.04,
  /** Distance (fraction de la largeur) sous laquelle on considère que c'est le même visage. */
  sameFace: 0.12,
  /** Le visage peut s'écarter du centre du cadre de cette fraction de sa largeur avant que le cadre bouge. */
  deadZone: 0.15,
  /** Nombre d'images consécutives hors zone avant de bouger (à 2 images/s : 1 s). */
  confirm: 2,
  /** Durée d'un glissement, en secondes. */
  panSeconds: 0.8,
  /** Saut (fraction de la largeur) entre deux images au-delà duquel on coupe au lieu de glisser. */
  cutJump: 0.25,
  /** Durée d'une coupe, en secondes (quasi instantanée). */
  cutSeconds: 0.05,
  /** Hauteur à laquelle placer le visage quand on recadre en hauteur (0 = haut, 1 = bas). */
  faceLevel: 0.4,
  /** En dessous de cette part d'images avec un visage, on ne touche pas au cadrage. */
  minCoverage: 0.2,
};

export type AutoFramingResult =
  | { ok: true; framing: Framing; coverage: number; moves: number }
  | { ok: false; reason: "nothing-to-crop" | "no-face"; coverage: number };

/** Part de la largeur et de la hauteur de la source gardée par le format choisi. */
export function cropFraction(srcWidth: number, srcHeight: number, aspect: AspectRatio): { fw: number; fh: number } {
  const { w, h } = ASPECT_RATIOS[aspect];
  const target = w / h;
  const source = srcWidth / srcHeight;
  return source > target ? { fw: target / source, fh: 1 } : { fw: 1, fh: source / target };
}

const area = (f: FaceBox) => f.w * f.h;
const distance = (a: FaceBox, b: FaceBox) => Math.hypot(a.cx - b.cx, a.cy - b.cy);

/**
 * Choisit à chaque instant le visage à suivre (ou null).
 * On garde de préférence le même visage qu'avant, sauf si un autre est nettement plus grand.
 */
export function followSubject(samples: FaceSample[], settings = FACE_SETTINGS): (FaceBox | null)[] {
  let previous: FaceBox | null = null;
  let missing = 0;
  const chosen = samples.map((s) => {
    const faces = s.faces.filter((f) => f.score >= settings.minScore && f.h >= settings.minHeight);
    if (faces.length === 0) {
      // Après 2 s sans visage, on repart de zéro.
      if (++missing > 4) previous = null;
      return null;
    }
    missing = 0;
    const largest = faces.reduce((a, b) => (area(b) > area(a) ? b : a));
    let pick = largest;
    if (previous) {
      const prev = previous;
      const near = faces.filter((f) => distance(f, prev) <= settings.sameFace);
      const same = near.length ? near.reduce((a, b) => (area(b) > area(a) ? b : a)) : null;
      if (same && area(same) >= 0.5 * area(largest)) pick = same;
    }
    previous = pick;
    return pick;
  });

  // Un visage vu sur une seule image, sans voisin proche, est le plus souvent une erreur.
  return chosen.map((f, i) => {
    if (!f) return null;
    const neighbours = [chosen[i - 1], chosen[i + 1]].filter((n): n is FaceBox => !!n);
    return neighbours.some((n) => distance(n, f) <= settings.sameFace * 2) ? f : null;
  });
}

/** Médiane glissante (fenêtre impaire) : enlève les tremblements sans adoucir les changements de plan. */
export function medianFilter(values: number[], window = 5): number[] {
  const half = Math.floor(window / 2);
  return values.map((_, i) => {
    const slice = values.slice(Math.max(0, i - half), i + half + 1).sort((a, b) => a - b);
    return slice[Math.floor(slice.length / 2)];
  });
}

const round = (v: number) => Math.round(v * 1000) / 1000;

/**
 * Calcule le cadrage d'un extrait à partir des visages repérés.
 * `samples` doit couvrir l'extrait [start, end], dans l'ordre.
 */
export function framingFromFaces(
  samples: FaceSample[],
  options: { srcWidth: number; srcHeight: number; aspect: AspectRatio; start: number; end: number },
  settings = FACE_SETTINGS,
): AutoFramingResult {
  const { fw, fh } = cropFraction(options.srcWidth, options.srcHeight, options.aspect);
  const canX = fw < 0.999;
  const canY = fh < 0.999;
  const subject = followSubject(samples, settings);
  const seen = subject.filter(Boolean).length;
  const coverage = samples.length ? seen / samples.length : 0;
  if (!canX && !canY) return { ok: false, reason: "nothing-to-crop", coverage };
  if (seen === 0 || coverage < settings.minCoverage) return { ok: false, reason: "no-face", coverage };

  // Centre souhaité du cadre (fraction de la source), puis trous comblés par la dernière valeur connue.
  const firstKnown = subject.find((f): f is FaceBox => !!f)!;
  const wanted = (f: FaceBox) => ({
    x: clamp(f.cx, fw / 2, 1 - fw / 2),
    y: clamp(f.cy + (0.5 - settings.faceLevel) * fh, fh / 2, 1 - fh / 2),
  });
  let last = wanted(firstKnown);
  const raw = subject.map((f) => (last = f ? wanted(f) : last));
  const xs = medianFilter(raw.map((c) => c.x));
  const ys = medianFilter(raw.map((c) => c.y));

  // Centre du cadre → réglage 0..1 du plan de montage.
  const toFraming = (cx: number, cy: number) => ({
    x: canX ? round((cx - fw / 2) / (1 - fw)) : 0.5,
    y: canY ? round((cy - fh / 2) / (1 - fh)) : 0.5,
  });

  const keys: FramingKeyframe[] = [];
  const push = (t: number, cx: number, cy: number) => {
    const pos = toFraming(cx, cy);
    const previous = keys[keys.length - 1];
    let time = clamp(t, options.start, options.end);
    if (previous && time <= previous.t + 0.01) {
      // Deux mouvements rapprochés : le point de départ du second est déjà la position atteinte.
      if (previous.x === pos.x && previous.y === pos.y) return;
      time = previous.t + 0.02;
    }
    if (previous && time > options.end) {
      // Plus de place avant la fin de l'extrait : on corrige le dernier point.
      if (previous.t >= options.end - 0.02) {
        Object.assign(previous, pos);
        return;
      }
      time = options.end;
    }
    keys.push({ t: round(time), ...pos });
  };

  let cur = { x: xs[0], y: ys[0] };
  push(options.start, cur.x, cur.y);
  let outside = 0;
  let moves = 0;
  for (let i = 1; i < samples.length; i++) {
    const away = Math.abs(xs[i] - cur.x) > settings.deadZone * fw || Math.abs(ys[i] - cur.y) > settings.deadZone * fh;
    outside = away ? outside + 1 : 0;
    if (outside < settings.confirm) continue;

    // Le visage est sorti de la zone depuis l'image j : on bouge à partir de là (l'analyse se fait après coup).
    const j = i - settings.confirm + 1;
    const jump = Math.hypot(raw[j].x - raw[j - 1].x, raw[j].y - raw[j - 1].y);
    const target = { x: xs[i], y: ys[i] };
    if (jump > settings.cutJump) {
      // Changement de plan : coupe au milieu des deux images.
      const cut = (samples[j - 1].t + samples[j].t) / 2;
      push(cut - settings.cutSeconds / 2, cur.x, cur.y);
      push(cut + settings.cutSeconds / 2, target.x, target.y);
    } else {
      const from = samples[j - 1].t;
      push(from, cur.x, cur.y);
      push(from + settings.panSeconds, target.x, target.y);
    }
    cur = target;
    outside = 0;
    moves++;
  }

  if (keys.length <= 1 || moves === 0) {
    const { x, y } = keys[0];
    return { ok: true, framing: { mode: "manual", x, y }, coverage, moves: 0 };
  }
  const merged = mergeShortHolds(keys);
  return { ok: true, framing: { mode: "manual", x: merged[0].x, y: merged[0].y, keyframes: merged }, coverage, moves };
}

const sign = (v: number) => (Math.abs(v) < 1e-9 ? 0 : Math.sign(v));

/**
 * Personne qui marche : au lieu d'une suite « glisse, s'arrête, glisse », on enchaîne les
 * glissements dans le même sens (pause de moins d'1 s retirée). Les coupes ne sont pas touchées.
 */
export function mergeShortHolds(keys: FramingKeyframe[]): FramingKeyframe[] {
  const out: FramingKeyframe[] = [keys[0]];
  for (let i = 1; i < keys.length; i++) {
    const k = keys[i];
    const prev = out[out.length - 1];
    const before = out[out.length - 2];
    const next = keys[i + 1];
    const isHold = k.x === prev.x && k.y === prev.y;
    if (
      isHold &&
      before &&
      next &&
      k.t - prev.t < 1 &&
      next.t - k.t > 0.1 && // le mouvement suivant n'est pas une coupe
      prev.t - before.t > 0.1 && // ni le précédent
      sign(prev.x - before.x) === sign(next.x - k.x) &&
      sign(prev.y - before.y) === sign(next.y - k.y)
    ) {
      continue;
    }
    out.push(k);
  }
  return out;
}
