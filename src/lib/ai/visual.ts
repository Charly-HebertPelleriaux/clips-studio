/**
 * Analyse visuelle approfondie (offres Pro et Ultra) : partie « pure » (tests/visual.test.ts).
 *
 * Principe : le moteur actuel (transcription, mesures, sons, réactions) choisit d'abord les passages
 * candidats. Pour les meilleurs d'entre eux seulement (8 à 24 selon l'offre et le budget), quelques
 * images bien choisies sont extraites dans le navigateur, réduites et compressées
 * (lib/video/visual-frames.ts), puis confiées à Gemini avec le texte et les indices sonores du
 * passage (fonction serveur « vision »). La vidéo, elle, ne quitte jamais l'ordinateur.
 *
 * Ce que Gemini rend pour chaque passage est contrôlé ici (`parseVisualResults`), gardé dans le
 * navigateur avec la transcription (jamais recalculé pour le même passage), puis réinjecté :
 * - dans les indices envoyés à l'analyse éditoriale (`describeVisualForAI`) : l'IA du texte sait
 *   qu'un but est marqué, qu'un texte important s'affiche ou que le public réagit, même si
 *   personne ne le dit ;
 * - dans la note finale (`visualBonus`, 6 points au plus) : l'image RENFORCE un passage déjà bon,
 *   elle ne le crée pas. L'intérêt visuel ne compte qu'à hauteur de son lien avec le récit
 *   (anti-« image spectaculaire sans histoire ») ; un passage faible au plan narratif ne gagne
 *   presque rien ;
 * - dans les bornes (`includeKeyEvent`) : une action visible juste après la fin du passage
 *   (but, chute, révélation) est incluse si la durée le permet.
 * Sans analyse visuelle (offre Gratuite, refus, panne), tout fonctionne exactement comme avant.
 */
import { analyzeSounds, validTrack as validSoundTrack, type SoundFamily, type SoundTrack } from "../audio/sound-events";
import { analyzeReactions, validReactions, type ReactionTrack } from "./reactions";
import type { TranscriptWord } from "./transcript";

// ---------- Réglages (hypothèses explicites, à ajuster avec la page Diagnostic) ----------

export type VisualTier = "pro" | "ultra";

export interface VisualTierSettings {
  /** Passages examinés au plus (les mieux classés par le moteur actuel). */
  maxCandidates: number;
  /** Passages examinés au moins (s'il y en a assez). */
  minCandidates: number;
  /** Images par passage. */
  framesPerCandidate: number;
  /** Images au plus pour toute l'analyse. */
  maxFrames: number;
  /** Budget maximal d'une analyse visuelle (dollars, estimation avant l'appel). */
  budgetUsd: number;
}

/** Même valeurs que la fonction serveur « vision » (TIERS), qui les applique quoi qu'envoie le navigateur. */
export const VISUAL_TIERS: Record<VisualTier, VisualTierSettings> = {
  pro: { maxCandidates: 12, minCandidates: 8, framesPerCandidate: 4, maxFrames: 48, budgetUsd: 0.012 },
  ultra: { maxCandidates: 24, minCandidates: 8, framesPerCandidate: 4, maxFrames: 96, budgetUsd: 0.025 },
};

/** Images envoyées : petites (Gemini 3 compte un nombre fixe de jetons par image à basse résolution). */
export const VISUAL_IMAGE = {
  /** Plus grand côté (px). Au-delà, la basse résolution de Gemini n'en tire rien de plus. */
  longSide: 640,
  /** Qualité JPEG de départ, puis plus basse si l'image dépasse `maxBytes`. */
  quality: 0.7,
  minQuality: 0.4,
  maxBytes: 90_000,
  /** Jetons comptés par image (Gemini 3, MEDIA_RESOLUTION_LOW). */
  tokens: 280,
} as const;

export const VISUAL_SAMPLING = {
  /** Deux images d'un même passage sont espacées d'au moins ceci (s). */
  minGap: 1.5,
  /** Première image : un peu après le début (le premier plan est souvent une transition). */
  opening: 1.0,
  /** Juste après un son marquant (but, acclamations, cri…) : on regarde l'action ou la réaction. */
  afterSound: 0.4,
  /** Juste après un changement de plan. */
  afterCut: 0.3,
  /** Marge aux bords du passage. */
  edge: 0.2,
  /** Texte du passage joint aux images (caractères). */
  maxTextChars: 450,
  /** Images quasi identiques (empreinte) : la seconde n'est pas envoyée. */
  duplicateDistance: 0.04,
};

/** Sons qui signalent une action ou une réaction à regarder. */
const LOOK_AFTER: SoundFamily[] = ["cheering", "applause", "laughter", "scream", "surprise", "game", "unusual"];

// ---------- Coût ----------

/** Prix Gemini ($ par million de jetons, novembre 2026). Même table que la fonction serveur. */
export const VISION_PRICES: Record<string, { input: number; output: number }> = {
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
  "gemini-3.1-flash-lite": { input: 0.25, output: 1.5 },
  "gemini-3.5-flash": { input: 1.5, output: 9 },
};
export const DEFAULT_VISION_MODEL = "gemini-3.5-flash-lite";
/** Consignes et schéma de réponse (jetons fixes, estimation). */
const FIXED_INPUT_TOKENS = 1_800;
/** Réponse par passage (résumé, 4 événements, 2 textes : courts par consigne). */
export const OUTPUT_TOKENS_PER_CANDIDATE = 170;
const OUTPUT_TOKENS_BASE = 60;

const priceOf = (model: string) => VISION_PRICES[model] ?? VISION_PRICES[DEFAULT_VISION_MODEL];

/** Coût estimé d'une analyse visuelle, AVANT l'appel (le serveur mesure ensuite le coût réel). */
export function estimateVisionCost(p: { images: number; textChars: number; candidates: number; model?: string; tokensPerImage?: number }): number {
  const price = priceOf(p.model ?? DEFAULT_VISION_MODEL);
  const input = p.images * (p.tokensPerImage ?? VISUAL_IMAGE.tokens) + p.textChars / 3.5 + FIXED_INPUT_TOKENS;
  const output = OUTPUT_TOKENS_BASE + p.candidates * OUTPUT_TOKENS_PER_CANDIDATE;
  return (input * price.input + output * price.output) / 1e6;
}

/** Coût réel d'après les jetons comptés par Gemini (usageMetadata). */
export function measuredVisionCost(model: string, tokens: { input: number; output: number; cached?: number }): number {
  const price = priceOf(model);
  const cached = Math.min(tokens.input, tokens.cached ?? 0);
  // Jetons réutilisés (cache implicite de Google) : facturés ≈ 10 % du prix.
  return ((tokens.input - cached) * price.input + cached * price.input * 0.1 + tokens.output * price.output) / 1e6;
}

// ---------- Où regarder ----------

export interface VisualCandidatePlan {
  id: string;
  start: number;
  end: number;
  /** Instants des images, dans l'ordre. */
  times: number[];
  /** Ce qui est dit dans le passage (début, borné). */
  text: string;
  /** Indices mesurés (sons, réactions, débit…), comme pour l'analyse éditoriale. */
  signals: string;
}

export interface VisualPlan {
  candidates: VisualCandidatePlan[];
  images: number;
  /** Coût estimé avant l'appel ($). */
  estimateUsd: number;
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/** Texte dit dans le passage, borné (début du passage, mots entiers). */
export function passageText(words: TranscriptWord[], start: number, end: number, max = VISUAL_SAMPLING.maxTextChars): string {
  const inside = words.filter((w) => w.end > start && w.start < end).map((w) => w.text.trim()).filter(Boolean);
  let out = "";
  for (const w of inside) {
    if (out.length + w.length + 1 > max) return `${out} …`;
    out = out ? `${out} ${w}` : w;
  }
  return out;
}

/**
 * Instants à regarder dans un passage : juste après les sons marquants (action, réaction du
 * public), l'ouverture, juste après les réactions visibles et les changements de plan déjà
 * repérés, puis des instants répartis sur le passage. Jamais deux images trop proches.
 */
export function pickFrameTimes(
  window: { start: number; end: number },
  count: number,
  ctx: { sounds?: SoundTrack; reactions?: ReactionTrack; words?: TranscriptWord[] } = {},
  s = VISUAL_SAMPLING,
): number[] {
  const lo = window.start + s.edge;
  const hi = window.end - s.edge;
  if (count <= 0 || hi <= lo) return [];
  const picked: number[] = [];
  const add = (t: number) => {
    if (picked.length >= count) return;
    const x = Math.min(hi, Math.max(lo, t));
    if (picked.some((p) => Math.abs(p - x) < s.minGap)) return;
    picked.push(round2(x));
  };
  // 1. Sons marquants du passage, du plus net au moins net (deux au plus).
  if (ctx.sounds && validSoundTrack(ctx.sounds)) {
    const events = analyzeSounds(ctx.sounds)
      .events.filter((e) => !e.ambient && LOOK_AFTER.includes(e.family) && e.peak >= window.start && e.peak < window.end)
      .sort((a, b) => b.score - a.score)
      .slice(0, 2);
    for (const e of events) add(e.peak + s.afterSound);
  }
  // 2. Ouverture du passage : ce que le spectateur voit en premier.
  add(window.start + s.opening);
  // 3. Réactions visibles déjà repérées (sourire, surprise…) et changements de plan.
  if (ctx.reactions && validReactions(ctx.reactions) && ctx.words) {
    const strongest = analyzeReactions(ctx.reactions, ctx.words)
      .events.filter((e) => e.peak >= window.start && e.peak < window.end && e.kind !== "motion")
      .sort((a, b) => b.strength - a.strength)[0];
    if (strongest) add(strongest.peak);
    const cut = ctx.reactions.frames.find((f) => f.cut && f.t > window.start + s.minGap && f.t < window.end);
    if (cut) add(cut.t + s.afterCut);
  }
  // 4. Répartis sur le passage.
  for (const f of [0.5, 0.82, 0.3, 0.66, 0.15, 0.95]) add(window.start + (window.end - window.start) * f);
  return picked.sort((a, b) => a - b);
}

/**
 * Plan de l'analyse visuelle : les `candidates` du moteur actuel (du plus au moins intéressant),
 * plafonnés selon l'offre, quelques images chacun, puis réduits jusqu'à tenir dans le budget
 * (d'abord moins d'images pour les derniers passages, puis moins de passages).
 */
export function planVisualAnalysis(
  candidates: { id: string; start: number; end: number; signals?: string }[],
  words: TranscriptWord[],
  tier: VisualTier,
  ctx: { sounds?: SoundTrack; reactions?: ReactionTrack; model?: string } = {},
): VisualPlan {
  const settings = VISUAL_TIERS[tier];
  const chosen = candidates.filter((c) => c.end - c.start >= 2).slice(0, settings.maxCandidates);
  let plan: VisualCandidatePlan[] = chosen.map((c) => ({
    id: c.id,
    start: round2(c.start),
    end: round2(c.end),
    times: pickFrameTimes(c, settings.framesPerCandidate, { sounds: ctx.sounds, reactions: ctx.reactions, words }),
    text: passageText(words, c.start, c.end),
    signals: (c.signals ?? "").slice(0, 300),
  }));
  plan = plan.filter((c) => c.times.length > 0);
  // Plafond d'images pour toute l'analyse.
  let images = plan.reduce((n, c) => n + c.times.length, 0);
  while (images > settings.maxFrames && plan.length) {
    plan.pop();
    images = plan.reduce((n, c) => n + c.times.length, 0);
  }
  return fitToBudget({ candidates: plan, images, estimateUsd: 0 }, settings.budgetUsd, ctx.model);
}

/** Estimation du coût d'un plan. */
export function planCost(plan: { candidates: VisualCandidatePlan[] }, model?: string): number {
  return estimateVisionCost({
    images: plan.candidates.reduce((n, c) => n + c.times.length, 0),
    textChars: plan.candidates.reduce((n, c) => n + c.text.length + c.signals.length + 40, 0),
    candidates: plan.candidates.length,
    model,
  });
}

/** Réduit le plan jusqu'à tenir dans `budgetUsd` : 2 images au moins par passage, puis moins de passages. */
export function fitToBudget(plan: VisualPlan, budgetUsd: number, model?: string): VisualPlan {
  const candidates = plan.candidates.map((c) => ({ ...c, times: [...c.times] }));
  const cost = () => planCost({ candidates }, model);
  // Moins d'images, en commençant par les passages les moins bien classés.
  for (let i = candidates.length - 1; i >= 0 && cost() > budgetUsd; i--) {
    while (candidates[i].times.length > 2 && cost() > budgetUsd) {
      // On garde l'ouverture et les instants prioritaires : on retire l'image la plus proche d'une autre.
      const t = candidates[i].times;
      let worst = 1;
      let gap = Infinity;
      for (let k = 1; k < t.length; k++) {
        if (t[k] - t[k - 1] < gap) {
          gap = t[k] - t[k - 1];
          worst = k;
        }
      }
      t.splice(worst, 1);
    }
  }
  while (candidates.length > 1 && cost() > budgetUsd) candidates.pop();
  return { candidates, images: candidates.reduce((n, c) => n + c.times.length, 0), estimateUsd: Math.round(cost() * 1e6) / 1e6 };
}

// ---------- Résultats ----------

export const VISUAL_EVENT_KINDS = ["action", "scene_change", "reaction", "object", "text", "sport", "gaming", "audience"] as const;
export type VisualEventKind = (typeof VISUAL_EVENT_KINDS)[number];
export const COHERENCE = ["match", "complement", "contradiction", "unrelated", "unknown"] as const;
/**
 * Lien entre ce qui est dit et ce qui est montré : match (l'image montre ce qui est dit),
 * complement (l'image apporte ce que la parole ne dit pas), contradiction, unrelated (sans rapport),
 * unknown (impossible à dire, ou pas de parole).
 */
export type Coherence = (typeof COHERENCE)[number];

export interface VisualEvent {
  kind: VisualEventKind;
  /** Instant (celui de l'image où l'événement est vu). */
  t: number;
  label: string;
  /** 1 (détail) à 3 (moment fort). */
  importance: number;
}

export interface VisualReading {
  start: number;
  end: number;
  /** Ce qu'on voit, en une phrase. */
  summary: string;
  /** Intérêt de ce qui est visible, sur 10 (action, réaction, information). */
  interest: number;
  /** Ce qui est visible sert-il le récit du passage (réaction à ce qui est dit, action commentée, preuve) ? Sur 10. */
  link: number;
  coherence: Coherence;
  events: VisualEvent[];
  /** Texte important affiché à l'écran (titre, score, chiffre…). */
  texts: { t: number; text: string }[];
  /** Instant clé visible (but, chute, révélation) ; absent si rien de marquant. */
  key?: { t: number; label: string };
  /** Images peu exploitables (écran noir, chargement, image figée, flou). */
  unwatchable?: boolean;
  /** Images réellement analysées. */
  frames: number;
}

export interface VisualTrack {
  version: 1;
  model?: string;
  readings: VisualReading[];
}

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001F<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const int = (v: unknown, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(Number(v) || 0)));

/**
 * Réponse de Gemini (déjà filtrée par le serveur) → lectures contrôlées : passage connu, notes
 * bornées, instants pris dans les images réellement envoyées (jamais inventés), textes courts.
 */
export function parseVisualResults(raw: unknown, plan: { candidates: VisualCandidatePlan[] }): VisualReading[] {
  if (!Array.isArray(raw)) return [];
  const out: VisualReading[] = [];
  for (const item of raw) {
    const r = (item ?? {}) as Record<string, unknown>;
    const c = plan.candidates.find((p) => p.id === r.id);
    if (!c || out.some((o) => o.start === c.start && o.end === c.end)) continue;
    const at = (frame: unknown) => {
      const k = Number(frame);
      return Number.isInteger(k) && k >= 0 && k < c.times.length ? c.times[k] : null;
    };
    const events: VisualEvent[] = [];
    for (const e of Array.isArray(r.events) ? r.events : []) {
      const ev = (e ?? {}) as Record<string, unknown>;
      const t = at(ev.frame);
      const label = clean(ev.label, 60);
      if (t === null || !label || !VISUAL_EVENT_KINDS.includes(ev.kind as VisualEventKind)) continue;
      events.push({ kind: ev.kind as VisualEventKind, t, label, importance: int(ev.importance, 1, 3) });
      if (events.length >= 4) break;
    }
    const texts: { t: number; text: string }[] = [];
    for (const x of Array.isArray(r.texts) ? r.texts : []) {
      const tx = (x ?? {}) as Record<string, unknown>;
      const t = at(tx.frame);
      const text = clean(tx.text, 100);
      if (t === null || !text || texts.some((o) => o.text === text)) continue;
      texts.push({ t, text });
      if (texts.length >= 2) break;
    }
    const keyT = at(r.keyFrame);
    const keyLabel = clean(r.keyLabel, 60);
    const coherence = COHERENCE.includes(r.coherence as Coherence) ? (r.coherence as Coherence) : "unknown";
    out.push({
      start: c.start,
      end: c.end,
      summary: clean(r.summary, 160),
      interest: int(r.interest, 0, 10),
      link: int(r.link, 0, 10),
      coherence,
      events,
      texts,
      ...(keyT !== null && keyLabel ? { key: { t: keyT, label: keyLabel } } : {}),
      ...(r.unwatchable === true ? { unwatchable: true } : {}),
      frames: c.times.length,
    });
  }
  return out;
}

/** Piste gardée intacte ? (une piste abîmée est ignorée, l'analyse continue sans elle) */
export function validVisual(v: unknown): v is VisualTrack {
  const x = v as VisualTrack;
  return !!x && x.version === 1 && Array.isArray(x.readings) && x.readings.every((r) => Number.isFinite(r?.start) && Number.isFinite(r?.end) && Array.isArray(r.events));
}

const same = (a: { start: number; end: number }, b: { start: number; end: number }) => Math.abs(a.start - b.start) < 0.3 && Math.abs(a.end - b.end) < 0.3;

/** Passages du plan pas encore examinés (déjà vus : aucun nouvel envoi, aucun nouveau coût). */
export function missingCandidates(plan: VisualPlan, track: VisualTrack | null | undefined): VisualPlan {
  if (!track || !validVisual(track)) return plan;
  const candidates = plan.candidates.filter((c) => !track.readings.some((r) => same(r, c)));
  return { candidates, images: candidates.reduce((n, c) => n + c.times.length, 0), estimateUsd: planCost({ candidates }) };
}

/** Nombre de lectures gardées au plus par vidéo (les plus anciennes partent). */
const MAX_READINGS = 80;

/** Ajoute de nouvelles lectures à la piste gardée (une lecture remplace celle du même passage). */
export function mergeVisual(track: VisualTrack | null | undefined, readings: VisualReading[], model?: string): VisualTrack {
  const kept = track && validVisual(track) ? track.readings.filter((r) => !readings.some((n) => same(n, r))) : [];
  return { version: 1, ...(model ?? track?.model ? { model: model ?? track?.model } : {}), readings: [...kept, ...readings].slice(-MAX_READINGS) };
}

// ---------- Lecture d'un passage ----------

export interface VisualSignal {
  reading: VisualReading;
  /** Part du passage couverte par la lecture (0 à 1). */
  coverage: number;
}

/** Lecture qui couvre le mieux le passage [start, end] (la moitié au moins), ou null. */
export function visualSignal(track: VisualTrack | null | undefined, start: number, end: number): VisualSignal | null {
  if (!track || !validVisual(track)) return null;
  let best: VisualSignal | null = null;
  for (const r of track.readings) {
    const overlap = Math.max(0, Math.min(end, r.end) - Math.max(start, r.start));
    const coverage = overlap / Math.max(0.1, Math.min(end - start, r.end - r.start));
    if (coverage >= 0.5 && (!best || coverage > best.coverage)) best = { reading: r, coverage };
  }
  return best;
}

export const VISUAL_BONUS = {
  /** Points ajoutés au plus. */
  max: 6,
  /** Points retirés au plus (images inexploitables : écran noir, chargement…). */
  malus: 3,
  /** Note minimale du passage pour gagner des points (l'image ne sauve pas un passage faible). */
  minScore: 45,
  /** En dessous, les points sont réduits de moitié. */
  fullScore: 55,
  /** Intérêt utile minimal (sur 10). */
  minUseful: 6,
  /** Sous-note narrative (sur 10) en dessous de laquelle l'image compte peu. */
  weakNarrative: 5,
};

/**
 * Points de note pour ce qui est visible. Anti-spectacle : l'intérêt visuel ne compte qu'à hauteur
 * de son lien avec le récit (`link` + 1) ; image sans rapport ou contredisant la parole : rien ;
 * passage faible au plan narratif : 40 % seulement ; passage moyen : moitié. Une action clé
 * visible que la parole ne dit pas (but non commenté…) ajoute un peu. Images inexploitables : malus.
 */
export function visualBonus(sig: VisualSignal | null, scoreBefore: number, narrative?: number, s = VISUAL_BONUS): number {
  if (!sig) return 0;
  const r = sig.reading;
  if (r.unwatchable && r.interest <= 3) return -s.malus;
  if (scoreBefore < s.minScore) return 0;
  if (r.coherence === "contradiction" || r.coherence === "unrelated") return 0;
  const useful = Math.min(r.interest, r.link + 1);
  let points = useful >= s.minUseful ? (useful - 5) * 1.2 : 0;
  if (r.key && r.coherence === "complement" && useful >= s.minUseful - 1) points += 1.5;
  if (narrative !== undefined && narrative < s.weakNarrative) points *= 0.4;
  if (scoreBefore < s.fullScore) points *= 0.5;
  // Lecture qui ne couvre qu'une partie du passage : effet réduit d'autant.
  points *= Math.min(1, sig.coverage + 0.2);
  return Math.max(0, Math.min(s.max, Math.round(points)));
}

/**
 * Inclut un instant clé visible (but, chute, révélation) tout proche d'une borne : fin repoussée
 * de quoi voir l'action et la réaction, ou début avancé, si la durée maximale le permet.
 */
export function includeKeyEvent(
  start: number,
  end: number,
  sig: VisualSignal | null,
  maxLength: number,
  duration: number,
): { start: number; end: number } {
  const key = sig?.reading.key;
  if (!key) return { start, end };
  if (key.t > end - 1 && key.t <= end + 6) {
    const e = Math.min(duration, key.t + 2.5);
    if (e - start <= maxLength) return { start, end: Math.max(end, e) };
  }
  if (key.t < start + 0.5 && key.t >= start - 6) {
    const s = Math.max(0, key.t - 2);
    if (end - s <= maxLength) return { start: Math.min(start, s), end };
  }
  return { start, end };
}

const EVENT_NAMES: Record<VisualEventKind, string> = {
  action: "action",
  scene_change: "changement de scène",
  reaction: "réaction",
  object: "objet",
  text: "texte",
  sport: "sport",
  gaming: "jeu",
  audience: "public",
};
const COHERENCE_NAMES: Record<Coherence, string> = {
  match: "l'image montre ce qui est dit",
  complement: "l'image apporte ce que la parole ne dit pas",
  contradiction: "l'image contredit la parole",
  unrelated: "image sans rapport avec la parole",
  unknown: "",
};
const sec = (t: number) => `${Math.round(t)} s`;

/**
 * Indices visuels d'un passage pour l'analyse éditoriale (en français, comme ses consignes ;
 * 400 caractères au plus, accepté par la fonction serveur « analyze »).
 */
export function describeVisualForAI(r: VisualReading, max = 400): string {
  const parts: string[] = [];
  if (r.summary) parts.push(`à l'image : ${r.summary}`);
  if (r.key) parts.push(`instant clé : ${r.key.label} (${sec(r.key.t)})`);
  const events = r.events.filter((e) => e.importance >= 2 && e.label !== r.key?.label).map((e) => `${e.label} (${EVENT_NAMES[e.kind]}, ${sec(e.t)})`);
  if (events.length) parts.push(`vu : ${events.join(", ")}`);
  if (r.texts.length) parts.push(`texte à l'écran : ${r.texts.map((x) => `« ${x.text} »`).join(", ")}`);
  if (COHERENCE_NAMES[r.coherence]) parts.push(COHERENCE_NAMES[r.coherence]);
  parts.push(`intérêt visuel ${r.interest}/10, lien avec le récit ${r.link}/10`);
  if (r.unwatchable) parts.push("images peu exploitables");
  let out = "";
  for (const p of parts) {
    const next = out ? `${out} ; ${p}` : p;
    if (next.length > max) break;
    out = next;
  }
  return out;
}

/** Ce qui est gardé avec le moment (affichage de « Pourquoi cette note ? »). */
export interface MomentVisual {
  summary: string;
  coherence: Coherence;
  interest: number;
  link: number;
  events: { kind: VisualEventKind; label: string }[];
  texts: string[];
  key?: string;
}

export function momentVisual(r: VisualReading): MomentVisual {
  return {
    summary: r.summary,
    coherence: r.coherence,
    interest: r.interest,
    link: r.link,
    events: r.events.filter((e) => e.importance >= 2).map((e) => ({ kind: e.kind, label: e.label })),
    texts: r.texts.map((x) => x.text),
    ...(r.key ? { key: r.key.label } : {}),
  };
}

/**
 * Passages choisis au son (vidéo sans parole : jeu sans commentaire, sport, live muet) : la lecture
 * visuelle reclasse les `count` meilleurs et nomme l'action quand elle est claire. La note reste
 * fondée sur le son ; l'image ajoute quelques points (même règle que `visualBonus`) ou en retire 10
 * quand il n'y a rien à voir.
 */
export function rankWithVisual<T extends { start: number; end: number; score: number; title: string }>(
  moments: T[],
  track: VisualTrack | null | undefined,
  count: number,
): (T & { visual?: MomentVisual; visualBonus?: number })[] {
  const scored = moments.map((m, i) => {
    const sig = visualSignal(track, m.start, m.end);
    // Sans parole, l'image EST le contenu : des images inexploitables (écran noir, chargement)
    // font reculer nettement le passage.
    const bonus = visualBonus(sig, m.score, undefined, { ...VISUAL_BONUS, malus: 10 });
    const r = sig?.reading;
    const title = r?.key && r.interest >= 6 ? r.key.label.slice(0, 80) : m.title;
    return {
      i,
      m: {
        ...m,
        score: Math.max(0, Math.min(100, m.score + bonus)),
        title,
        ...(r ? { visual: momentVisual(r) } : {}),
        ...(bonus ? { visualBonus: bonus } : {}),
      },
    };
  });
  scored.sort((a, b) => b.m.score - a.m.score || a.i - b.i);
  return scored.slice(0, count).map((x) => x.m);
}
