/**
 * Accroches à l'écran rédigées par l'IA : de vrais hooks, pas forcément des citations.
 *
 * L'IA (fonction serveur « analyze ») propose pour chaque passage : l'idée la plus accrocheuse,
 * un angle (curiosité, surprise…), la phrase du passage sur laquelle l'accroche repose (citée mot
 * pour mot) et 3 formulations avec 0 à 2 émojis. Ici, on ne leur fait pas confiance telles quelles :
 * - l'accroche doit reposer sur une phrase réellement dite dans le passage ;
 * - aucun chiffre absent du passage, aucun nom propre absent de la vidéo (pas de fait inventé) ;
 * - pas de formule passe-partout ou trompeuse (« Vous n'allez pas y croire », « Attendez la fin »…) ;
 * - pas de texte tout en majuscules, ni trop court, ni trop long ; 2 émojis au plus.
 * Puis on choisit la formulation qui tient à l'écran selon le format (`pickHook`).
 * Fonctions pures (tests/hooks.test.ts).
 */
import { HOOK_MAX_LENGTH, type AspectRatio } from "../edit-plan";
import { pickEmojis, stripEmojis, visualLength } from "../emoji";
import { HOOK_TEXT_SIZE, hookMaxWidth } from "../video/overlays";
import { bare, verifyQuote, wordRange } from "./editorial";
import type { TranscriptWord } from "./transcript";
import { section } from "../../i18n";

/** Angles d'accroche (noms affichés dans la langue choisie : i18n, « hookAngles »). */
export const HOOK_ANGLES = section("hookAngles");
export type HookAngle = keyof typeof HOOK_ANGLES;

/** Longueur maximale d'une formulation (sans émojis). */
const TEXT_MAX = 80;
const WORDS_MIN = 2;
const WORDS_MAX = 14;

// ---------- Mise au propre ----------

/** Texte d'une formulation : sans émojis, hashtags ni guillemets autour, majuscule au début, sans point final. */
export function tidyHookText(v: unknown): string {
  if (typeof v !== "string") return "";
  let t = stripEmojis(v)
    .replace(/(^|\s)#[\p{L}\p{N}_]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[«"“'\s]+|[»"”'\s]+$/g, "")
    .replace(/\.{3}$/, "…")
    .replace(/(?<![.…])\.$/, "")
    .trim();
  if (t.length > TEXT_MAX) return "";
  t = t.charAt(0).toUpperCase() + t.slice(1);
  return t;
}

// ---------- Contrôles : pas de fait inventé, pas de formule creuse ----------

/** Formules passe-partout, artificielles ou trompeuses (texte « comparable » : minuscules, sans accents). */
const CLICHES: RegExp[] = [
  /\b(vous n allez|vous allez|tu ne vas|tu vas) pas (le |y )?croire\b/,
  /\b(vous ne devinerez|tu ne devineras|tu devineras) jamais\b/,
  /\b(regardez|regarde|attendez|attends|restez|reste)( bien)? jusqu a la fin\b/,
  /\b(attendez|attends|regardez|regarde) la fin\b/,
  /\bla (fin|suite) va vous\b/,
  /\bpersonne ne (vous |te )?(en )?parle\b/,
  /^(c est )?(incroyable|dingue|fou|ouf|choquant)$/,
  /\bpartie \d+\b/,
  /\byou (won t|will not|wont) believe\b/,
  /\byou ll never guess\b/,
  /\bwait (for it|till the end|until the end)\b/,
  /\bwatch (till|until|to) the end\b/,
  /\bnobody (is )?talk(s|ing)? about\b/,
  /^(this is )?(insane|crazy|unbelievable|shocking)$/,
  /\bpart \d+\b/,
];

const SCALES: Record<string, number> = {
  k: 1e3, mille: 1e3, thousand: 1e3, million: 1e6, millions: 1e6, milliard: 1e9, milliards: 1e9, billion: 1e9, billions: 1e9,
};

/** Nombres écrits en chiffres (« 2 000 », « 2,5 », « 19h », « 3 millions » → 2000, 2.5, 19, 3000000). */
export const numbersIn = (text: string): string[] => numberMentions(text).map((n) => n.value);

/** Nombres écrits en chiffres, avec leur forme écrite (pour l'afficher). */
function numberMentions(text: string): { value: string; text: string }[] {
  let t = text;
  // Séparateurs de milliers : « 2 000 », « 2.000 », espaces insécables.
  for (let i = 0; i < 3; i++) t = t.replace(/(\d)[\s  .](?=\d{3}(?!\d))/g, "$1");
  t = t.replace(/(\d),(\d)/g, "$1.$2");
  return [...t.matchAll(/(\d+(?:\.\d+)?)(?:[\s  ]*(k|mille|thousand|millions?|milliards?|billions?)\b)?/gi)].map(([all, n, scale]) => ({
    value: String(Number(n) * (scale ? SCALES[scale.toLowerCase()] : 1)),
    text: all.trim(),
  }));
}

const NUMBER_WORDS: Record<string, number> = {
  zero: 0, un: 1, une: 1, premier: 1, premiere: 1, deux: 2, deuxieme: 2, trois: 3, quatre: 4, cinq: 5,
  six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, treize: 13, quatorze: 14,
  quinze: 15, seize: 16, vingt: 20, vingts: 20, trente: 30, quarante: 40, cinquante: 50,
  soixante: 60, cent: 100, cents: 100, mille: 1000, million: 1e6, millions: 1e6, milliard: 1e9, milliards: 1e9,
  one: 1, first: 1, two: 2, three: 3, four: 4, five: 5, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70,
  eighty: 80, ninety: 90, hundred: 100, thousand: 1000, billion: 1e9, billions: 1e9,
};

/** Nombres dits en toutes lettres (« dix-neuf », « quatre-vingt-dix », « deux mille vingt-quatre »…). */
export function spokenNumbers(text: string): string[] {
  const out: number[] = [];
  let total = 0;
  let cur = 0;
  let active = false;
  const flush = () => {
    if (active) out.push(total + cur);
    total = 0;
    cur = 0;
    active = false;
  };
  for (const t of bare(text).split(" ")) {
    const v = NUMBER_WORDS[t];
    if (v === undefined) {
      if ((t === "et" || t === "and") && active) continue;
      flush();
      continue;
    }
    active = true;
    if (v === 100) cur = (cur || 1) * 100;
    else if (v >= 1000) {
      total += (cur || 1) * v;
      cur = 0;
    } else if (v === 20 && cur % 100 === 4 && t.startsWith("vingt")) cur += 76; // quatre-vingt(s)
    else cur += v;
  }
  flush();
  return out.map(String);
}

/** Noms propres d'une accroche : mots à majuscule qui ne commencent pas une phrase. */
export function properNouns(text: string): string[] {
  const tokens = text.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  tokens.forEach((tok, i) => {
    if (i === 0 || /[.!?…:]["»”']?$/.test(tokens[i - 1])) return;
    const w = (tok.replace(/^[«"“'(\[]+|[»"”'.,!?…:;)\]]+$/g, "").split(/[’']/).pop() ?? "").trim();
    if (/^\p{Lu}/u.test(w)) out.push(w);
  });
  return out;
}

export type HookVerdict = { ok: true } | { ok: false; reason: string };

/**
 * Une formulation est-elle acceptable ?
 * `passage` : ce qui est dit dans le clip ; `known` : tout ce qui est dit dans la vidéo (et les
 * références relevées par l'IA).
 */
export function vetHook(text: string, passage: string, known: string): HookVerdict {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length < WORDS_MIN) return { ok: false, reason: "trop courte" };
  if (words.length > WORDS_MAX || text.length > TEXT_MAX) return { ok: false, reason: "trop longue" };
  const letters = text.replace(/[^\p{L}]/gu, "");
  if (letters.length >= 8 && letters === letters.toUpperCase() && letters !== letters.toLowerCase()) {
    return { ok: false, reason: "écrite tout en majuscules" };
  }
  if (isCliche(text)) return { ok: false, reason: `formule passe-partout (« ${text} »)` };
  return factCheck(text, passage, known);
}

/** Formule passe-partout ou trompeuse (« Vous n'allez pas y croire », « Attendez la fin »…) ? */
export function isCliche(text: string): boolean {
  const plain = bare(text);
  return CLICHES.some((re) => re.test(plain));
}

/**
 * Aucun fait inventé : tout chiffre doit être dit dans le passage, tout nom propre dans la vidéo
 * (`known` : ce qui est dit dans la vidéo et les références relevées par l'IA).
 * Sert aux accroches et aux textes de publication (`publish.ts`).
 */
export function factCheck(text: string, passage: string, known: string): HookVerdict {
  const said = new Set([...numbersIn(passage), ...spokenNumbers(passage)]);
  const invented = numberMentions(text).find((n) => !said.has(n.value));
  if (invented) return { ok: false, reason: `chiffre absent du passage (« ${invented.text} »)` };

  const vocabulary = new Set(bare(known).split(" "));
  const stranger = properNouns(text).find((name) =>
    bare(name)
      .split(" ")
      .some((part) => part.length > 1 && !vocabulary.has(part)),
  );
  if (stranger) return { ok: false, reason: `nom absent de la vidéo (« ${stranger} »)` };
  return { ok: true };
}

/** La phrase d'appui a-t-elle bien été dite (à quelques mots près) dans le passage ? */
function roughlySaid(basis: string, passage: string): boolean {
  const said = new Set(bare(passage).split(" "));
  const content = bare(basis)
    .split(" ")
    .filter((w) => w.length >= 3);
  if (content.length < 3) return false;
  return content.filter((w) => said.has(w)).length / content.length >= 0.7;
}

// ---------- Proposition de l'IA → accroches contrôlées ----------

export interface HookPlan {
  /** Formulations acceptées, émojis compris, de la meilleure à la moins bonne. */
  hooks: string[];
  angle: HookAngle | null;
  /** L'idée, l'émotion ou l'information la plus accrocheuse du passage (selon l'IA). */
  idea: string;
  /** Phrase du passage sur laquelle repose l'accroche ; citation exacte si `exact`. */
  basis: string;
  exact: boolean;
  /**
   * L'IA juge qu'un texte à l'écran desservirait ce clip (première seconde qui accroche seule, sujet
   * grave…) : sa raison (vide si elle n'en donne pas) ; null sinon. Les formulations restent proposées.
   */
  skip: string | null;
  /** Pourquoi des formulations ont été écartées. */
  issues: string[];
}

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

export function parseHookPlan(
  raw: unknown,
  ctx: { words: TranscriptWord[]; start: number; end: number; known?: string[] },
): HookPlan | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const range = wordRange(ctx.words, ctx.start, ctx.end);
  const passage = range ? ctx.words.slice(range[0], range[1] + 1).map((w) => w.text).join(" ") : "";
  const known = `${ctx.words.map((w) => w.text).join(" ")} ${(ctx.known ?? []).join(" ")}`;

  const basisRaw = clean(r.basis, 240);
  const exact = basisRaw ? verifyQuote(basisRaw, ctx.words, ctx.start, ctx.end) : null;
  const grounded = exact ?? (basisRaw && roughlySaid(basisRaw, passage) ? basisRaw : null);
  const angle = typeof r.angle === "string" && r.angle in HOOK_ANGLES ? (r.angle as HookAngle) : null;

  const hooks: string[] = [];
  const issues: string[] = [];
  if (!grounded) {
    issues.push(basisRaw ? "elle ne reposait sur aucune phrase retrouvée dans le passage" : "l'IA n'a pas indiqué sur quoi elle reposait");
  } else {
    const variants = Array.isArray(r.variants) ? r.variants.slice(0, 4) : [];
    for (const v of variants) {
      const variant = (v ?? {}) as Record<string, unknown>;
      const text = tidyHookText(variant.text);
      if (!text) {
        issues.push("trop longue");
        continue;
      }
      const verdict = vetHook(text, passage, known);
      if (!verdict.ok) {
        issues.push(verdict.reason);
        continue;
      }
      const emojis = pickEmojis([...(Array.isArray(variant.emojis) ? variant.emojis : []), variant.text], 2);
      const full = (emojis.length ? `${text} ${emojis.join("")}` : text).slice(0, HOOK_MAX_LENGTH);
      if (!hooks.some((h) => bare(h) === bare(full))) hooks.push(full);
    }
  }
  return {
    hooks,
    angle,
    idea: clean(r.idea, 140),
    basis: grounded ?? "",
    exact: Boolean(exact),
    skip: r.useful === false ? clean(r.skipReason, 160) : null,
    issues: [...new Set(issues)],
  };
}

// ---------- Longueur adaptée à l'écran ----------

/** Lignes visées pour l'accroche : 3 en vertical, 2 sinon (elle ne doit pas masquer l'image). */
const HOOK_LINES = (W: number, H: number) => (W < H ? 3 : 2);
/** Largeur moyenne d'un caractère gras (fraction de la taille du texte) et remplissage moyen des lignes. */
const CHAR_WIDTH = 0.6;
const LINE_FILL = 0.85;

/**
 * Nombre de caractères (un émoji compte pour deux) qui tiennent à l'écran à la taille normale
 * de l'accroche, selon le format. Même calcul que la mise en page (`layoutHook`) : au-delà, le
 * texte rapetisse.
 */
export function hookCharBudget(aspect: AspectRatio): number {
  const [W, H] = aspect.split(":").map(Number);
  const perLine = hookMaxWidth(W, H) / (CHAR_WIDTH * HOOK_TEXT_SIZE * Math.min(W, H));
  return Math.floor(perLine * HOOK_LINES(W, H) * LINE_FILL);
}

/** Meilleure formulation qui tient à l'écran ; sinon la plus courte. */
export function pickHook(hooks: readonly string[], aspect: AspectRatio): string {
  const budget = hookCharBudget(aspect);
  const fits = hooks.find((h) => visualLength(h) <= budget);
  if (fits) return fits;
  return [...hooks].sort((a, b) => visualLength(a) - visualLength(b))[0] ?? "";
}
