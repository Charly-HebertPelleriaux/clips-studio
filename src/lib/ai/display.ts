/**
 * Affichage, dans la langue choisie, des textes gardés avec chaque analyse.
 *
 * Les pénalités, les mesures et les raisons d'écarter une accroche sont enregistrées en
 * français avec l'analyse (elles servent aussi d'indices envoyés à l'IA). En anglais, elles
 * sont traduites ici, au moment de l'affichage ; un texte inconnu est montré tel quel.
 */
import { getUiLanguage, t } from "../../i18n";

/** Libellé d'une pénalité enregistrée. */
export function storedPenalty(label: string): string {
  return t.stored.penalties[label] ?? label;
}

const MEASURES: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^débit ([\d,]+) mots\/s$/, (m) => `pace ${m[1].replace(",", ".")} words/s`],
  [/^silences (\d+) %$/, (m) => `silences ${m[1]}%`],
  [/^hésitations (\d+) %$/, (m) => `fillers ${m[1]}%`],
  [/^(\d+) questions?$/, (m) => `${m[1]} question${m[1] === "1" ? "" : "s"}`],
  [/^(\d+) chiffres?$/, (m) => `${m[1]} number${m[1] === "1" ? "" : "s"}`],
  [/^(\d+) pics? d'intensité de la voix$/, (m) => `${m[1]} voice intensity peak${m[1] === "1" ? "" : "s"}`],
  [/^voix faible$/, () => "weak voice"],
  [/^début net$/, () => "clean start"],
  [/^début coupé$/, () => "cut-off start"],
  [/^fin nette$/, () => "clean end"],
  [/^fin coupée$/, () => "cut-off end"],
];

/** Une mesure enregistrée (« débit 2,8 mots/s »…). */
export function storedMeasure(text: string): string {
  if (getUiLanguage() === "fr") return text;
  for (const [re, render] of MEASURES) {
    const m = text.match(re);
    if (m) return render(m);
  }
  return text;
}

const HOOK_ISSUES: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^trop courte$/, () => "too short"],
  [/^trop longue$/, () => "too long"],
  [/^écrite tout en majuscules$/, () => "written in all caps"],
  [/^formule passe-partout \(« (.*) »\)$/, (m) => `generic phrase (“${m[1]}”)`],
  [/^chiffre absent du passage \(« (.*) »\)$/, (m) => `number not in the section (“${m[1]}”)`],
  [/^nom absent de la vidéo \(« (.*) »\)$/, (m) => `name not in the video (“${m[1]}”)`],
  [/^elle ne reposait sur aucune phrase retrouvée dans le passage$/, () => "it wasn't based on any sentence found in the section"],
  [/^l'IA n'a pas indiqué sur quoi elle reposait$/, () => "the AI didn't say what it was based on"],
  [/^ce n'était pas une citation exacte$/, () => "it wasn't an exact quote"],
];

/** Raison enregistrée d'écarter une accroche. */
export function storedHookIssue(text: string | undefined): string {
  if (!text) return t.score.notExactQuote;
  if (getUiLanguage() === "fr") return text;
  for (const [re, render] of HOOK_ISSUES) {
    const m = text.match(re);
    if (m) return render(m);
  }
  return text;
}
