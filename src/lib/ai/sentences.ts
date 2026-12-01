/**
 * Découpage du texte en phrases et comparaison des mots, sans aucune dépendance : partagé par
 * l'analyse éditoriale (editorial.ts) et le repérage des prises ratées (lib/speech/retakes.ts),
 * qui s'exécute dans le moteur des silences sans charger le reste de l'analyse.
 */
import type { TranscriptWord } from "./transcript";

const SENTENCE_END = /[.!?…]["»”)]*$/;
/** Point d'abréviation : ne termine pas la phrase (« M. Dupont »). */
const ABBREVIATION = /^(m|mm|mme|mlle|mr|mrs|ms|dr|pr|st|vs|cf)\.$/i;
/** Un silence plus long que ceci termine une phrase, même sans ponctuation. */
const SENTENCE_PAUSE = 0.7;
/** Transcription ponctuée : en deçà, un silence en pleine phrase n'est qu'une respiration… */
const BREATH = 2.5;
/** … sauf si la phrase dure déjà plus que ceci. */
const LONG_SENTENCE = 20;
/** Mots sur lesquels aucune phrase complète ne finit : le silence qui suit est une hésitation. */
export const DANGLING = new Set(
  (
    "le la les l un une des du de d au aux et ou mais car que qu qui dont parce pour avec dans sur sans par " +
    "ce cet cette ces mon ma mes ton ta tes sa ses notre nos votre vos leurs je tu il ils si lorsque en chez vers " +
    "the a an and or but because of to with for in on at from my your his our their"
  ).split(" "),
);

/**
 * Nombre de mots-outils (« de », « la », « à »…) qui finissent un groupe de sous-titres sans
 * ponctuation : ils vont avec la suite (« je vais | à la plage », pas « je vais à la | plage »).
 * Deux au plus, et le groupe garde au moins `keep` mots. Idée d'AutoClip (MIT) et de HotClip.
 */
export function trailingLinks(group: readonly { text: string; pause?: boolean }[], keep = 1): number {
  let n = 0;
  while (n < 2 && group.length - n > keep) {
    const w = group[group.length - 1 - n];
    // Minuscules sans retirer les accents : « là » et « où » peuvent finir une phrase, pas « la ».
    const key = w.text.toLowerCase();
    if (w.pause || !/[\p{L}\d]$/u.test(w.text) || !(DANGLING.has(key) || key === "à")) break;
    n++;
  }
  return n;
}

/**
 * Pour chaque mot : termine-t-il une phrase ? (ponctuation finale, longue pause ou dernier mot)
 * Dans une transcription ponctuée (une fin de phrase pour 40 mots au moins, règle reprise de
 * ShortsFlow, MIT), une pause de moins de 2,5 s ne coupe plus la phrase : sinon un clip qui
 * s'arrête sur une respiration passait pour « fin nette ».
 */
export function sentenceEnds(words: readonly TranscriptWord[]): boolean[] {
  const marked = words.filter((w) => SENTENCE_END.test(w.text)).length;
  const punctuated = marked >= 5 && marked * 40 >= words.length;
  let begin = 0;
  return words.map((w, i) => {
    let end: boolean;
    if (i === words.length - 1) end = true;
    else if (SENTENCE_END.test(w.text)) end = !ABBREVIATION.test(w.text);
    else {
      const gap = words[i + 1].start - w.end;
      if (gap >= BREATH) end = true;
      else if (gap < SENTENCE_PAUSE || DANGLING.has(bare(w.text))) end = false;
      else end = !punctuated || w.end - words[begin].start >= LONG_SENTENCE;
    }
    if (end) begin = i + 1;
    return end;
  });
}

/** Texte comparable : minuscules, sans accents ni ponctuation. */
export const bare = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’'`´-]/g, " ")
    .replace(/[^a-z0-9 ]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** Marges autour des mots d'un passage : la voix ne commence ni ne s'arrête net. */
export const LEAD = 0.15;
export const TAIL = 0.25;

/**
 * Début d'un passage qui commence au mot `i` : LEAD avant lui, jamais plus de la moitié du silence
 * qui le précède (sinon on entend la fin du mot d'avant). Règle reprise d'OpenShorts (MIT).
 */
export function padStart(words: readonly TranscriptWord[], i: number): number {
  const gap = i > 0 ? words[i].start - words[i - 1].end : Infinity;
  return Math.max(0, words[i].start - Math.min(LEAD, Math.max(0, gap) / 2));
}

/** Fin d'un passage qui finit au mot `i` : TAIL après lui, au plus la moitié du silence qui suit. */
export function padEnd(words: readonly TranscriptWord[], i: number): number {
  const gap = i < words.length - 1 ? words[i + 1].start - words[i].end : Infinity;
  return words[i].end + Math.min(TAIL, Math.max(0, gap) / 2);
}
