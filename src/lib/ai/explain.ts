/**
 * « Pourquoi cette note ? » pour CHAQUE moment proposé, quelle que soit l'analyse qui l'a produit.
 *
 * L'explication est tirée des données réelles du passage, jamais d'un texte tout fait :
 * - analyse éditoriale : sous-notes de la grille, pénalités, mesures, accroche vérifiée ;
 * - analyse plus ancienne (sans détail des critères) : mesures recalculées sur la transcription
 *   enregistrée + justification de l'IA ;
 * - passage choisi au son (vidéo sans parole) : intensité et position du moment fort.
 * Points forts et faibles = critères notés haut / bas, défauts mesurés ou signalés.
 * Calcul pur (tests/explain.test.ts). Les phrases sont dans i18n/ (section « score ») ; les textes
 * enregistrés avec l'analyse (pénalités, mesures) sont traduits à l'affichage (display.ts).
 */
import { t } from "../../i18n";
import { isReactionMeasure, isSoundMeasure, storedHookIssue, storedMeasure, storedPenalty } from "./display";
import { HOOK_ANGLES } from "./hooks";
import type { TranscriptWord } from "./transcript";
import { CRITERIA, describeMeasures, measure, measuredPenalties, sentenceEnds, type Measures, type Penalty } from "./editorial";
import type { Moment } from "./moments";
import type { Loudness } from "../video/loudness";

export interface ScoreRow {
  label: string;
  /** Points obtenus / points possibles (grille sur 100). */
  points: number;
  max: number;
  /** Libellé affiché : « mesuré » ou « estimé » (dans la langue choisie). */
  source: string;
}

export interface Explanation {
  /** D'où vient la note. */
  basis: "editorial" | "legacy" | "sound";
  /** Phrase d'introduction : comment la note a été obtenue. */
  summary: string;
  strengths: string[];
  weaknesses: string[];
  /** Grille (analyse éditoriale seulement). */
  rows: ScoreRow[];
  penalties: Penalty[];
  /** Mesures lisibles du passage. */
  measured: string[];
}

const pct = (v: number) => t.score.percent(Math.round(v * 100));
const n1 = (v: number) => v.toFixed(1).replace(".", t.score.decimal);
const tagOf = (source: "mesure" | "ia") => (source === "mesure" ? t.score.measuredTag : t.score.estimatedTag);

/** Points forts et faibles tirés des mesures du passage (seuils explicites). */
function fromMeasures(m: Measures, strengths: string[], weaknesses: string[]) {
  if (m.questions) strengths.push(t.score.questions(m.questions));
  if (m.numbers) strengths.push(t.score.numbers(m.numbers));
  if (m.loudness && m.loudness.peaks >= 2) strengths.push(t.score.peaks(m.loudness.peaks));
  if (m.wordsPerSecond >= 2 && m.wordsPerSecond <= 3.8) strengths.push(t.score.paceGood(n1(m.wordsPerSecond)));
  else if (m.wordsPerSecond < 1.6) weaknesses.push(t.score.paceSlow(n1(m.wordsPerSecond)));
  else if (m.wordsPerSecond > 4.5) weaknesses.push(t.score.paceFast(n1(m.wordsPerSecond)));
  if (m.cleanStart && m.cleanEnd) strengths.push(t.score.cleanCut);
  if (m.silenceRatio > 0.15) weaknesses.push(t.score.silences(pct(m.silenceRatio)));
  if (m.fillerRatio > 0.04) weaknesses.push(t.score.fillers(pct(m.fillerRatio)));
  if (m.loudness && m.loudness.meanDb < -38) weaknesses.push(t.score.weakVoice);
}

/** Explication d'un moment. `words` et `loudness` : transcription enregistrée (si disponible). */
export function explainMoment(moment: Moment, ctx: { words?: TranscriptWord[]; loudness?: Loudness } = {}): Explanation {
  const strengths: string[] = [];
  const weaknesses: string[] = [];
  const e = moment.editorial;

  // ---------- Analyse éditoriale : la grille complète ----------
  if (e) {
    const rows: ScoreRow[] = CRITERIA.map((c) => ({
      label: c.label,
      points: Math.round((Math.min(10, Math.max(0, e.scores[c.id] ?? 0)) / 10) * (e.weights?.[c.id] ?? c.weight)),
      max: e.weights?.[c.id] ?? c.weight,
      source: tagOf(c.source),
    }));
    CRITERIA.forEach((c) => {
      const v = e.scores[c.id] ?? 0;
      const tag = tagOf(c.source);
      if (v >= 8) strengths.push(t.score.criterion(c.label, v, tag));
      else if (v <= 4 && c.id !== "trends") weaknesses.push(t.score.criterion(c.label, v, tag));
    });
    if (moment.hooks?.length) {
      const angle = moment.hookAngle ? HOOK_ANGLES[moment.hookAngle].toLowerCase() : "";
      strengths.push(t.score.aiHook(angle, moment.hook) + (moment.hookBasis ? t.score.aiHookBasis(moment.hookBasis) : ""));
    } else if (moment.hook) strengths.push(t.score.quotedHook(moment.hook));
    else if (e.hookRejected) weaknesses.push(t.score.rejectedHook(storedHookIssue(e.hookIssues?.[0])));
    else weaknesses.push(t.score.noHook);
    if (e.preselected) strengths.push(t.score.preselected);
    // Sons reconnus (rires suivis d'une réaction, acclamations…) qui ont rapporté des points.
    const sounds = e.measured.filter((m) => isSoundMeasure(m) && !m.startsWith("musique"));
    if (e.soundBonus && sounds.length) strengths.push(t.score.soundsHeard(sounds.map(storedMeasure).join(", ")));
    // Réactions visibles (sourire, surprise…) qui ont rapporté des points : indices, pas certitudes.
    const reactions = e.measured.filter(isReactionMeasure);
    if (e.reactionBonus && reactions.length) strengths.push(t.score.reactionsSeen(reactions.map(storedMeasure).join(", ")));
    visualLines(moment, strengths, weaknesses);
    for (const p of e.penalties) weaknesses.push(t.score.penalty(storedPenalty(p.label), p.points, tagOf(p.source)));
    if (e.confidence === "faible") weaknesses.push(t.score.lowConfidence);
    const best = e.formats[0];
    // Total exact (les lignes affichées sont arrondies une à une).
    const total = Math.round(CRITERIA.reduce((s, c) => s + (Math.min(10, Math.max(0, e.scores[c.id] ?? 0)) / 10) * (e.weights?.[c.id] ?? c.weight), 0));
    const penalty = e.penalties.reduce((s, p) => s + p.points, 0);
    return {
      basis: "editorial",
      summary:
        t.score.summary(total, penalty ? Math.min(40, penalty) : 0, moment.score, e.soundBonus ?? 0, e.reactionBonus ?? 0, moment.visualBonus ?? 0) +
        (best ? t.score.bestFormat(best.fit) : ""),
      strengths,
      weaknesses,
      rows,
      penalties: e.penalties.map((p) => ({ ...p, label: storedPenalty(p.label) })),
      measured: e.measured.map(storedMeasure),
    };
  }

  // ---------- Passage choisi au son (pas de parole) ----------
  // (anciennes versions : reconnu à sa raison)
  if (moment.origin === "sound" || (!moment.hook && /parole exploitable/.test(moment.reason))) {
    const l = ctx.loudness;
    const measured: string[] = [];
    if (l?.db.length) {
      const from = Math.max(0, Math.floor(moment.start / l.step));
      const to = Math.min(l.db.length, Math.ceil(moment.end / l.step));
      const audible = l.db.filter((v) => v > -55).sort((a, b) => a - b);
      const base = audible.length ? audible[Math.floor(audible.length / 2)] : -100;
      const slice = l.db.slice(from, to);
      if (slice.length) {
        const peak = Math.max(...slice);
        const at = from + slice.indexOf(peak);
        const above = peak - base;
        const loud = slice.filter((v) => v > base + 6).length / slice.length;
        measured.push(
          t.score.soundPeak(Math.round(above)),
          t.score.soundAt(n1(at * l.step - moment.start)),
          t.score.soundLoud(pct(loud)),
        );
        if (above >= 10) strengths.push(t.score.soundClear(Math.round(above)));
        else weaknesses.push(t.score.soundModerate(Math.round(above)));
        if (at * l.step - moment.start <= 5) strengths.push(t.score.soundEarly);
        if (loud >= 0.3) strengths.push(t.score.soundSustained(pct(loud)));
      }
    }
    if (moment.soundEvent) strengths.unshift(t.score.soundEvent(t.soundFamilies[moment.soundEvent] ?? moment.soundEvent));
    visualLines(moment, strengths, weaknesses);
    weaknesses.push(t.score.noSpeech);
    return {
      basis: "sound",
      summary: t.score.soundSummary(moment.score),
      strengths,
      weaknesses,
      rows: [],
      penalties: [],
      measured,
    };
  }

  // ---------- Analyse plus ancienne : mesures recalculées ----------
  let measured: string[] = [];
  let penalties: Penalty[] = [];
  if (ctx.words?.length) {
    const m = measure(ctx.words, sentenceEnds(ctx.words), moment.start, moment.end, ctx.loudness);
    if (m) {
      measured = describeMeasures(m).map(storedMeasure);
      penalties = measuredPenalties(m).map((p) => ({ ...p, label: storedPenalty(p.label) }));
      fromMeasures(m, strengths, weaknesses);
      // Défauts mesurés maintenant : la note de cette ancienne analyse ne les déduisait pas.
      for (const p of penalties) weaknesses.push(t.score.measuredPenalty(p.label));
    }
  }
  if (moment.hook) strengths.push(t.score.citedHook(moment.hook));
  else weaknesses.push(t.score.noHook);
  visualLines(moment, strengths, weaknesses);
  return {
    basis: "legacy",
    summary: t.score.legacySummary,
    strengths,
    weaknesses,
    rows: [],
    penalties,
    measured,
  };
}

/**
 * Ce que l'analyse visuelle a vu (offres Pro et Ultra) : présenté comme des observations sur
 * quelques images, avec les points ajoutés ou retirés. Rien sans analyse visuelle.
 */
function visualLines(moment: Moment, strengths: string[], weaknesses: string[]) {
  const v = moment.visual;
  if (!v) return;
  const bonus = moment.visualBonus ?? 0;
  const seen = [v.summary, v.key ? t.score.visualKey(v.key) : "", v.texts.length ? t.score.visualTexts(v.texts.join(" · ")) : ""]
    .filter(Boolean)
    .join(" ");
  if (bonus > 0) strengths.push(t.score.visualSeen(seen, bonus));
  else if (bonus < 0) weaknesses.push(t.score.visualUnwatchable(-bonus));
  else if (seen) strengths.push(t.score.visualNeutral(seen));
  const coherence = t.score.visualCoherence[v.coherence];
  if (coherence && (v.coherence === "contradiction" || v.coherence === "unrelated")) weaknesses.push(coherence);
  else if (coherence && v.coherence === "complement") strengths.push(coherence);
}

/** CRITERIA réexporté pour l'affichage (libellés de la grille). */
export { CRITERIA };
