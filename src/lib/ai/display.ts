/**
 * Affichage, dans la langue choisie, des textes gardés avec chaque analyse.
 *
 * Les pénalités, les mesures et les raisons d'écarter une accroche sont enregistrées en
 * français avec l'analyse (elles servent aussi d'indices envoyés à l'IA). En anglais, elles
 * sont traduites ici, au moment de l'affichage ; un texte inconnu est montré tel quel.
 */
import { getUiLanguage, t } from "../../i18n";

/** Sons reconnus (lib/audio/sound-events.ts, describeSounds) : « rires suivis d'une réaction »… */
export const SOUND_LINE =
  /^(rires|applaudissements|acclamations|cris|surprise sonore|bruits de jeu|bruit de foule|son inhabituel)( \((.*)\))?( dès le début)?( suivi(?:e|s|es)? d'une réaction| après une phrase)?$/;
const SOUND_NAMES: Record<string, string> = {
  rires: "laughter",
  applaudissements: "applause",
  acclamations: "cheering",
  cris: "screams",
  "surprise sonore": "sound surprise",
  "bruits de jeu": "game sounds",
  "bruit de foule": "crowd noise",
  "son inhabituel": "unusual sound",
};
function soundLine(m: RegExpMatchArray): string {
  let text = SOUND_NAMES[m[1]] ?? m[1];
  if (m[3]) text += ` (${m[3]})`;
  if (m[4]) text += " right at the start";
  if (m[5]?.includes("réaction")) text += " followed by a reaction";
  else if (m[5]) text += " after a sentence";
  return text;
}

/** Réactions visibles (lib/ai/reactions.ts, describeReactions) : « sourire visible avec des rires entendus »… */
export const REACTION_LINE =
  /^(rire visible|expression de choc|expression de surprise|sourire visible|bouche grande ouverte|réaction émotionnelle visible|mouvement soudain)( dès le début)?( avec des rires entendus| suivi d'une réaction| après un son ou un mouvement marquant| après une phrase| sans paroles)?$/;
const REACTION_NAMES: Record<string, string> = {
  "rire visible": "visible laugh",
  "expression de choc": "shocked expression",
  "expression de surprise": "surprised expression",
  "sourire visible": "visible smile",
  "bouche grande ouverte": "mouth wide open",
  "réaction émotionnelle visible": "visible emotional reaction",
  "mouvement soudain": "sudden movement",
};
const REACTION_CONTEXT: Record<string, string> = {
  " avec des rires entendus": " with laughter heard",
  " suivi d'une réaction": " followed by a reaction",
  " après un son ou un mouvement marquant": " after a striking sound or movement",
  " après une phrase": " after a sentence",
  " sans paroles": " without words",
};
function reactionLine(m: RegExpMatchArray): string {
  return (REACTION_NAMES[m[1]] ?? m[1]) + (m[2] ? " right at the start" : "") + (m[3] ? (REACTION_CONTEXT[m[3]] ?? m[3]) : "");
}

/** Une mesure enregistrée décrit-elle une réaction visible ? */
export function isReactionMeasure(text: string): boolean {
  return REACTION_LINE.test(text);
}

/** Une mesure enregistrée décrit-elle un son reconnu ? */
export function isSoundMeasure(text: string): boolean {
  return SOUND_LINE.test(text) || /^musique \d+ %$/.test(text);
}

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
  [/^musique (\d+) %$/, (m) => `music ${m[1]}%`],
  [SOUND_LINE, (m) => soundLine(m)],
  [REACTION_LINE, (m) => reactionLine(m)],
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
