/**
 * « Pourquoi cette note ? » pour CHAQUE moment proposé, quelle que soit l'analyse qui l'a produit.
 *
 * L'explication est tirée des données réelles du passage, jamais d'un texte tout fait :
 * - analyse éditoriale : sous-notes de la grille, pénalités, mesures, accroche vérifiée ;
 * - analyse plus ancienne (sans détail des critères) : mesures recalculées sur la transcription
 *   enregistrée + justification de l'IA ;
 * - passage choisi au son (vidéo sans parole) : intensité et position du moment fort.
 * Points forts et faibles = critères notés haut / bas, défauts mesurés ou signalés.
 * Calcul pur (tests/explain.test.ts).
 */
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
  source: "mesuré" | "estimé";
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

const pct = (v: number) => `${Math.round(v * 100)} %`;
const n1 = (v: number) => v.toFixed(1).replace(".", ",");

/** Points forts et faibles tirés des mesures du passage (seuils explicites). */
function fromMeasures(m: Measures, strengths: string[], weaknesses: string[]) {
  if (m.questions) strengths.push(`${m.questions} question${m.questions > 1 ? "s" : ""} posée${m.questions > 1 ? "s" : ""} : interpelle le spectateur`);
  if (m.numbers) strengths.push(`${m.numbers} chiffre${m.numbers > 1 ? "s" : ""} ou donnée${m.numbers > 1 ? "s" : ""} précise${m.numbers > 1 ? "s" : ""}`);
  if (m.loudness && m.loudness.peaks >= 2) strengths.push(`${m.loudness.peaks} pics d'intensité de la voix (emphase, émotion)`);
  if (m.wordsPerSecond >= 2 && m.wordsPerSecond <= 3.8) strengths.push(`Débit dynamique et naturel (${n1(m.wordsPerSecond)} mots/s)`);
  else if (m.wordsPerSecond < 1.6) weaknesses.push(`Débit lent (${n1(m.wordsPerSecond)} mots/s)`);
  else if (m.wordsPerSecond > 4.5) weaknesses.push(`Débit très rapide (${n1(m.wordsPerSecond)} mots/s) : plus dur à suivre`);
  if (m.cleanStart && m.cleanEnd) strengths.push("Commence et finit sur des phrases entières");
  if (m.silenceRatio > 0.15) weaknesses.push(`Silences : ${pct(m.silenceRatio)} du passage`);
  if (m.fillerRatio > 0.04) weaknesses.push(`Hésitations : ${pct(m.fillerRatio)} des mots`);
  if (m.loudness && m.loudness.meanDb < -38) weaknesses.push("Voix faible");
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
      points: Math.round((Math.min(10, Math.max(0, e.scores[c.id] ?? 0)) / 10) * c.weight),
      max: c.weight,
      source: c.source === "mesure" ? "mesuré" : "estimé",
    }));
    CRITERIA.forEach((c) => {
      const v = e.scores[c.id] ?? 0;
      const tag = c.source === "mesure" ? "mesuré" : "estimé";
      if (v >= 8) strengths.push(`${c.label} : ${v}/10 (${tag})`);
      else if (v <= 4 && c.id !== "trends") weaknesses.push(`${c.label} : ${v}/10 (${tag})`);
    });
    if (moment.hooks?.length) {
      const angle = moment.hookAngle ? ` (${HOOK_ANGLES[moment.hookAngle].toLowerCase()})` : "";
      strengths.push(
        `Accroche rédigée par l'IA${angle} : « ${moment.hook} »` +
          (moment.hookBasis ? `, fondée sur ce qui est dit : « ${moment.hookBasis} »` : ""),
      );
    } else if (moment.hook) strengths.push(`Accroche citée mot pour mot : « ${moment.hook} »`);
    else if (e.hookRejected) weaknesses.push(`Accroche proposée écartée : ${e.hookIssues?.[0] ?? "ce n'était pas une citation exacte"}`);
    else weaknesses.push("Pas d'accroche tirée du passage");
    if (e.preselected) strengths.push("Repéré aussi par les mesures automatiques avant l'IA");
    for (const p of e.penalties) weaknesses.push(`${p.label} (−${p.points}, ${p.source === "mesure" ? "mesuré" : "estimé"})`);
    if (e.confidence === "faible") weaknesses.push("Confiance faible : transcription ambiguë ou contexte incertain");
    const best = e.formats[0];
    // Total exact (les lignes affichées sont arrondies une à une).
    const total = Math.round(CRITERIA.reduce((s, c) => s + (Math.min(10, Math.max(0, e.scores[c.id] ?? 0)) / 10) * c.weight, 0));
    const penalty = e.penalties.reduce((s, p) => s + p.points, 0);
    return {
      basis: "editorial",
      summary:
        `Grille sur 100 : ${total} points${penalty ? `, moins ${Math.min(40, penalty)} de pénalités` : ""} = ${moment.score}.` +
        (best ? ` Format le plus adapté : adéquation ${best.fit}/10.` : ""),
      strengths,
      weaknesses,
      rows,
      penalties: e.penalties,
      measured: e.measured,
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
        measured.push(`pic à +${Math.round(above)} dB au-dessus du niveau habituel de la vidéo`, `moment fort à ${n1(at * l.step - moment.start)} s du début du clip`, `son fort sur ${pct(loud)} du clip`);
        if (above >= 10) strengths.push(`Pic sonore net (+${Math.round(above)} dB) : action ou réaction marquée`);
        else weaknesses.push(`Pic sonore modéré (+${Math.round(above)} dB)`);
        if (at * l.step - moment.start <= 5) strengths.push("Le moment fort arrive dans les premières secondes");
        if (loud >= 0.3) strengths.push(`Intensité soutenue (${pct(loud)} du clip)`);
      }
    }
    weaknesses.push("Aucune parole : pas d'accroche ni de sous-titres automatiques, intérêt du contenu non évalué");
    return {
      basis: "sound",
      summary: `Vidéo sans parole exploitable : note de ${moment.score}/100 fondée uniquement sur l'intensité du son, comparée aux autres passages de la vidéo.`,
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
      measured = describeMeasures(m);
      penalties = measuredPenalties(m);
      fromMeasures(m, strengths, weaknesses);
      // Défauts mesurés maintenant : la note de cette ancienne analyse ne les déduisait pas.
      for (const p of penalties) weaknesses.push(`${p.label} (mesuré)`);
    }
  }
  if (moment.hook) strengths.push(`Accroche citée : « ${moment.hook} »`);
  else weaknesses.push("Pas d'accroche tirée du passage");
  return {
    basis: "legacy",
    summary:
      "Note globale donnée par l'IA lors d'une analyse antérieure au détail des critères. Les points ci-dessous " +
      "sont mesurés sur le passage. Relancez l'analyse pour obtenir la grille complète (public, accroche, narration, originalité…).",
    strengths,
    weaknesses,
    rows: [],
    penalties,
    measured,
  };
}

/** CRITERIA réexporté pour l'affichage (libellés de la grille). */
export { CRITERIA };
