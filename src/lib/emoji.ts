/**
 * Émojis dans les textes affichés à l'écran (accroches) : repérage, retrait, longueur visuelle.
 * Travaille sur des « graphèmes » (ce que l'œil voit comme un seul caractère) : un émoji composé
 * (👨‍👩‍👧, 👍🏽, 🇫🇷, 1️⃣) compte pour un seul émoji. Fonctions pures (tests/hooks.test.ts).
 */

const segmenter = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;

/** Découpe un texte en graphèmes. */
export function graphemes(text: string): string[] {
  if (segmenter) return [...segmenter.segment(text)].map((s) => s.segment);
  return [...text];
}

/** Symboles « pictographiques » qui ne sont pas des émojis pour le lecteur. */
const NOT_EMOJI = new Set(["©", "®", "™", "‼", "⁉", "↔", "↕", "ℹ"]);

/** Un graphème est-il un émoji ? */
export function isEmoji(g: string): boolean {
  const base = g.replace(/[︎️]/g, "");
  if (NOT_EMOJI.has(base)) return false;
  return /\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u.test(g);
}

/** Un mot n'est-il fait que d'émojis ? */
export const emojiOnly = (word: string) => {
  const gs = graphemes(word.trim());
  return gs.length > 0 && gs.every(isEmoji);
};

/** Émojis d'une liste de textes, dans l'ordre, sans doublon, `max` au plus. */
export function pickEmojis(values: readonly unknown[], max = 2): string[] {
  const out: string[] = [];
  for (const v of values) {
    if (typeof v !== "string") continue;
    for (const g of graphemes(v)) {
      if (out.length >= max) return out;
      if (isEmoji(g) && !out.includes(g)) out.push(g);
    }
  }
  return out;
}

/** Texte sans émojis (espaces resserrés). */
export const stripEmojis = (text: string) =>
  graphemes(text)
    .map((g) => (isEmoji(g) ? " " : g))
    .join("")
    .replace(/\s+/g, " ")
    .trim();

/** Longueur à l'écran, en caractères moyens : un émoji est environ deux fois plus large qu'une lettre. */
export const visualLength = (text: string) => graphemes(text).reduce((n, g) => n + (isEmoji(g) ? 2 : 1), 0);
