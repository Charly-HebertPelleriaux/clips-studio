/**
 * Textes de publication de chaque clip (titre, 5 hashtags), une version par réseau :
 * TikTok, Instagram Reels et YouTube Shorts.
 *
 * Rédigés par l'IA dans le MÊME appel que l'analyse (fonction serveur « analyze », champ
 * `publish` de chaque passage) : aucun appel ni coût supplémentaire à l'ouverture d'un clip.
 * Comme pour les accroches, on ne leur fait pas confiance telles quelles :
 * - aucun chiffre absent du passage, aucun nom propre absent de la vidéo (pas de fait inventé) ;
 * - pas de formule passe-partout (« Vous n'allez pas y croire », « Attendez la fin »…) ;
 * - longueurs adaptées à chaque réseau, 5 hashtags propres (sans doublon ni #fyp, #viral…).
 * Un titre écarté est remplacé par celui d'un autre réseau (déjà contrôlé),
 * sinon par l'accroche contrôlée du clip ; un hashtag écarté n'est jamais remplacé par un inventé.
 * Fonctions pures (tests/publish.test.ts).
 */
import { bare, wordRange } from "./editorial";
import { factCheck, isCliche } from "./hooks";
import type { TranscriptWord } from "./transcript";

export const PLATFORMS = ["tiktok", "reels", "shorts"] as const;
export type Platform = (typeof PLATFORMS)[number];

/** Textes prêts à publier sur un réseau. */
export interface PublishText {
  title: string;
  /** Avec le « # » : 2 sur le sujet exact, 2 sur la niche, 1 large (5 si l'IA en a proposé assez de valables). */
  hashtags: string[];
}

export type PublishTexts = Record<Platform, PublishText>;

/** Longueur maximale du titre par réseau (caractères). */
export const PUBLISH_LIMITS: Record<Platform, { title: number }> = {
  // Légende courte : la vidéo occupe l'écran, seule la première ligne est lue.
  tiktok: { title: 80 },
  // Première ligne visible avant « plus » ≈ 125 caractères.
  reels: { title: 100 },
  // Titre YouTube limité à 100 caractères.
  shorts: { title: 100 },
};
// 5 : plafond d'Instagram ; 2 sujet exact, 2 niche, 1 large.
const HASHTAGS_MAX = 5;
/** Hashtags sans sujet : ils prendraient une des 5 places pour rien. */
const EMPTY_HASHTAGS = new Set(["fyp", "foryou", "foryoupage", "pourtoi", "viral", "trending", "explore", "explorepage"]);
const HASHTAG_LENGTH = 30;

const oneLine = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

/** Titre : une ligne, sans guillemets autour ni hashtags, sans point final. */
export function tidyTitle(v: unknown, max: number): string {
  const t = oneLine(v)
    .replace(/(^|\s)#[\p{L}\p{N}_]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[«"“'\s]+|[»"”'\s]+$/g, "")
    .replace(/(?<![.…])\.$/, "")
    .trim();
  if (!t || t.length > max) return "";
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Hashtag propre (« #MotClé ») ou vide : lettres, chiffres et « _ » seulement, 2 à 30 caractères. */
export function tidyHashtag(v: unknown): string {
  const body = oneLine(v)
    .replace(/^#+/, "")
    .replace(/[\s-]+/g, "")
    .replace(/[^\p{L}\p{N}_]/gu, "");
  if (body.length < 2 || body.length > HASHTAG_LENGTH || !/\p{L}/u.test(body)) return "";
  return `#${body}`;
}

/** Morceaux d'un hashtag en « CamelCase » (#ElonMusk → Elon, Musk). */
const camelParts = (tag: string) => tag.slice(1).match(/\p{Lu}[\p{Ll}\p{N}]*|[\p{Ll}\p{N}]+/gu) ?? [];

/**
 * Un hashtag est-il acceptable ? Pas de chiffre absent du passage ; un hashtag avec des majuscules
 * est lu comme un nom propre (#ElonMusk) : chacun de ses morceaux doit être dit dans la vidéo.
 * Les hashtags thématiques en minuscules (#entrepreneuriat) sont libres.
 */
export function hashtagIssue(tag: string, passage: string, known: string): string | null {
  const parts = camelParts(tag);
  const facts = factCheck(parts.join(" ").toLowerCase(), passage, known);
  if (!facts.ok) return facts.reason;
  if (/\p{Lu}/u.test(tag.slice(1))) {
    const vocabulary = new Set(bare(known).split(" "));
    const missing = parts.find((p) => /^\p{Lu}/u.test(p) && !vocabulary.has(bare(p)));
    if (missing) return `nom absent de la vidéo (« ${tag} »)`;
  }
  return null;
}

/** Contrôle d'un texte rédigé : formule creuse, chiffre ou nom inventé. */
function textIssue(text: string, passage: string, known: string): string | null {
  if (isCliche(text)) return `formule passe-partout (« ${text} »)`;
  const facts = factCheck(text, passage, known);
  return facts.ok ? null : facts.reason;
}

export interface PublishContext {
  words: TranscriptWord[];
  start: number;
  end: number;
  /** Noms et références relevés dans la vidéo (un texte peut les citer). */
  known?: string[];
  /** Accroche contrôlée du clip, sans émojis : titre de repli. */
  fallbackTitle?: string;
}

/**
 * Proposition de l'IA (champ `publish`) → textes contrôlés pour les trois réseaux, ou null si
 * l'IA n'a rien proposé d'exploitable (analyse ancienne, réponse incomplète).
 */
export function parsePublish(raw: unknown, ctx: PublishContext): { texts: PublishTexts; issues: string[] } | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const range = wordRange(ctx.words, ctx.start, ctx.end);
  const passage = range ? ctx.words.slice(range[0], range[1] + 1).map((w) => w.text).join(" ") : "";
  const known = `${ctx.words.map((w) => w.text).join(" ")} ${(ctx.known ?? []).join(" ")}`;
  const issues: string[] = [];

  const draft = {} as Record<Platform, PublishText>;
  for (const p of PLATFORMS) {
    const v = (r[p] ?? {}) as Record<string, unknown>;
    let title = tidyTitle(v.title, PUBLISH_LIMITS[p].title);
    if (title) {
      const issue = textIssue(title, passage, known);
      if (issue) {
        issues.push(issue);
        title = "";
      }
    }
    const hashtags: string[] = [];
    for (const h of Array.isArray(v.hashtags) ? v.hashtags : []) {
      const tag = tidyHashtag(h);
      if (!tag || EMPTY_HASHTAGS.has(tag.slice(1).toLowerCase()) || hashtags.some((x) => x.toLowerCase() === tag.toLowerCase())) continue;
      const issue = hashtagIssue(tag, passage, known);
      if (issue) issues.push(issue);
      else hashtags.push(tag);
      if (hashtags.length === HASHTAGS_MAX) break;
    }
    draft[p] = { title, hashtags };
  }

  // Repli : ce qui a été écarté sur un réseau est repris d'un autre réseau (déjà contrôlé).
  const fallbackTitle = ctx.fallbackTitle ? tidyTitle(ctx.fallbackTitle, 100) : "";
  const texts = {} as PublishTexts;
  for (const p of PLATFORMS) {
    const others = PLATFORMS.filter((o) => o !== p).map((o) => draft[o]);
    const title =
      draft[p].title || others.map((o) => o.title).find((t) => t && t.length <= PUBLISH_LIMITS[p].title) || fallbackTitle;
    let hashtags = draft[p].hashtags;
    if (hashtags.length < HASHTAGS_MAX) {
      const extra = others.flatMap((o) => o.hashtags).filter((h) => !hashtags.some((x) => x.toLowerCase() === h.toLowerCase()));
      hashtags = [...hashtags, ...extra.filter((h, i) => extra.findIndex((x) => x.toLowerCase() === h.toLowerCase()) === i)].slice(0, HASHTAGS_MAX);
    }
    texts[p] = { title, hashtags };
  }
  if (PLATFORMS.every((p) => !texts[p].title && texts[p].hashtags.length === 0)) return null;
  return { texts, issues: [...new Set(issues)] };
}

/** Hashtags prêts à coller, sur une ligne. */
export const publishHashtags = (text: PublishText) => text.hashtags.slice(0, HASHTAGS_MAX).join(" ");

/** Tout le texte d'un réseau, prêt à coller : titre, puis hashtags. */
export function publishBlock(text: PublishText): string {
  return [text.title, publishHashtags(text)].filter(Boolean).join("\n\n");
}

/** Clip analysé avant les textes de publication : l'accroche contrôlée en titre, aucun hashtag (jamais inventé). */
export function fallbackPublish(title: string): PublishTexts {
  const text = { title: tidyTitle(title, 100) || oneLine(title), hashtags: [] };
  return { tiktok: text, reels: text, shorts: text };
}

/** Textes gardés avec une analyse : relus tels quels (une description ancienne est ignorée), en refusant ce qui n'a pas la bonne forme. */
export function isPublishTexts(v: unknown): v is PublishTexts {
  if (!v || typeof v !== "object") return false;
  return PLATFORMS.every((p) => {
    const x = (v as Record<string, unknown>)[p] as Record<string, unknown> | undefined;
    return !!x && typeof x.title === "string" && Array.isArray(x.hashtags) && x.hashtags.every((h) => typeof h === "string");
  });
}
