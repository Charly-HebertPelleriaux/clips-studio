/**
 * Placement automatique de l'accroche : analyse TOUT son temps d'affichage, image par image, puis
 * choisit la place et la taille qui gênent le moins ce qu'on doit voir.
 *
 * 1. On échantillonne l'affichage (toutes les 0,25 s du clip monté, silences retirés ; les 3
 *    premières secondes, lues en premier et servant de miniature, comptent double).
 * 2. Pour chaque image : ce qui est montré (plan du montage ou B-Roll) donne des ZONES À ÉVITER,
 *    en fractions de l'image finale, chacune avec un poids :
 *    - visages (personnes repérées, visage du streamer dans la webcam) : très fort ;
 *    - webcam entière en Gameplay / Screen Share (réactions du streamer) : léger, empêche une
 *      grosse accroche de la recouvrir ;
 *    - centre de l'action (jeu, écran montré), sujet sans visage repéré, B-Roll : moyen ;
 *    - sous-titres affichés à cet instant : fort ;
 *    - interface de TikTok / Reels / Shorts (haut, bas, boutons à droite) : moyen.
 *    Et une PLACE IDÉALE : la jonction webcam / écran en écran partagé, le trait du milieu avec
 *    plusieurs personnes, le haut habituel sinon.
 * 3. Chaque candidat (hauteur × taille du texte, de 100 % à 70 %) reçoit un coût : part de chaque
 *    zone couverte × son poids, plus l'éloignement de la place idéale, moyennés sur toutes les
 *    images, plus un petit coût quand on réduit le texte. Le moins coûteux gagne.
 * La place est la même pendant tout l'affichage (l'accroche ne saute pas, demande du 14/11).
 * Calcul pur (tests/overlays.test.ts) : même résultat dans l'aperçu et l'export.
 */
import { activeBroll } from "../broll/plan";
import { isCamMode, isPeopleMode, type Clip, type CompositionSegment, type PlanPerson, type Rect } from "../edit-plan";
import { CAM_FACE_BOTTOM_DEFAULT, camBand, mainRectAt, PEOPLE_CELLS, seatPeople, segmentIndexAt } from "../montage/geometry";
import { outputToSource, sourceToOutput } from "../tighten";

/** Écart minimal entre le bas du visage du streamer et l'accroche (part de la hauteur). */
export const HOOK_FACE_GAP = 0.02;

/** Haut habituel de l'accroche (part de la hauteur) : 12 % en vertical, 8 % en paysage. */
export const hookUsualTop = (W: number, H: number) => (W < H ? 0.12 : 0.08);

/**
 * Place choisie : centre vertical du bloc (part de la hauteur) et échelle du texte (1 = taille
 * normale). `stable` faux : aucune place fixe ne convient à tout le clip (cadrages trop
 * différents) ; l'accroche automatique n'est alors pas affichée.
 */
export interface HookPlacement {
  cy: number;
  scale: number;
  stable: boolean;
}

/**
 * Zone à ne pas couvrir. `per` : coût rapporté à la zone (part cachée) ou au bloc (part de
 * l'accroche posée dessus). `tolerance` : part de la zone que l'accroche ne doit jamais cacher
 * (visage, sujet) ; au-delà, l'image est mal servie par cette place.
 */
interface Zone extends Rect {
  weight: number;
  per: "zone" | "block";
  tolerance?: number;
}

/**
 * Ce que montre une image : zones à éviter et place idéale (`top` : `at` est le haut du bloc, sinon
 * son centre). `junction` : Gameplay ou Screen Share, l'accroche doit être centrée sur cette jonction.
 */
interface Frame {
  zones: Zone[];
  ideal: { at: number; top: boolean; pull?: number };
  junction?: number;
  weight: number;
}

const WEIGHT = {
  face: 20,
  streamer: 1.5,
  action: 3,
  subject: 4,
  broll: 2,
  captions: 8,
  ui: 3,
  /** Éloignement de la place idéale (proportionnel, plafonné à 10 % de la hauteur et au-delà). */
  ideal: 2,
  /** Réduction du texte (coût de 70 % : 0,9). */
  shrink: 3,
};
const SCALES = [1, 0.9, 0.8, 0.7];
/** Sur la jonction, la hauteur est imposée : seul le texte peut rapetisser pour dégager le visage. */
const JUNCTION_SCALES = [1, 0.9, 0.8, 0.7, 0.6];
/** Part d'un visage (cheveux compris) que l'accroche peut toucher ; d'un sujet supposé (sans visage repéré : simple estimation, donc tolérance large). */
const FACE_TOLERANCE = 0.05;
const SUBJECT_TOLERANCE = 0.5;
/** Part des sous-titres que l'accroche peut toucher. */
const CAPTIONS_TOLERANCE = 0.1;
/** Gameplay / Screen Share : le bloc doit toucher le trait de la jonction, à cet écart près (part de la hauteur). */
const JUNCTION_TOLERANCE = 0.02;
/** Au-delà de cette part de l'affichage mal servie par la meilleure place fixe : pas d'accroche. */
const MAX_UNSERVED = 0.25;
const IDEAL_RANGE = 0.1;
const STEP_SECONDS = 0.25;
const MAX_SAMPLES = 240;
const READ_SECONDS = 3;
const READ_WEIGHT = 2;
const GRID = 0.005;
/** B-Roll : contenu inconnu, pas de place préférée (l'accroche reste plutôt où l'attendent les autres plans). */
const BROLL_PULL = 0.25;

const zone = (r: Rect, weight: number, per: Zone["per"] = "zone", tolerance?: number): Zone => ({ ...r, weight, per, ...(tolerance ? { tolerance } : {}) });
const faceZone = (r: Rect, weight = WEIGHT.face) => zone(r, weight, "zone", FACE_TOLERANCE);

/** Partie de `r` (fractions de la source) visible dans `src`, ramenée à sa place à l'écran (`panel`). */
function through(r: Rect, src: Rect, panel: Rect): Rect | null {
  const x0 = Math.max(r.x, src.x);
  const x1 = Math.min(r.x + r.w, src.x + src.w);
  const y0 = Math.max(r.y, src.y);
  const y1 = Math.min(r.y + r.h, src.y + src.h);
  if (x1 <= x0 || y1 <= y0) return null;
  return {
    x: panel.x + ((x0 - src.x) / src.w) * panel.w,
    y: panel.y + ((y0 - src.y) / src.h) * panel.h,
    w: ((x1 - x0) / src.w) * panel.w,
    h: ((y1 - y0) / src.h) * panel.h,
  };
}

/** Tête entière (cheveux, menton) autour d'un visage repéré. */
const head = (p: Pick<PlanPerson, "cx" | "cy" | "w" | "h">): Rect => ({ x: p.cx - p.w * 0.7, y: p.cy - p.h * 0.8, w: p.w * 1.4, h: p.h * 1.4 });

/** Dans un panneau, zone relative (fractions du panneau) → fractions de l'image. */
const inPanel = (p: Rect, x: number, y: number, w: number, h: number): Rect => ({ x: p.x + x * p.w, y: p.y + y * p.h, w: w * p.w, h: h * p.h });

/** Sujet probable quand aucun visage n'est repéré : centre, sous le haut habituel de l'accroche. */
const SUBJECT = [0.25, 0.24, 0.5, 0.4] as const;

/** Zones et place idéale d'une image du plan `seg` (null : recadrage simple, sans montage). */
function segmentFrame(clip: Clip, seg: CompositionSegment | null, t: number, usual: number, aspect: number): Omit<Frame, "weight"> {
  const top = { at: usual, top: true };
  if (!seg) return { zones: [zone(inPanel({ x: 0, y: 0, w: 1, h: 1 }, ...SUBJECT), WEIGHT.subject, "zone", SUBJECT_TOLERANCE)], ideal: top };

  if (isCamMode(seg.mode)) {
    const band = camBand(seg).height;
    const inCam = Math.min(1, Math.max(0, seg.camFaceBottom ?? clip.composition?.camFaceBottom ?? CAM_FACE_BOTTOM_DEFAULT));
    const screen = { x: 0, y: band, w: 1, h: 1 - band };
    return {
      zones: [
        faceZone({ x: 0.2, y: 0, w: 0.6, h: band * inCam + HOOK_FACE_GAP }),
        zone({ x: 0, y: 0, w: 1, h: band }, WEIGHT.streamer),
        zone(inPanel(screen, 0.2, 0.25, 0.6, 0.5), WEIGHT.action),
      ],
      ideal: { at: band, top: false },
      junction: band,
    };
  }

  if (isPeopleMode(seg.mode)) {
    const cells = PEOPLE_CELLS[seg.mode];
    const seated = seg.persons && seg.people?.length === cells.length ? seatPeople(seg.mode, seg.persons) : null;
    const zones = cells.map((cell, i) => {
      const face = seated && seg.people ? through(head(seated[i]), seg.people[i], cell) : null;
      return faceZone(face ?? inPanel(cell, 0.3, 0.15, 0.4, 0.45));
    });
    return { zones, ideal: { at: 0.5, top: false } };
  }

  // Plein écran, carré flouté, image entière : un seul panneau.
  // shortcut: image entière (fit) supposée en 16:9 (la taille de la source n'est pas dans le clip), à mesurer si des sources verticales passent en « fit ».
  // Image ajustée : seg.main (toute l'image, ou l'image utile sans les bandes noires).
  const panelH = seg.mode === "square" ? aspect : seg.mode === "fit" ? Math.min(1, aspect * (9 / 16) * (seg.main.h / seg.main.w)) : 1;
  const panel = { x: 0, y: (1 - panelH) / 2, w: 1, h: panelH };
  const src = seg.mode === "fit" ? seg.main : mainRectAt(seg, t);
  const faces = (seg.persons ?? [])
    .map((p) => {
      const r = through(head(p), src, panel);
      return r && faceZone(r, WEIGHT.face * (0.4 + 0.6 * Math.min(1, Math.max(0, p.presence))));
    })
    .filter((z): z is Zone => z !== null);
  if (faces.length) return { zones: faces, ideal: top };
  const action = seg.scene === "screen";
  return {
    zones: [action ? zone(inPanel(panel, 0.2, 0.25, 0.6, 0.5), WEIGHT.action) : zone(inPanel(panel, ...SUBJECT), WEIGHT.subject, "zone", SUBJECT_TOLERANCE)],
    ideal: top,
  };
}

/** Images analysées pendant l'affichage de l'accroche. */
function framesOf(clip: Clip, W: number, H: number, captions: Rect | null): Frame[] {
  const usual = hookUsualTop(W, H);
  const aspect = W / H;
  const shownEnd = clip.hook?.duration == null ? clip.end : Math.min(clip.end, clip.start + clip.hook.duration);
  const length = Math.max(0, sourceToOutput(clip, shownEnd));
  const n = Math.max(1, Math.min(MAX_SAMPLES, Math.ceil(length / STEP_SECONDS)));
  const ui: Zone[] =
    W < H
      ? [
          zone({ x: 0, y: 0, w: 1, h: 0.06 }, WEIGHT.ui, "block"),
          zone({ x: 0, y: 0.8, w: 1, h: 0.2 }, WEIGHT.ui, "block"),
          zone({ x: 0.86, y: 0.45, w: 0.14, h: 0.35 }, WEIGHT.ui, "block"),
        ]
      : [];
  const segs = clip.composition?.segments.length ? clip.composition : null;
  const frames: Frame[] = [];
  for (let k = 0; k < n; k++) {
    const out = (k * length) / n;
    const t = outputToSource(clip, out);
    const seg = segs ? segs.segments[segmentIndexAt(segs, t)] : null;
    const base: Omit<Frame, "weight"> = activeBroll(clip, t)
      ? { zones: [zone({ x: 0.15, y: 0.25, w: 0.7, h: 0.5 }, WEIGHT.broll)], ideal: { at: usual, top: true, pull: BROLL_PULL } }
      : segmentFrame(clip, seg, t, usual, aspect);
    const talking = captions && clip.subtitles?.cues.some((c) => t >= c.start && t < c.end);
    frames.push({
      ...base,
      zones: [...base.zones, ...ui, ...(talking ? [zone(captions, WEIGHT.captions, "zone", CAPTIONS_TOLERANCE)] : [])],
      weight: out < READ_SECONDS ? READ_WEIGHT : 1,
    });
  }
  return frames;
}

const overlap = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

const blockAt = (w: number, h: number, cy: number): Rect => ({ x: (1 - w) / 2, y: cy - h / 2, w, h });

/** Coût d'un bloc `w` × `h` centré horizontalement, de centre vertical `cy` (fractions de l'image). */
function cost(frames: Frame[], w: number, h: number, cy: number): number {
  const block = blockAt(w, h, cy);
  let sum = 0;
  let weights = 0;
  for (const f of frames) {
    let c = 0;
    for (const z of f.zones) {
      const o = overlap(block, z);
      if (o > 0) c += (z.weight * o) / (z.per === "zone" ? z.w * z.h : w * h);
    }
    const ideal = f.ideal.top ? f.ideal.at + h / 2 : f.ideal.at;
    c += WEIGHT.ideal * (f.ideal.pull ?? 1) * Math.min(1, Math.abs(cy - ideal) / IDEAL_RANGE);
    sum += c * f.weight;
    weights += f.weight;
  }
  return sum / weights;
}

/**
 * Part de l'affichage (pondérée) mal servie par cette place : un visage ou un sujet trop caché, ou,
 * en Gameplay / Screen Share, l'accroche qui n'est pas sur la jonction de l'image.
 */
function unserved(frames: Frame[], w: number, h: number, cy: number): number {
  const block = blockAt(w, h, cy);
  let bad = 0;
  let weights = 0;
  for (const f of frames) {
    weights += f.weight;
    const offJunction = f.junction !== undefined && (block.y > f.junction + JUNCTION_TOLERANCE + 1e-9 || block.y + h < f.junction - JUNCTION_TOLERANCE - 1e-9);
    if (offJunction || f.zones.some((z) => z.tolerance !== undefined && overlap(block, z) > z.tolerance * z.w * z.h)) bad += f.weight;
  }
  return bad / weights;
}

/**
 * Place de l'accroche automatique du clip, sur une image W × H, décidée sur tout son affichage.
 * - Gameplay / Screen Share la plupart du temps : sur la jonction webcam / écran (celle de
 *   la disposition la plus présente), jamais ailleurs : centrée sur le trait, sinon descendue jusqu'à
 *   être posée juste dessous ; le texte rapetisse pour dégager le visage du streamer.
 * - Sinon : la hauteur et la taille les moins gênantes (coût ci-dessus).
 * - `stable` faux quand même la meilleure place fixe dessert plus d'un quart de l'affichage
 *   (cadrages trop différents : jonctions à des hauteurs différentes, visage à l'endroit de la
 *   jonction dans les autres plans…) : pas d'accroche automatique plutôt qu'une accroche mal placée.
 * `block(scale)` : taille du bloc (fractions de l'image) à cette échelle du texte ; `captions` :
 * zone des sous-titres (fractions), s'il y en a ; `edge` : marge à garder avec les bords (part de la hauteur).
 */
export function autoHookPlacement(
  clip: Clip,
  W: number,
  H: number,
  block: (scale: number) => { w: number; h: number },
  captions: Rect | null,
  edge: number,
): HookPlacement {
  const frames = framesOf(clip, W, H, captions);
  const total = frames.reduce((n, f) => n + f.weight, 0);
  // Jonction la plus présente (Gameplay et Screen Share n'ont pas la même) et part de l'affichage en écran partagé.
  const junctions = new Map<number, number>();
  for (const f of frames) if (f.junction !== undefined) junctions.set(f.junction, (junctions.get(f.junction) ?? 0) + f.weight);
  const [junction, junctionWeight] = [...junctions].reduce((a, b) => (b[1] > a[1] ? b : a), [NaN, 0]);
  const camShare = [...junctions.values()].reduce((n, w) => n + w, 0) / total;

  type Choice = HookPlacement & { cost: number; unserved: number };
  const search = (scales: number[], heights: (h: number, lo: number, hi: number) => number[]): Choice | null => {
    let best: Choice | null = null;
    for (const scale of scales) {
      const { w, h } = block(scale);
      const lo = edge + h / 2;
      const hi = 1 - edge - h / 2;
      if (hi < lo) continue;
      for (const cy of heights(h, lo, hi)) {
        const c = cost(frames, w, h, cy) + WEIGHT.shrink * (1 - scale);
        if (!best || c < best.cost - 1e-9) best = { cy, scale, cost: c, unserved: unserved(frames, w, h, cy), stable: true };
      }
    }
    return best;
  };
  const choices: Choice[] = [];
  // 1. Sur la jonction, et seulement sur elle : centrée sur le trait (préférée), ou descendue au plus
  //    jusqu'à être posée juste dessous (bord haut sur le trait), quand le visage est bas dans la webcam.
  if (junctionWeight > 0) {
    const onJunction = search(JUNCTION_SCALES, (h, lo, hi) => {
      const ys: number[] = [];
      for (let y = junction; y <= junction + h / 2 + 1e-9; y += GRID) ys.push(y);
      ys.push(junction + h / 2);
      return ys.filter((y) => y >= lo && y <= hi);
    });
    if (onJunction) choices.push(onJunction);
  }
  // 2. Place libre, quand l'écran partagé n'est pas majoritaire.
  if (camShare < 0.5) {
    const free = search(SCALES, (h, lo, hi) => {
      const ys = new Set<number>();
      for (let y = lo; y <= hi + 1e-9; y += GRID) ys.add(y);
      for (const f of frames) ys.add(Math.min(hi, Math.max(lo, f.ideal.top ? f.ideal.at + h / 2 : f.ideal.at)));
      return [...ys];
    });
    if (free) choices.push(free);
  }
  if (!choices.length) return { cy: 0.5, scale: 1, stable: false };
  // Une place qui sert tout le clip d'abord ; entre deux, la moins gênante ; sinon la moins mauvaise.
  const ok = choices.filter((c) => c.unserved <= MAX_UNSERVED + 1e-9);
  const pick = ok.length
    ? ok.reduce((a, b) => (b.cost < a.cost ? b : a))
    : choices.reduce((a, b) => (b.unserved < a.unserved ? b : a));
  return { cy: pick.cy, scale: pick.scale, stable: ok.length > 0 };
}
