/**
 * Réactions visuelles : sourire, rire, surprise, bouche ouverte, expression de choc, réaction
 * émotionnelle visible, mouvement soudain. Ce sont des INDICES OBSERVABLES sur l'image (forme de la
 * bouche, des sourcils, des yeux, mouvement), jamais une certitude sur ce que ressent la personne,
 * et jamais une identification : on ne garde ni image, ni repère du visage, ni empreinte, seulement
 * quelques nombres par instant (position et taille approximatives du visage, 6 indices d'expression).
 *
 * 1. Où regarder (`planReactionSamples`) : seulement dans les passages candidats du préclassement
 *    (les plus intéressants d'abord), quelques images chacun, en priorité là où une réaction est
 *    probable : ouverture du passage, juste après un son marquant (rire, cri, surprise, bruit de
 *    jeu…), juste après la fin d'une phrase ; puis une image toutes les 3 s, par paires à 0,5 s
 *    d'écart (pour mesurer un mouvement et confirmer une expression). Nombre total d'images plafonné.
 * 2. Le repérage (lib/video/reaction-detection.ts, dans le navigateur) réutilise le repérage des
 *    visages existant (BlazeFace, lib/video/face-detection.ts) puis confie chaque visage, agrandi,
 *    à MediaPipe Face Landmarker, qui donne des coefficients d'expression (« blendshapes ») ;
 *    ils sont réduits ici à 6 indices (`expressionIndices`). Le résultat (`ReactionTrack`) est gardé
 *    avec la transcription : la même vidéo n'est jamais analysée deux fois.
 * 3. `analyzeReactions` compare chaque visage à l'expression habituelle dans la vidéo (médiane) et
 *    en tire des événements, un seul type par instant (le plus fort) ; une expression presque
 *    permanente (quelqu'un qui sourit tout le temps) compte peu.
 * 4. `reactionSignal` lit un passage avec la transcription et les sons reconnus : une surprise
 *    juste après un son marquant, un sourire accompagné de rires entendus, une réaction sans
 *    paroles… donnent quelques points, plafonnés. Ces points RENFORCENT un passage déjà intéressant
 *    (préclassement, note finale) : une réaction isolée ne crée jamais de clip à elle seule.
 *
 * Sans modèle (non installé, navigateur trop ancien) ou sans visage, rien ne change.
 * Calcul pur (tests/reactions.test.ts).
 */
import { analyzeSounds, validTrack as validSoundTrack, type SoundFamily, type SoundTrack } from "../audio/sound-events";
import type { Loudness } from "../video/loudness";
import type { TranscriptWord } from "./transcript";

// ---------- Indices d'expression ----------

/** Indices gardés pour chaque visage, dans cet ordre (0 à 100). */
export const EXPRESSIONS = ["smile", "jaw", "brow", "eyes", "squint", "frown"] as const;
export type Expression = (typeof EXPRESSIONS)[number];
const I = { smile: 0, jaw: 1, brow: 2, eyes: 3, squint: 4, frown: 5 } as const;

const avg = (s: Record<string, number>, a: string, b: string) => ((s[a] ?? 0) + (s[b] ?? 0)) / 2;
const pct = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 100);

/**
 * Coefficients d'expression de MediaPipe (52 « blendshapes », 0 à 1, noms anglais du modèle) →
 * 6 indices (0 à 100) : sourire (coins de la bouche), bouche ouverte (mâchoire), sourcils levés,
 * yeux écarquillés, plissement des yeux et des joues (rire franc), froncement (sourcils baissés,
 * coins de la bouche vers le bas).
 */
export function expressionIndices(scores: Record<string, number>): number[] {
  return [
    pct(avg(scores, "mouthSmileLeft", "mouthSmileRight")),
    pct(scores.jawOpen ?? 0),
    pct(Math.max(scores.browInnerUp ?? 0, avg(scores, "browOuterUpLeft", "browOuterUpRight"))),
    pct(avg(scores, "eyeWideLeft", "eyeWideRight")),
    pct(Math.max(avg(scores, "cheekSquintLeft", "cheekSquintRight"), avg(scores, "eyeSquintLeft", "eyeSquintRight"))),
    pct(Math.max(avg(scores, "mouthFrownLeft", "mouthFrownRight"), avg(scores, "browDownLeft", "browDownRight"))),
  ];
}

// ---------- Piste des réactions (gardée avec la transcription) ----------

/** Un visage à un instant : centre et hauteur (fractions de l'image), indices d'expression. */
export interface FaceReading {
  x: number;
  y: number;
  h: number;
  /** Indices d'expression (ordre de EXPRESSIONS), 0 à 100. */
  e: number[];
}

export interface ReactionFrame {
  /** Instant dans la vidéo (s). */
  t: number;
  /** Visages lisibles (deux au plus, les plus grands). */
  faces: FaceReading[];
  /** Changement de l'image depuis l'image précédente, si elle date de 1,2 s au plus (0 à 100). */
  motion?: number;
  /** Changement de plan entre les deux images (le mouvement n'a alors aucun sens). */
  cut?: boolean;
}

export interface ReactionStats {
  /** Chargement des modèles (ms), 0 s'ils étaient déjà prêts. */
  loadMs: number;
  /** Durée totale (ms), lecture des images comprise. */
  totalMs: number;
  /** Images lues, images avec au moins un visage lisible, visages confiés au modèle d'expression. */
  frames: number;
  faceFrames: number;
  landmarks: number;
  /** Arrêt avant la fin : temps maximal atteint, ou aucun visage dans les premières images. */
  stopped?: "time" | "no-face";
}

export interface ReactionTrack {
  version: 1;
  model: "face_landmarker";
  /** Passages réellement examinés [début, fin] (s) : ailleurs, on ne sait rien (≠ « aucune réaction »). */
  windows: [number, number][];
  frames: ReactionFrame[];
  stats?: ReactionStats;
}

/** Piste lue depuis le cache : forme vérifiée (une donnée abîmée est ignorée, jamais une erreur). */
export function validReactions(v: unknown): v is ReactionTrack {
  const r = v as ReactionTrack | null;
  return Boolean(
    r &&
      r.version === 1 &&
      Array.isArray(r.windows) &&
      Array.isArray(r.frames) &&
      r.frames.every((f) => f && Number.isFinite(f.t) && Array.isArray(f.faces) && f.faces.every((x) => Array.isArray(x?.e) && x.e.length === EXPRESSIONS.length)),
  );
}

// ---------- Où regarder ----------

/** Réglages du choix des images (hypothèses explicites : moins d'images = analyse plus rapide). */
export const PLAN = {
  /** Images au plus pour toute la vidéo. */
  budget: 360,
  /** Images par passage : au moins (sinon le passage n'est pas examiné), au plus. */
  minPerWindow: 8,
  maxPerWindow: 24,
  /** Ouverture du passage : instants examinés (s après le début). */
  opening: [0.4, 1.2, 2.2],
  /** Après un son marquant : instants autour de son plus fort (s). */
  aroundSound: [-0.2, 0.7],
  /** Après la fin d'une phrase suivie d'une pause d'au moins `pause` s : instants après la fin (s). */
  afterSentence: [0.4, 1.1],
  pause: 0.6,
  /** Grille régulière : une paire d'images (à `pair` s d'écart) toutes les `grid` s. */
  grid: 3,
  pair: 0.5,
  /** Deux instants plus proches que ceci n'en font qu'un. */
  dedupe: 0.3,
};

/** Sons qui appellent une réaction (on regarde juste après). */
const CALLS_FOR_REACTION: SoundFamily[] = ["laughter", "applause", "cheering", "scream", "surprise", "game", "unusual"];

export interface ReactionPlanWindow {
  start: number;
  end: number;
  /** Instants à examiner, dans l'ordre. */
  times: number[];
}

export interface ReactionPlan {
  windows: ReactionPlanWindow[];
  total: number;
}

/**
 * Instants à examiner dans les passages `windows` (du plus intéressant au moins intéressant) :
 * priorité à l'ouverture, aux sons marquants et aux fins de phrase, puis grille régulière ; nombre
 * d'images plafonné par passage et pour toute la vidéo. Les passages en trop ne sont pas examinés.
 */
export function planReactionSamples(
  windows: { start: number; end: number }[],
  words: TranscriptWord[],
  sounds?: SoundTrack,
  settings = PLAN,
): ReactionPlan {
  const usable = windows.filter((w) => w.end - w.start >= 2);
  const n = Math.min(usable.length, Math.floor(settings.budget / settings.minPerWindow));
  if (n === 0) return { windows: [], total: 0 };
  const per = Math.max(settings.minPerWindow, Math.min(settings.maxPerWindow, Math.floor(settings.budget / n)));
  const events = sounds && validSoundTrack(sounds) ? analyzeSounds(sounds).events.filter((e) => CALLS_FOR_REACTION.includes(e.family) && !e.ambient) : [];
  const out: ReactionPlanWindow[] = [];
  /** Instants déjà prévus (passages qui se chevauchent) : une même image n'est jamais lue deux fois. */
  const planned: number[] = [];
  let total = 0;
  for (const w of usable.slice(0, n)) {
    const cap = Math.min(per, settings.budget - total);
    if (cap < settings.minPerWindow) break;
    const times: number[] = [];
    const add = (t: number) => {
      if (times.length >= cap || t < w.start || t >= w.end) return;
      if (times.some((x) => Math.abs(x - t) < settings.dedupe) || planned.some((x) => Math.abs(x - t) < settings.dedupe)) return;
      times.push(Math.round(t * 100) / 100);
    };
    for (const o of settings.opening) add(w.start + o);
    for (const e of events) if (e.peak >= w.start && e.peak < w.end) for (const d of settings.aroundSound) add(e.peak + d);
    for (let i = 0; i < words.length - 1; i++) {
      const word = words[i];
      if (word.end < w.start || word.end >= w.end) continue;
      if (words[i + 1].start - word.end >= settings.pause) for (const d of settings.afterSentence) add(word.end + d);
    }
    for (let t = w.start + settings.grid; t < w.end; t += settings.grid) {
      add(t);
      add(t + settings.pair);
    }
    times.sort((a, b) => a - b);
    planned.push(...times);
    out.push({ start: w.start, end: w.end, times });
    total += times.length;
  }
  return { windows: out, total };
}

// ---------- Événements ----------

export type ReactionKind = "laugh" | "shock" | "surprise" | "smile" | "mouthOpen" | "emotion" | "motion";
/** Un seul type par visage et par instant : le plus marquant d'abord. */
const FACE_KINDS: ReactionKind[] = ["laugh", "shock", "surprise", "smile", "mouthOpen", "emotion"];

/** Seuils (indices 0 à 100) : valeurs de départ, à ajuster avec la page Diagnostic. */
export const REACTION_SETTINGS = {
  /** Visage plus petit que ceci (fraction de la hauteur de l'image) : expression trop peu lisible. */
  minFace: 0.05,
  /** Expression habituelle par défaut (si trop peu de visages pour la mesurer). */
  defaultBase: [12, 8, 15, 10, 15, 10],
  /** Visages lus nécessaires pour mesurer l'expression habituelle de la vidéo. */
  minReadings: 6,
  smile: { min: 45, rise: 20, strong: 70 },
  laugh: { smile: 45, jaw: 25, squint: 30, rise: 15, strong: 60 },
  surprise: { brow: 40, rise: 20, eyesOrJaw: 25, maxSmile: 40, speaking: 10 },
  shock: { brow: 40, jaw: 40, maxSmile: 30, rise: 20, speakingJaw: 55 },
  mouthOpen: { jaw: 40, rise: 25 },
  emotion: { frown: 40, rise: 20, change: 70 },
  /** Mouvement : au moins `min` et `ratio` fois le mouvement habituel de la vidéo. */
  motion: { min: 8, ratio: 3, headJump: 0.15 },
  /** Mêmes réactions séparées de moins de tant de secondes : un seul événement. */
  merge: 1.6,
  /** Au-delà de cette part des visages lus, une expression est habituelle (aucune valeur de réaction). */
  habitual: 0.35,
  /** Écart maximal entre deux images pour mesurer un mouvement ou un changement d'expression (s). */
  pairGap: 1.2,
};

export interface ReactionEvent {
  kind: ReactionKind;
  start: number;
  end: number;
  /** Instant le plus marqué. */
  peak: number;
  /** Force de l'indice (0 à 1). */
  strength: number;
  /** Personne qui ne parle pas à cet instant (réaction sans paroles). */
  silent: boolean;
  /** Hauteur du visage (fraction de l'image) : petit visage = indice moins sûr. */
  face?: number;
  /** Images où la réaction est vue. */
  frames: number;
}

export interface ReactionAnalysis {
  events: ReactionEvent[];
  /** Expression habituelle de la vidéo (médiane de chaque indice). */
  base: number[];
  /** Part des visages lus (ou des paires d'images, pour le mouvement) où chaque réaction est vue. */
  share: Partial<Record<ReactionKind, number>>;
  /** Poids de chaque réaction dans cette vidéo (1 : rare, donc marquante ; 0 : habituelle). */
  salience: Partial<Record<ReactionKind, number>>;
  readings: number;
}

/** La personne parle-t-elle à l'instant `t` ? (mot en cours, à 0,15 s près) */
export function speakingAt(words: TranscriptWord[], t: number): boolean {
  let lo = 0;
  let hi = words.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (words[mid].end + 0.15 < t) lo = mid + 1;
    else hi = mid;
  }
  return lo < words.length && words[lo].start - 0.15 <= t;
}

const median = (values: number[]) => {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

/** Réaction lue sur un visage (ou null), et sa force (0 à 1). */
export function faceReaction(
  e: number[],
  base: number[],
  ctx: { speaking: boolean; previous?: number[] },
  s = REACTION_SETTINGS,
): { kind: ReactionKind; strength: number } | null {
  const v = (k: Expression) => e[I[k]];
  const d = (k: Expression) => e[I[k]] - base[I[k]];
  const smile = v("smile");
  const jaw = v("jaw");
  const brow = v("brow");
  if (smile >= s.laugh.smile && jaw >= s.laugh.jaw && v("squint") >= s.laugh.squint && d("smile") >= s.laugh.rise) {
    return { kind: "laugh", strength: Math.min(1, (smile + jaw + v("squint")) / 3 / 70) };
  }
  if (
    brow >= s.shock.brow &&
    d("brow") >= s.shock.rise &&
    smile < s.shock.maxSmile &&
    jaw >= (ctx.speaking ? s.shock.speakingJaw : s.shock.jaw)
  ) {
    return { kind: "shock", strength: Math.min(1, (brow + jaw + v("eyes")) / 3 / 60) };
  }
  const browMin = s.surprise.brow + (ctx.speaking ? s.surprise.speaking : 0);
  if (brow >= browMin && d("brow") >= s.surprise.rise && smile < s.surprise.maxSmile && (v("eyes") >= s.surprise.eyesOrJaw || jaw >= s.surprise.eyesOrJaw)) {
    return { kind: "surprise", strength: Math.min(1, (brow + Math.max(v("eyes"), jaw)) / 2 / 60) };
  }
  if (smile >= s.smile.min && d("smile") >= s.smile.rise) return { kind: "smile", strength: Math.min(1, smile / 80) };
  if (!ctx.speaking && jaw >= s.mouthOpen.jaw && d("jaw") >= s.mouthOpen.rise) return { kind: "mouthOpen", strength: Math.min(1, jaw / 70) };
  if (v("frown") >= s.emotion.frown && d("frown") >= s.emotion.rise) return { kind: "emotion", strength: Math.min(1, v("frown") / 70) };
  // Visage qui change nettement d'expression entre deux images proches (sans type précis).
  if (ctx.previous && !ctx.speaking) {
    const change = e.reduce((sum, x, k) => sum + Math.abs(x - ctx.previous![k]), 0);
    if (change >= s.emotion.change) return { kind: "emotion", strength: Math.min(1, change / 140) };
  }
  return null;
}

/** Nombre d'images minimal par réaction, sauf si elle est très nette (une seule suffit alors). */
function confirmed(kind: ReactionKind, frames: number, strength: number, s = REACTION_SETTINGS): boolean {
  switch (kind) {
    case "smile":
      return frames >= 2 || strength * 80 >= s.smile.strong;
    case "laugh":
      return frames >= 2 || strength * 70 >= s.laugh.strong;
    case "mouthOpen":
    case "emotion":
      return frames >= 2;
    default:
      return true;
  }
}

const cache = new WeakMap<ReactionTrack, WeakMap<TranscriptWord[], ReactionAnalysis>>();

/** Événements de la piste (calculés une fois par piste et par transcription). */
export function analyzeReactions(track: ReactionTrack, words: TranscriptWord[]): ReactionAnalysis {
  let byWords = cache.get(track);
  if (!byWords) {
    byWords = new WeakMap();
    cache.set(track, byWords);
  }
  const hit = byWords.get(words);
  if (hit) return hit;
  const result = computeReactions(track, words);
  byWords.set(words, result);
  return result;
}

function computeReactions(track: ReactionTrack, words: TranscriptWord[], s = REACTION_SETTINGS): ReactionAnalysis {
  const frames = [...track.frames].sort((a, b) => a.t - b.t);
  const readings = frames.flatMap((f) => f.faces.filter((x) => x.h >= s.minFace));
  const base =
    readings.length >= s.minReadings ? EXPRESSIONS.map((_, k) => median(readings.map((r) => r.e[k]))) : [...s.defaultBase];

  // 1. Réaction de chaque visage, à chaque instant (un seul type : le plus marquant).
  type Hit = { t: number; kind: ReactionKind; strength: number; silent: boolean; face?: number };
  const hits: Hit[] = [];
  const counts = new Map<ReactionKind, number>();
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const prev = frames[i - 1];
    const close = prev && f.t - prev.t <= s.pairGap && !f.cut;
    const speaking = speakingAt(words, f.t);
    for (const face of f.faces) {
      if (face.h < s.minFace) continue;
      // Même visage à l'image précédente (position proche) : pour mesurer un changement d'expression.
      const before = close ? prev.faces.find((p) => Math.abs(p.x - face.x) < 0.12 && Math.abs(p.y - face.y) < 0.12) : undefined;
      const r = faceReaction(face.e, base, { speaking, previous: before?.e }, s);
      if (!r) continue;
      counts.set(r.kind, (counts.get(r.kind) ?? 0) + 1);
      hits.push({ t: f.t, kind: r.kind, strength: r.strength, silent: !speaking, face: face.h });
    }
  }

  // 2. Mouvement soudain : changement de l'image bien au-dessus de l'habituel (hors changement de
  // plan), ou visage qui se déplace d'un coup entre deux images proches.
  const motions = frames.filter((f) => f.motion !== undefined && !f.cut).map((f) => f.motion!);
  const usual = median(motions);
  const motionMin = Math.max(s.motion.min, usual * s.motion.ratio);
  let motionHits = 0;
  for (let i = 1; i < frames.length; i++) {
    const f = frames[i];
    const prev = frames[i - 1];
    if (f.cut || f.t - prev.t > s.pairGap) continue;
    const jumped =
      f.faces.length > 0 &&
      f.faces.length === prev.faces.length &&
      f.faces.every((x) => !prev.faces.some((p) => Math.hypot(p.x - x.x, p.y - x.y) < s.motion.headJump));
    if ((f.motion !== undefined && f.motion >= motionMin) || jumped) {
      motionHits++;
      const strength = f.motion !== undefined ? Math.min(1, f.motion / (motionMin * 2)) : 0.6;
      hits.push({ t: f.t, kind: "motion", strength, silent: !speakingAt(words, f.t) });
    }
  }
  if (motionHits) counts.set("motion", motionHits);

  // 3. Réactions voisines du même type : un seul événement (deux personnes qui rient ensemble = un rire).
  hits.sort((a, b) => a.t - b.t);
  const events: ReactionEvent[] = [];
  for (const h of hits) {
    const open = events.find((e) => e.kind === h.kind && h.t - e.end <= s.merge);
    if (open) {
      open.end = Math.max(open.end, h.t);
      open.frames++;
      if (h.strength > open.strength) {
        open.strength = h.strength;
        open.peak = h.t;
        open.face = h.face;
      }
      open.silent = open.silent && h.silent;
      continue;
    }
    events.push({ kind: h.kind, start: h.t, end: h.t, peak: h.t, strength: h.strength, silent: h.silent, frames: 1, ...(h.face ? { face: h.face } : {}) });
  }
  const kept = events.filter((e) => confirmed(e.kind, e.frames, e.strength, s));

  // 4. Réaction presque permanente dans la vidéo (sourire constant, caméra agitée) : peu de valeur.
  const share: Partial<Record<ReactionKind, number>> = {};
  const salience: Partial<Record<ReactionKind, number>> = {};
  const pairs = Math.max(1, frames.filter((f, i) => i > 0 && !f.cut && f.t - frames[i - 1].t <= s.pairGap).length);
  for (const kind of [...FACE_KINDS, "motion" as const]) {
    const c = (counts.get(kind) ?? 0) / Math.max(1, kind === "motion" ? pairs : readings.length);
    share[kind] = Math.round(c * 1000) / 1000;
    salience[kind] = c > s.habitual ? 0 : Math.max(0.3, Math.min(1, 1 - (c - 0.05) / 0.3));
  }
  return { events: kept, base, share, salience, readings: readings.length };
}

// ---------- Lecture d'un passage ----------

export interface ReactionCue {
  kind: ReactionKind;
  /** Instant le plus marqué, depuis le début du passage (s). */
  at: number;
  /** Personne qui ne parle pas à cet instant. */
  silent: boolean;
  /** Rires entendus au même moment (sourire + rire : séquence amusante). */
  laughter: boolean;
  /** Juste après un son marquant (cri, surprise, bruit de jeu…) ou un mouvement soudain. */
  afterAction: boolean;
  /** Juste après une phrase (réaction à ce qui vient d'être dit). */
  afterSpeech: boolean;
  /** Mouvement suivi d'une réaction du visage ou d'un son humain. */
  followed: boolean;
  points: number;
}

export interface ReactionSignal {
  cues: ReactionCue[];
  /** Part du passage examinée (0 à 1). */
  coverage: number;
  /** Points d'intérêt pour le préclassement (0 à 12). */
  interest: number;
  /** Points ajoutés à la note sur 100 (0 à 4). */
  bonus: number;
}

/** Points de base, puis en plus selon le contexte. */
const POINTS: Record<ReactionKind, { base: number; silent: number; laughter: number; afterAction: number; afterSpeech: number; opening: number; followed: number }> = {
  laugh: { base: 5, silent: 0, laughter: 1, afterAction: 0, afterSpeech: 1, opening: 1, followed: 0 },
  shock: { base: 5, silent: 1, laughter: 0, afterAction: 2, afterSpeech: 1, opening: 2, followed: 0 },
  surprise: { base: 4, silent: 1, laughter: 0, afterAction: 2, afterSpeech: 1, opening: 2, followed: 0 },
  smile: { base: 2, silent: 1, laughter: 2, afterAction: 0, afterSpeech: 1, opening: 0, followed: 0 },
  mouthOpen: { base: 2, silent: 0, laughter: 0, afterAction: 1, afterSpeech: 0, opening: 1, followed: 0 },
  emotion: { base: 2, silent: 1, laughter: 0, afterAction: 1, afterSpeech: 1, opening: 0, followed: 0 },
  // Mouvement seul : presque rien (une caméra qui bouge n'est pas un moment fort).
  motion: { base: 1, silent: 0, laughter: 0, afterAction: 0, afterSpeech: 0, opening: 1, followed: 2 },
};
const MAX_INTEREST = 12;
const MAX_BONUS = 4;
/** Un passage examiné sur moins de cette part : aucune conclusion. */
const MIN_COVERAGE = 0.5;
const ACTION_SOUNDS: SoundFamily[] = ["surprise", "scream", "game", "unusual", "cheering", "applause"];
const HUMAN_SOUNDS: SoundFamily[] = ["laughter", "scream", "cheering"];

/** Part de [start, end] couverte par les passages examinés. */
export function coverageOf(track: ReactionTrack, start: number, end: number): number {
  const len = Math.max(0.1, end - start);
  let covered = 0;
  for (const [a, b] of track.windows) covered += Math.max(0, Math.min(b, end) - Math.max(a, start));
  return Math.min(1, covered / len);
}

/**
 * Réactions visuelles d'un passage [start, end], lues avec la transcription et les sons reconnus.
 * null : pas de piste, ou passage pas (assez) examiné (on ne sait rien, ce n'est pas « aucune réaction »).
 */
export function reactionSignal(
  track: ReactionTrack | undefined,
  words: TranscriptWord[],
  start: number,
  end: number,
  sounds?: SoundTrack,
  loudness?: Loudness,
): ReactionSignal | null {
  if (!track || !validReactions(track)) return null;
  const coverage = coverageOf(track, start, end);
  if (coverage < MIN_COVERAGE) return null;
  const a = analyzeReactions(track, words);
  const heard = sounds && validSoundTrack(sounds) ? analyzeSounds(sounds, loudness).events.filter((e) => !e.ambient) : [];
  const inside = a.events.filter((e) => e.peak >= start && e.peak < end);
  const cues: ReactionCue[] = [];
  for (const e of inside) {
    const p = POINTS[e.kind];
    const laughter = heard.some((h) => h.family === "laughter" && h.start <= e.peak + 1.5 && h.end >= e.peak - 1.5);
    const afterAction =
      heard.some((h) => ACTION_SOUNDS.includes(h.family) && h.peak <= e.peak + 0.3 && h.peak >= e.peak - 2.5) ||
      (e.kind !== "motion" && a.events.some((m) => m.kind === "motion" && m.peak < e.peak && m.peak >= e.peak - 2));
    // Une phrase vient de finir (dans les 2 s) et personne ne parle au plus fort de la réaction.
    let afterSpeech = false;
    if (e.silent) {
      for (let k = words.length - 1; k >= 0; k--) {
        if (words[k].end > e.peak) continue;
        afterSpeech = e.peak - words[k].end <= 2;
        break;
      }
    }
    const followed =
      e.kind === "motion" &&
      (a.events.some((o) => o.kind !== "motion" && o.peak > e.peak && o.peak <= e.peak + 3) ||
        heard.some((h) => HUMAN_SOUNDS.includes(h.family) && h.start >= e.peak - 0.5 && h.start <= e.peak + 3));
    let points =
      p.base +
      (e.silent ? p.silent : 0) +
      (laughter ? p.laughter : 0) +
      (afterAction ? p.afterAction : 0) +
      (afterSpeech ? p.afterSpeech : 0) +
      (e.peak - start <= 3 ? p.opening : 0) +
      (followed ? p.followed : 0);
    // Indice moins sûr sur un petit visage ; réaction habituelle dans la vidéo : peu de valeur.
    if (e.face !== undefined && e.face < 0.08) points *= 0.7;
    points *= a.salience[e.kind] ?? 1;
    cues.push({ kind: e.kind, at: Math.max(0, e.peak - start), silent: e.silent, laughter, afterAction, afterSpeech, followed, points });
  }
  // Un type : sa meilleure occurrence compte entièrement, les deux suivantes pour 30 %.
  let interest = 0;
  const byKind = new Map<ReactionKind, number[]>();
  for (const c of cues) byKind.set(c.kind, [...(byKind.get(c.kind) ?? []), c.points]);
  for (const pts of byKind.values()) {
    pts.sort((x, y) => y - x);
    interest += pts[0] + 0.3 * (pts[1] ?? 0) + 0.3 * (pts[2] ?? 0);
  }
  interest = Math.round(Math.min(MAX_INTEREST, Math.max(0, interest)));
  return { cues, coverage, interest, bonus: Math.min(MAX_BONUS, Math.round(interest / 3)) };
}

/**
 * Points de réaction ajoutés à l'intérêt mesurable d'un passage (préclassement) : entiers pour un
 * passage déjà intéressant, réduits pour un passage faible. Une réaction renforce, elle ne fait
 * pas le passage.
 */
export function reinforce(points: number, baseInterest: number): number {
  const factor = baseInterest >= 55 ? 1 : baseInterest >= 45 ? 0.75 : 0.5;
  return Math.round(points * factor);
}

// ---------- Textes (enregistrés en français avec l'analyse ; traduits à l'affichage) ----------

const NAMES: Record<ReactionKind, string> = {
  laugh: "rire visible",
  shock: "expression de choc",
  surprise: "expression de surprise",
  smile: "sourire visible",
  mouthOpen: "bouche grande ouverte",
  emotion: "réaction émotionnelle visible",
  motion: "mouvement soudain",
};
const ORDER: ReactionKind[] = ["laugh", "shock", "surprise", "smile", "mouthOpen", "emotion", "motion"];

/**
 * Résumé lisible (deux lignes au plus, la plus marquante d'abord). Envoyé à l'IA avec les mesures
 * du passage (indices) et affiché dans « Pourquoi cette note ? ». Seulement ce qui se voit : jamais
 * d'émotion attribuée à la personne.
 */
export function describeReactions(s: ReactionSignal | null): string[] {
  if (!s) return [];
  const best = new Map<ReactionKind, ReactionCue>();
  for (const c of s.cues) {
    const b = best.get(c.kind);
    if (!b || c.points > b.points) best.set(c.kind, c);
  }
  return [...best.values()]
    .filter((c) => c.points >= 1.5 && (c.kind !== "motion" || c.followed))
    .sort((x, y) => y.points - x.points || ORDER.indexOf(x.kind) - ORDER.indexOf(y.kind))
    .slice(0, 2)
    .map((c) => {
      let text = NAMES[c.kind];
      if (c.at <= 3 && c.kind !== "smile" && c.kind !== "emotion") text += " dès le début";
      if (c.laughter && c.kind !== "laugh") text += " avec des rires entendus";
      else if (c.kind === "motion" && c.followed) text += " suivi d'une réaction";
      else if (c.afterAction) text += " après un son ou un mouvement marquant";
      else if (c.afterSpeech) text += " après une phrase";
      else if (c.silent && c.kind !== "mouthOpen" && c.kind !== "motion") text += " sans paroles";
      return text;
    });
}
