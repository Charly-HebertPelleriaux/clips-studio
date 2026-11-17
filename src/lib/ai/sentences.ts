/**
 * Découpage du texte en phrases et comparaison des mots, sans aucune dépendance : partagé par
 * l'analyse éditoriale (editorial.ts) et le repérage des prises ratées (lib/speech/retakes.ts),
 * qui s'exécute dans le moteur des silences sans charger le reste de l'analyse.
 */
import type { TranscriptWord } from "./transcript";

const SENTENCE_END = /[.!?…]["»”)]*$/;
/** Un silence plus long que ceci termine une phrase, même sans ponctuation. */
const SENTENCE_PAUSE = 0.7;

/** Pour chaque mot : termine-t-il une phrase ? (ponctuation finale, longue pause ou dernier mot) */
export function sentenceEnds(words: readonly TranscriptWord[]): boolean[] {
  return words.map(
    (w, i) => i === words.length - 1 || SENTENCE_END.test(w.text) || words[i + 1].start - w.end >= SENTENCE_PAUSE,
  );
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
