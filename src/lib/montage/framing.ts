/**
 * Styles de cadrage proposés à l'utilisateur (Préférences › Cadrage, studio) et leur lien avec les
 * compositions du moteur de montage (lib/montage/decide.ts). Règles pures, testées.
 * Depuis le moteur 17, un style = une composition :
 *
 *   Style          Composition du moteur
 *   fill           full   : plein cadre 9:16, qui suit le sujet
 *   fit            fit    : image entière sur fond flouté
 *   square         square : zone carrée nette sur fond flouté
 *   split          duo    : deux personnes, l'une au-dessus de l'autre
 *   three          trio   : une personne en haut, deux en bas
 *   four           quad   : quatre personnes, deux par deux
 *   screen         screen : écran montré en haut, en grand, la personne de la webcam en bas
 *   gameplay       split  : webcam en haut (un tiers), jeu en bas (deux tiers)
 *
 * Préférences :
 * - styles EXCLUS : obligatoire, le moteur ne les choisit jamais ;
 * - style PRÉFÉRÉ (ou « auto ») : simple indication, favorisé quand il convient au plan ; le moteur
 *   garde le dernier mot quand il ne convient pas (pas assez de personnes, pas de webcam…).
 * Plein cadre et image entière ne peuvent pas être exclus tous les deux : il reste toujours un
 * cadrage possible pour n'importe quelle vidéo.
 */
import type { CompositionMode } from "../edit-plan";

export const FRAMING_STYLES = ["fill", "fit", "square", "split", "three", "four", "screen", "gameplay"] as const;
export type FramingStyle = (typeof FRAMING_STYLES)[number];
export type FramingDefault = "auto" | FramingStyle;

export interface FramingPrefs {
  /** Style favorisé (ou « auto » : l'IA choisit seule parmi les styles autorisés). */
  preferred: FramingDefault;
  /** Styles jamais utilisés. */
  excluded: readonly FramingStyle[];
}

export const DEFAULT_FRAMING: FramingPrefs = { preferred: "auto", excluded: [] };

export const isFramingStyle = (v: unknown): v is FramingStyle => (FRAMING_STYLES as readonly unknown[]).includes(v);

/** Style auquel correspond une composition. */
export const STYLE_OF_MODE: Record<CompositionMode, FramingStyle> = {
  full: "fill",
  fit: "fit",
  square: "square",
  duo: "split",
  trio: "three",
  quad: "four",
  screen: "screen",
  split: "gameplay",
};

/** Composition qui réalise un style. */
export const MODE_OF_STYLE = Object.fromEntries(Object.entries(STYLE_OF_MODE).map(([m, s]) => [s, m])) as Record<FramingStyle, CompositionMode>;

export const styleOfMode = (mode: CompositionMode): FramingStyle => STYLE_OF_MODE[mode];

/**
 * Styles exclus nettoyés : connus, sans doublon, et jamais plein cadre ET image entière à la fois
 * (l'image entière est alors gardée).
 */
export function cleanExcluded(raw: unknown): FramingStyle[] {
  const list = Array.isArray(raw) ? [...new Set(raw.filter(isFramingStyle))] : [];
  const kept = list.includes("fill") && list.includes("fit") ? list.filter((s) => s !== "fit") : list;
  return FRAMING_STYLES.filter((s) => kept.includes(s));
}

/** Préférences de cadrage cohérentes : un style préféré exclu redevient « auto ». */
export function cleanFraming(prefs: Partial<FramingPrefs> | null | undefined): FramingPrefs {
  const excluded = cleanExcluded(prefs?.excluded);
  const preferred = isFramingStyle(prefs?.preferred) && !excluded.includes(prefs.preferred) ? prefs.preferred : "auto";
  return { preferred, excluded };
}

/** La composition est-elle permise ? (Exclusion : obligatoire.) */
export const modeAllowed = (mode: CompositionMode, prefs: FramingPrefs) => !prefs.excluded.includes(styleOfMode(mode));

/** La composition correspond-elle au style préféré ? */
export const modePreferred = (mode: CompositionMode, prefs: FramingPrefs) => prefs.preferred !== "auto" && styleOfMode(mode) === prefs.preferred;

/** Ce style peut-il être exclu sans laisser aucune vidéo sans cadrage possible ? */
export const canExclude = (style: FramingStyle, excluded: readonly FramingStyle[]) =>
  !((style === "fill" && excluded.includes("fit")) || (style === "fit" && excluded.includes("fill")));

/** Signature courte (clé des montages gardés : un autre réglage = un autre calcul). */
export function framingKey(prefs: FramingPrefs): string {
  if (prefs.preferred === "auto" && !prefs.excluded.length) return "";
  return `|cadrage:${prefs.preferred}:${prefs.excluded.join(",")}`;
}
