/**
 * Meilleurs moments : préparation de la transcription pour l'analyse, puis contrôle
 * des propositions de l'IA (on ne leur fait jamais confiance telles quelles).
 * Le moteur éditorial (mesures, formats, notes) est dans ./editorial.ts.
 * Les fonctions de cette partie sont « pures » (tests/moments.test.ts, tests/editorial.test.ts).
 */
import { abortableSleep } from "../async";
import type { LanguageCode } from "../languages";
import { OFFER_LIMIT_CODES, OfferLimitError } from "../offer";
import { separateMoments } from "../journey";
import type { Loudness } from "../video/loudness";
import { analyzeSounds, type SoundFamily, type SoundTrack } from "../audio/sound-events";
import { planReactionSamples, type ReactionPlan, type ReactionTrack } from "./reactions";
import {
  describeVisualForAI,
  includeKeyEvent,
  momentVisual,
  visualBonus,
  visualSignal,
  type MomentVisual,
  type VisualTrack,
} from "./visual";
import { aiConfigured, functionHeaders, functionUrl, sessionExpiredMessage } from "./config";
import {
  adjustConfidence,
  AI_PENALTIES,
  audioQuality,
  CRITERIA,
  describeMeasures,
  distinctMoments,
  finalScore,
  FORMAT_IDS,
  measure,
  measuredPenalties,
  preselect,
  reactionBonus,
  sentenceEnds,
  soundBonus,
  tidyBounds,
  verifyQuote,
  type AiPenaltyId,
  type Confidence,
  type CriterionId,
  type FormatId,
  type Penalty,
} from "./editorial";
import { focusPriority, normalizeFocus } from "./focus";
import type { AiHints } from "../preferences";
import { parseHookPlan, pickHook, type HookAngle } from "./hooks";
import { parsePublish, type PublishTexts } from "./publish";
import { stripEmojis } from "../emoji";
import { buildCues, type TranscriptWord } from "./transcript";
import { padEnd, padStart } from "./sentences";
import { t } from "../../i18n";

export interface Moment {
  start: number;
  end: number;
  /** Potentiel estimé, de 0 à 100. */
  score: number;
  title: string;
  reason: string;
  /**
   * Accroche proposée pour l'écran, ou vide : rédigée par l'IA et contrôlée (`hooks`, choisie pour
   * tenir en 9:16), sinon citation exacte du passage (analyses plus anciennes, ou repli).
   */
  hook: string;
  /** Accroches rédigées par l'IA et contrôlées, émojis compris, de la meilleure à la moins bonne. */
  hooks?: string[];
  /** Angle de l'accroche (curiosité, surprise…). */
  hookAngle?: HookAngle;
  /**
   * L'IA juge qu'aucun texte d'accroche ne doit être affiché sur ce clip : sa raison (vide si elle
   * n'en donne pas). Les accroches (`hook`, `hooks`) restent proposées dans le studio.
   */
  hookSkip?: string;
  /** Phrase du passage sur laquelle repose l'accroche. */
  hookBasis?: string;
  /**
   * Textes prêts à publier (titre, description, hashtags) pour TikTok, Reels et Shorts, rédigés
   * dans le même appel que l'analyse et contrôlés (`publish.ts`). Absents des analyses plus anciennes.
   */
  publish?: PublishTexts;
  /** Analyse éditoriale (absente des analyses faites avant le moteur éditorial). */
  editorial?: Editorial;
  /** « sound » : passage choisi d'après l'intensité du son (vidéo sans parole exploitable). */
  origin?: "sound";
  /** Passage choisi au son : son reconnu le plus marquant (acclamations, rires…), s'il y en a un. */
  soundEvent?: SoundFamily;
  /**
   * Analyse faite avec une consigne (« Que souhaitez-vous retrouver ? ») : le passage y
   * correspond-il réellement ? Absent sans consigne.
   */
  focusMatch?: boolean;
  /**
   * Analyse visuelle (offres Pro et Ultra) : ce que Gemini a vu sur quelques images du passage.
   * Absent sans analyse visuelle.
   */
  visual?: MomentVisual;
  /** Points ajoutés (ou retirés, images inexploitables) pour ce qui est visible ; absent : aucun. */
  visualBonus?: number;
}

export interface Editorial {
  /** Formats envisagés, du plus adapté au moins adapté (adéquation sur 10). */
  formats: { id: FormatId; fit: number }[];
  /** Deux formats proches et forts : format hybride. */
  hybrid: boolean;
  audience: { interests: string[]; prerequisites: string; motivation: string; connivance: string };
  /** Sous-notes sur 10 (« av » est mesurée, les autres estimées par l'IA). */
  scores: Record<CriterionId, number>;
  penalties: Penalty[];
  confidence: Confidence;
  /** Mesures lisibles (débit, silences, volume…). */
  measured: string[];
  progression: string;
  /** Passages à retirer suggérés par l'IA (pas encore appliqués automatiquement). */
  cuts: { start: number; end: number; reason: string }[];
  /** Aucune accroche proposée n'a été retenue (voir `hookIssues`). */
  hookRejected: boolean;
  /** Pourquoi des accroches proposées ont été écartées (chiffre ou nom inventé, formule creuse…). */
  hookIssues?: string[];
  /** Le passage provient des candidats mesurés (préclassement). */
  preselected: boolean;
  /** Points ajoutés pour les sons reconnus (rires, applaudissements…), 6 au plus ; absent : aucun. */
  soundBonus?: number;
  /** Points ajoutés pour les réactions visibles (sourire, surprise…), 4 au plus ; absent : aucun. */
  reactionBonus?: number;
  /** Pondérations apprises des résultats du compte ; absent : grille standard. */
  weights?: Record<CriterionId, number>;
}

/** Ce que l'IA a compris de la vidéo entière. */
export interface VideoInsight {
  topic: string;
  summary: string;
  references: string[];
  /** Sujets d'actualité repérés (une vérification externe pourrait les contextualiser). */
  recentTopics: string[];
  /** Intervenants identifiés par la relecture (analyse approfondie) ; absent : pas de relecture. */
  speakers?: Speaker[];
  /** Pages web consultées par la relecture. */
  sources?: { title: string; url: string }[];
}

export interface Speaker {
  /** Vide : personne non nommée, décrite par son rôle. */
  name: string;
  role: string;
  /** Sur quoi repose l'identification. */
  basis: string;
  from: "transcript" | "web";
}

export interface MomentLength {
  min: number;
  max: number;
}


/**
 * Nombre de moments demandés au plus : selon la durée (3 pour une vidéo courte, 1 par tranche
 * de 1 min ensuite, jusqu'à 10 dès 10 min), sans dépasser ce que la vidéo peut contenir sans
 * chevauchement. C'est un plafond : l'IA en propose moins s'il n'y a pas assez de bons passages
 * (puis `keepRelevant` écarte les plus faibles), et l'offre du compte peut le réduire (serveur).
 */
export function momentCount(duration: number, length?: MomentLength): number {
  const byDuration = Math.min(10, Math.max(3, Math.ceil(duration / 60)));
  const fits = length ? Math.max(1, Math.floor(duration / Math.max(1, length.min))) : byDuration;
  return Math.max(1, Math.min(byDuration, fits));
}

/** Au-delà des 3 premiers, un passage n'est proposé que s'il tient la comparaison avec le meilleur. */
export const RELEVANCE = { always: 3, floor: 40, gap: 45 };

/**
 * Les 3 premiers passages restent ; les suivants avec une note d'au moins 40/100 et à moins de
 * 45 points du meilleur : on vise le plafond de l'offre, seuls les passages vraiment faibles partent.
 */
export function keepRelevant<T extends { score: number }>(list: T[]): T[] {
  const floor = Math.max(RELEVANCE.floor, Math.max(0, ...list.map((m) => m.score)) - RELEVANCE.gap);
  return list.filter((m, i) => i < RELEVANCE.always || m.score >= floor);
}

/** Réactions entendues, notées en fin de ligne pour l'IA (le prompt précise que ce ne sont pas des paroles). */
const SOUND_TAGS: Partial<Record<SoundFamily, string>> = {
  laughter: "rires",
  applause: "applaudissements",
  cheering: "acclamations",
  scream: "cris",
};

/**
 * Transcription en lignes horodatées (phrases regroupées : moins de texte à envoyer). Avec les sons
 * reconnus, une réaction entendue pendant la ligne ou juste après est notée à la fin, « (rires) » :
 * l'IA la voit dans toute la vidéo, pas seulement dans les candidats présélectionnés.
 */
export function transcriptLines(words: TranscriptWord[], sounds?: SoundTrack, loudness?: Loudness): { t: number; text: string }[] {
  const cues = buildCues(words, { maxChars: 140, maxWords: 30, maxDuration: 12, pauseSeconds: 1.2 });
  const events = sounds ? analyzeSounds(sounds, loudness).events.filter((e) => !e.ambient && SOUND_TAGS[e.family]) : [];
  return cues.map((c, i) => {
    const until = cues[i + 1]?.start ?? Infinity;
    const tags = [...new Set(events.filter((e) => e.peak >= c.start && e.peak < until).map((e) => SOUND_TAGS[e.family]))];
    return { t: Math.round(c.start * 10) / 10, text: tags.length ? `${c.text} (${tags.join(", ")})` : c.text };
  });
}

const clean = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";

/**
 * Contrôle les propositions : instants valides, durée raisonnable, pas de chevauchement
 * (on garde la mieux notée), textes raccourcis, classement par note.
 */
export function sanitizeMoments(raw: unknown[], duration: number, length: MomentLength, count: number): Moment[] {
  const candidates: Moment[] = [];
  for (const r of raw) {
    const m = r as Partial<Record<keyof Moment, unknown>>;
    const start = Number(m.start);
    const end = Number(m.end);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    const s = Math.max(0, start);
    const e = Math.min(duration, end);
    const len = e - s;
    // Tolérance : l'IA respecte mal les durées exactes.
    if (len < length.min * 0.6 || len > length.max * 1.5) continue;
    candidates.push({
      start: s,
      end: e,
      score: Math.round(Math.min(100, Math.max(0, Number(m.score) || 0))),
      title: clean(m.title, 80),
      reason: clean(m.reason, 240),
      hook: clean(m.hook, 120),
    });
  }
  // Aucun chevauchement : sinon le second extrait ne pourrait être ni créé ni exporté.
  return separateMoments(candidates, length.min * 0.6, count);
}

/** Cale le début et la fin sur des mots entiers (avec une petite marge), pour ne pas couper une syllabe. */
export function snapToWords(m: Moment, words: TranscriptWord[], duration: number): Moment {
  const inside = words.filter((w) => w.end > m.start - 0.5 && w.start < m.end + 0.5);
  if (inside.length === 0) return m;
  const first = inside.find((w) => w.start >= m.start - 0.5) ?? inside[0];
  const last = [...inside].reverse().find((w) => w.end <= m.end + 0.5) ?? inside[inside.length - 1];
  return {
    ...m,
    start: padStart(words, words.indexOf(first)),
    end: Math.min(duration, Math.max(padEnd(words, words.indexOf(last)), first.start + 1)),
  };
}

// ---------- Moteur éditorial : assemblage ----------

const list = (v: unknown, max: number, each: number) =>
  Array.isArray(v) ? v.map((x) => clean(x, each)).filter(Boolean).slice(0, max) : [];
const sub10 = (v: unknown) => Math.round(Math.min(10, Math.max(0, Number(v) || 0)));

/** Ce que l'IA a compris de la vidéo (textes nettoyés et raccourcis). */
export function parseInsight(raw: unknown): VideoInsight | null {
  const v = raw as Record<string, unknown> | null;
  if (!v || typeof v !== "object") return null;
  const topic = clean(v.topic, 300);
  if (!topic) return null;
  // Intervenants : les suppositions (confiance faible) sont écartées ; un nom venu du web doit être sourcé.
  const sources = (Array.isArray(v.sources) ? v.sources : [])
    .map((s) => s as Record<string, unknown>)
    .map((s) => ({ title: clean(s?.title, 80), url: typeof s?.url === "string" && /^https:\/\/[^\s"<>]+$/.test(s.url) ? s.url : "" }))
    .filter((s) => s.title && s.url)
    .slice(0, 4);
  const speakers = Array.isArray(v.speakers)
    ? v.speakers
        .map((s) => s as Record<string, unknown>)
        .filter((s) => (s?.confidence === "medium" || s?.confidence === "high") && (s.from === "transcript" || s.from === "web"))
        .map((s) => ({ name: clean(s.name, 60), role: clean(s.role, 80), basis: clean(s.basis, 200), from: s.from as Speaker["from"] }))
        .filter((s) => (s.name || s.role) && !(s.from === "web" && s.name && !sources.length))
        .slice(0, 4)
    : null;
  return {
    topic,
    summary: clean(v.summary, 400),
    references: list(v.references, 6, 80),
    recentTopics: list(v.recentTopics, 4, 80),
    ...(speakers ? { speakers, sources } : {}),
  };
}

export interface EditorialContext {
  words: TranscriptWord[];
  duration: number;
  length: MomentLength;
  count: number;
  loudness?: Loudness;
  /** Sons reconnus (absent : reconnaissance indisponible, rien ne change). */
  sounds?: SoundTrack;
  /** Réactions visibles sur les passages candidats (absent : rien ne change). */
  reactions?: ReactionTrack;
  /** Analyse visuelle des passages candidats (absent : rien ne change). */
  visual?: VisualTrack;
  /** Candidats envoyés à l'IA (pour savoir si un passage en provient). */
  candidates?: { id: string; start: number; end: number }[];
  /** Noms et références relevés dans la vidéo (une accroche peut les citer). */
  known?: string[];
  /** Consigne réellement prise en compte par le serveur (vide ou absente : aucune). */
  focus?: string;
  /** Pondérations apprises des résultats du compte ; absentes : grille standard. */
  weights?: Record<CriterionId, number>;
}

/**
 * Propositions de l'IA → moments contrôlés : bornes sur des phrases entières, mesures,
 * accroche vérifiée mot pour mot, pénalités, note finale calculée selon la grille,
 * confiance, pas de chevauchement, du meilleur au moins bon.
 * Une réponse de l'ancienne fonction (sans sous-notes) reste acceptée, sans analyse éditoriale.
 */
export function buildEditorialMoments(raw: unknown[], ctx: EditorialContext): Moment[] {
  const { words, duration, length, loudness, sounds, reactions, visual } = ctx;
  const ends = sentenceEnds(words);
  const out: Moment[] = [];
  for (const r of raw) {
    const m = (r ?? {}) as Record<string, unknown>;
    const start0 = Number(m.start);
    const end0 = Number(m.end);
    if (!Number.isFinite(start0) || !Number.isFinite(end0)) continue;
    const snapped = snapToWords(
      { start: Math.max(0, start0), end: Math.min(duration, end0), score: 0, title: "", reason: "", hook: "" },
      words,
      duration,
    );
    const tidy = tidyBounds(words, ends, snapped.start, snapped.end, length.max * 1.5, length.min, length.max);
    // Action clé visible juste après la fin (ou juste avant le début) : incluse si la durée le permet.
    const seenAt = visualSignal(visual, tidy.start, tidy.end);
    const bounds = includeKeyEvent(tidy.start, tidy.end, seenAt, length.max, duration);
    const start = Math.max(0, bounds.start);
    const end = Math.min(duration, bounds.end);
    const len = end - start;
    const sight = visual ? visualSignal(visual, start, end) : null;
    if (len < length.min * 0.6 || len > length.max * 1.5) continue;

    const measures = measure(words, ends, start, end, loudness, sounds, reactions);
    if (!measures) continue;
    // Sons reconnus dans le passage (rire suivi d'une réaction, acclamations…) : quelques points en plus.
    const bonus = soundBonus(measures);
    // Accroche : rédigée par l'IA et contrôlée (hookPlan) ; sinon citation exacte (ancienne
    // fonction serveur, ou repli sur la phrase d'appui quand aucune formulation n'est retenue).
    const plan = parseHookPlan(m.hookPlan, { words, start, end, known: ctx.known });
    const quote = clean(m.hook, 160);
    const verified = quote ? verifyQuote(quote, words, start, end) : null;
    const fallback = plan ? (plan.exact && plan.basis.split(" ").length <= 14 ? plan.basis : "") : (verified ?? "");
    const hooks = plan?.hooks ?? [];
    const hook = (hooks.length ? pickHook(hooks, "9:16") : fallback).slice(0, 120);
    // Textes de publication rédigés dans le même appel : contrôlés comme les accroches.
    const publish = parsePublish(m.publish, {
      words,
      start,
      end,
      known: ctx.known,
      fallbackTitle: hooks.length ? stripEmojis(hook).trim() : "",
    });
    const base = {
      start,
      end,
      title: clean(m.title, 80),
      hook,
      // Avec une consigne : correspond-il ? Seul un « true » explicite compte (jamais supposé).
      ...(ctx.focus ? { focusMatch: m.focusMatch === true } : {}),
      ...(publish ? { publish: publish.texts } : {}),
      ...(hooks.length ? { hooks } : {}),
      ...(hooks.length && plan?.angle ? { hookAngle: plan.angle } : {}),
      ...(hooks.length && plan?.basis ? { hookBasis: plan.basis } : {}),
      ...(plan?.skip != null ? { hookSkip: plan.skip } : {}),
      ...(sight ? { visual: momentVisual(sight.reading) } : {}),
    };
    // Pas d'accroche voulue par l'IA : ce n'est pas un défaut du passage.
    const hookRejected = plan ? hooks.length === 0 && plan.skip == null : Boolean(quote) && !verified;
    const hookIssues = plan ? plan.issues : hookRejected ? ["ce n'était pas une citation exacte"] : [];

    const scores = m.scores as Record<string, unknown> | undefined;
    if (!scores || typeof scores !== "object") {
      // Ancienne réponse : note de l'IA, moins les défauts mesurés.
      const penalties = measuredPenalties(measures).reduce((n, p) => n + p.points, 0);
      const before = Math.max(0, Math.round(Math.min(100, Math.max(0, Number(m.score) || 0)) - penalties)) + bonus;
      const seenPoints = visualBonus(sight, before);
      out.push({
        ...base,
        score: Math.max(0, Math.min(100, before + reactionBonus(measures, before) + seenPoints)),
        reason: clean(m.reason, 240),
        ...(seenPoints ? { visualBonus: seenPoints } : {}),
      });
      continue;
    }

    const sub = {} as Record<CriterionId, number>;
    for (const c of CRITERIA) sub[c.id] = c.source === "mesure" ? audioQuality(measures) : sub10(scores[c.id]);
    const measured = measuredPenalties(measures);
    const measuredLabels = new Set(measured.map((p) => p.label));
    const aiPenalties: Penalty[] = (Array.isArray(m.penalties) ? m.penalties : [])
      .filter((id): id is AiPenaltyId => typeof id === "string" && id in AI_PENALTIES)
      .filter((id, i, all) => all.indexOf(id) === i)
      // Déjà compté par la mesure : on ne pénalise pas deux fois la même chose.
      .filter((id) => !(id === "repetitive" && measuredLabels.has("Répétitions")))
      .map((id) => ({ ...AI_PENALTIES[id], source: "ia" as const }));
    // Lecture de sponsor, code promo, appel à s'abonner : jamais un clip, sauf si la consigne le demande.
    if (aiPenalties.some((p) => p.label === AI_PENALTIES.promotional.label) && !(ctx.focus && m.focusMatch === true)) continue;
    const penalties = [...measured, ...aiPenalties];

    const formats = (Array.isArray(m.formats) ? m.formats : [])
      .map((f) => f as Record<string, unknown>)
      .filter((f) => typeof f?.id === "string" && FORMAT_IDS.includes(f.id as FormatId))
      .map((f) => ({ id: f.id as FormatId, fit: sub10(f.fit) }))
      .filter((f, i, all) => all.findIndex((g) => g.id === f.id) === i)
      .sort((a, b) => b.fit - a.fit)
      .slice(0, 3);
    const audience = (m.audience ?? {}) as Record<string, unknown>;
    const cuts = (Array.isArray(m.cuts) ? m.cuts : [])
      .map((c) => c as Record<string, unknown>)
      .map((c) => ({ start: Number(c.start), end: Number(c.end), reason: clean(c.reason, 140) }))
      .filter((c) => Number.isFinite(c.start) && Number.isFinite(c.end) && c.start >= start && c.end <= end && c.end - c.start >= 0.5)
      .slice(0, 3);

    const before = finalScore(sub, penalties, ctx.weights) + bonus;
    // Réactions visibles (sourire, surprise…) : quelques points, seulement pour un passage déjà bon.
    const seen = reactionBonus(measures, before);
    // Ce qui est visible (analyse visuelle) : quelques points, selon le lien avec le récit (sous-note
    // narrative) ; une image spectaculaire ne sauve pas un passage sans intérêt narratif.
    const seenPoints = visualBonus(sight, before, sub.narrative);
    out.push({
      ...base,
      score: Math.max(0, Math.min(100, before + seen + seenPoints)),
      ...(seenPoints ? { visualBonus: seenPoints } : {}),
      reason: clean(m.justification ?? m.reason, 300),
      editorial: {
        formats,
        hybrid: formats.length > 1 && formats[1].fit >= 7 && formats[0].fit - formats[1].fit <= 1,
        audience: {
          interests: list(audience.interests, 4, 60),
          prerequisites: clean(audience.prerequisites, 160),
          motivation: clean(audience.motivation, 160),
          connivance: clean(audience.connivance, 200),
        },
        scores: sub,
        penalties,
        confidence: adjustConfidence(String(m.confidence ?? ""), measured),
        measured: describeMeasures(measures),
        progression: clean(m.progression, 240),
        cuts,
        hookRejected,
        ...(hookIssues.length ? { hookIssues } : {}),
        preselected: Boolean(ctx.candidates?.some((c) => Math.abs(c.start - start) < 2 && Math.abs(c.end - end) < 3)),
        ...(bonus ? { soundBonus: bonus } : {}),
        ...(seen ? { reactionBonus: seen } : {}),
        ...(ctx.weights ? { weights: ctx.weights } : {}),
      },
    });
  }
  // Aucun chevauchement (le recalage sur des phrases entières peut en créer) : sinon le second
  // extrait ne pourrait être ni créé ni exporté. Avec une consigne, les passages qui y
  // correspondent passent d'abord ; sans consigne, seul l'ordre des notes compte. Un passage qui
  // redit un passage mieux classé (même vocabulaire) est écarté. Puis les passages
  // trop faibles face au meilleur sont écartés : le plafond n'est pas un objectif.
  return keepRelevant(separateMoments(distinctMoments(out, words, focusPriority), length.min * 0.6, ctx.count, focusPriority));
}

/** Longueur maximale des indices d'un candidat acceptée par le serveur (au-delà : demande refusée). */
const MAX_SIGNALS = 300;

/** Indices joints, sans dépasser `max` caractères (les derniers sont retirés en entier si besoin). */
export function joinSignals(parts: string[], max = MAX_SIGNALS): string {
  const kept: string[] = [];
  let length = 0;
  for (const p of parts) {
    const add = (kept.length ? 3 : 0) + p.length;
    if (length + add > max) continue;
    kept.push(p);
    length += add;
  }
  return kept.join(" · ");
}

/**
 * Nombre de candidats envoyés à l'IA pour `count` moments demandés (le serveur en accepte 40) :
 * 30 pour 10 moments, de quoi comparer et écarter les doublons sans alourdir la demande.
 */
export function candidateLimit(count: number): number {
  return Math.min(30, Math.max(8, count * 4));
}

/** Indices visuels d'un candidat acceptés par le serveur (au-delà : demande refusée). */
const MAX_VISUAL = 400;

/**
 * Candidats envoyés à l'IA : instants et mesures lisibles (sons reconnus et réactions visibles
 * compris) et, avec l'analyse visuelle, ce qui se voit dans le passage (champ `visual`).
 * Sans analyse visuelle, la liste est exactement celle d'avant.
 */
export function candidatePayload(
  words: TranscriptWord[],
  length: MomentLength,
  count: number,
  loudness?: Loudness,
  sounds?: SoundTrack,
  reactions?: ReactionTrack,
  visual?: VisualTrack,
): { id: string; start: number; end: number; signals: string; visual?: string }[] {
  return preselect(words, length, candidateLimit(count), loudness, sounds, reactions).map((c) => {
    const start = Math.round(c.start * 10) / 10;
    const end = Math.round(c.end * 10) / 10;
    const seen = visual ? visualSignal(visual, start, end) : null;
    const text = seen ? describeVisualForAI(seen.reading, MAX_VISUAL) : "";
    return { id: c.id, start, end, signals: joinSignals(describeMeasures(c.measures)), ...(text ? { visual: text } : {}) };
  });
}

/**
 * Images à examiner pour les réactions visibles : dans les passages candidats du préclassement
 * (ceux envoyés à l'IA, plus quelques suivants qu'une réaction pourrait faire remonter), les plus
 * intéressants d'abord. Les réactions ne créent jamais de candidat : elles en renforcent.
 */
export function reactionPlan(
  words: TranscriptWord[],
  length: MomentLength,
  duration: number,
  loudness?: Loudness,
  sounds?: SoundTrack,
): ReactionPlan {
  const limit = Math.min(32, candidateLimit(momentCount(duration, length)) + 8);
  return planReactionSamples(preselect(words, length, limit, loudness, sounds), words, sounds);
}

export class MomentsError extends Error {}

/** Demande les meilleurs moments à la fonction serveur « analyze » (Gemini), puis les contrôle. */
const pause = (ms: number, signal?: AbortSignal) =>
  abortableSleep(ms, signal, () => new MomentsError(t.errors.analysisCancelled));

export async function findMoments(
  words: TranscriptWord[],
  options: {
    duration: number;
    language: LanguageCode | null;
    length: MomentLength;
    loudness?: Loudness;
    /** Sons reconnus (rires, applaudissements…) ; absent : analyse comme avant. */
    sounds?: SoundTrack;
    /** Réactions visibles (sourire, surprise…) ; absentes : analyse comme avant. */
    reactions?: ReactionTrack;
    signal?: AbortSignal;
    /** Consigne facultative (« Que souhaitez-vous retrouver ? ») ; vide : analyse habituelle. */
    focus?: string;
    /** La personne qui parle est-elle l'utilisateur ? Absent : non demandé (ancien comportement). */
    speaker?: "self" | "other";
    /** Analyse approfondie (Gemini Flash) voulue ? false : Flash-Lite même en Ultra ; absent : selon l'offre. */
    deep?: boolean;
    /** Analyse visuelle des passages candidats (Pro, Ultra) ; absente : analyse comme avant. */
    visual?: VisualTrack;
    /** Indications des Préférences › IA (rythme, formats, ton, émojis) ; absentes : analyse comme avant. */
    hints?: AiHints;
    /** Pondérations apprises des résultats du compte ; absentes : grille standard. */
    weights?: Record<CriterionId, number>;
    /** Analyse approfondie : relecture avec recherche web et intervenants (vérifié par le serveur). */
    review?: boolean;
    /**
     * Début de la partie analysée (s ; absent : 0). Le serveur reçoit la partie comme une vidéo qui
     * commence à 0 et dure `duration` ; les instants reçus sont remis à leur place dans la source.
     */
    offset?: number;
  },
): Promise<{
  moments: Moment[];
  video: VideoInsight | null;
  /** Consigne réellement prise en compte par le serveur, ou null (aucune, ou serveur plus ancien). */
  focus: string | null;
  /** Jetons et coût de l'analyse éditoriale, mesurés par le serveur (absent des versions plus anciennes). */
  usage: AnalysisUsage | null;
}> {
  if (!aiConfigured) throw new MomentsError(t.errors.analysisNotConfigured);
  const offset = options.offset ?? 0;
  const lines = shiftLines(transcriptLines(words, options.sounds, options.loudness), -offset);
  if (lines.length === 0) throw new MomentsError(t.errors.emptyTranscript);
  const count = momentCount(options.duration, options.length);
  // Préclassement mesurable (gratuit, dans le navigateur) : guide l'IA, qui reste libre d'en sortir.
  const candidates = candidatePayload(words, options.length, count, options.loudness, options.sounds, options.reactions, options.visual);
  const sentCandidates = offset ? candidates.map((c) => ({ ...c, start: round1(c.start - offset), end: round1(c.end - offset) })) : candidates;
  // Consigne : envoyée seulement si elle n'est pas vide (sinon la demande est exactement la même qu'avant).
  const focus = normalizeFocus(options.focus);

  const headers = { ...(await functionHeaders()), "Content-Type": "application/json" };
  const send = () =>
    fetch(functionUrl("analyze"), {
      method: "POST",
      headers,
      body: JSON.stringify({
        language: options.language,
        duration: options.duration,
        lines,
        minSeconds: options.length.min,
        maxSeconds: options.length.max,
        count,
        candidates: sentCandidates,
        ...(focus ? { focus } : {}),
        ...(options.speaker ? { speaker: options.speaker } : {}),
        ...(options.deep !== undefined ? { deep: options.deep } : {}),
        ...(options.hints && Object.keys(options.hints).length ? { hints: options.hints } : {}),
        ...(options.review ? { review: true } : {}),
      }),
      signal: options.signal,
    });

  // Une seconde tentative après 3 s si la connexion a sauté ou si le service est surchargé.
  let res: Response | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await pause(3000, options.signal);
    try {
      res = await send();
    } catch {
      if (options.signal?.aborted) throw new MomentsError(t.errors.analysisCancelled);
      res = null;
      continue;
    }
    if (![500, 502, 503, 504].includes(res.status)) break;
  }
  if (!res) throw new MomentsError(t.errors.analysisOffline);
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    code?: string;
    moments?: unknown[];
    video?: unknown;
    /** Consigne prise en compte, renvoyée par le serveur (absente des versions plus anciennes). */
    focus?: unknown;
    usage?: unknown;
  };
  if (res.status === 401) throw new MomentsError(sessionExpiredMessage());
  // Offre : vidéo trop longue (403) ou crédits épuisés (402) : message du serveur, avec lien vers les offres.
  if ((res.status === 402 || res.status === 403) && data.code && OFFER_LIMIT_CODES.has(data.code) && data.error) {
    throw new OfferLimitError(data.error);
  }
  if ([500, 502, 503, 504].includes(res.status)) {
    throw new MomentsError(t.errors.analysisDown);
  }
  if (!res.ok) throw new MomentsError(data.error ?? t.errors.analysisFailed(res.status));
  const video = parseInsight(data.video);
  // Consigne confirmée par le serveur : sinon (fonction pas encore mise à jour), aucun passage
  // n'est marqué « hors consigne » à tort.
  const applied = focus && typeof data.focus === "string" ? normalizeFocus(data.focus) || null : null;
  const moments = buildEditorialMoments(shiftMoments(applyReview(data.moments ?? []), offset), {
    words,
    duration: offset + options.duration,
    length: options.length,
    count,
    loudness: options.loudness,
    ...(options.sounds ? { sounds: options.sounds } : {}),
    ...(options.reactions ? { reactions: options.reactions } : {}),
    ...(options.visual ? { visual: options.visual } : {}),
    ...(options.weights ? { weights: options.weights } : {}),
    candidates,
    known: video ? [video.topic, ...video.references] : [],
    ...(applied ? { focus: applied } : {}),
  });
  return { moments, video, focus: applied, usage: parseUsage(data.usage) };
}

const round1 = (t: number) => Math.round(t * 10) / 10;

/** Lignes de la transcription décalées de `by` secondes. */
export const shiftLines = <L extends { t: number }>(lines: L[], by: number): L[] => (by ? lines.map((l) => ({ ...l, t: round1(l.t + by) })) : lines);

/** Passages reçus (instants de la partie analysée) remis aux instants de la source, coupes suggérées comprises. */
export function shiftMoments(raw: unknown[], by: number): unknown[] {
  if (!by) return raw;
  const at = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) + by : v);
  return raw.map((r) => {
    if (!r || typeof r !== "object") return r;
    const m = r as Record<string, unknown>;
    const cuts = Array.isArray(m.cuts) ? m.cuts.map((c) => (c && typeof c === "object" ? { ...(c as object), start: at((c as Record<string, unknown>).start), end: at((c as Record<string, unknown>).end) } : c)) : m.cuts;
    return { ...m, start: at(m.start), end: at(m.end), ...(Array.isArray(m.cuts) ? { cuts } : {}) };
  });
}

/**
 * Relecture de l'analyse approfondie : les passages qu'elle écarte (keep = false) sont retirés, sauf
 * si elle les écarte tous (on garde alors la première sélection plutôt que rien).
 */
export function applyReview(raw: unknown[]): unknown[] {
  const kept = raw.filter((r) => ((r as { review?: { keep?: unknown } } | null)?.review?.keep ?? true) !== false);
  return kept.length ? kept : raw;
}

/** Jetons et coût d'un appel à Gemini, mesurés par la fonction serveur. */
export interface AnalysisUsage {
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export function parseUsage(raw: unknown): AnalysisUsage | null {
  const u = raw as Record<string, unknown> | null;
  if (!u || typeof u !== "object" || typeof u.model !== "string") return null;
  const n = (v: unknown) => (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0);
  return { model: u.model, inputTokens: n(u.inputTokens), outputTokens: n(u.outputTokens), costUsd: n(u.costUsd) };
}
