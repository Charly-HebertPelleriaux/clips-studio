import { visualAllowed, type Offer } from "@/lib/offer";
import type { VisualPreference } from "@/lib/preferences";

/**
 * Bouton « Réflexion » du cadre de saisie : modèle Gemini de l'analyse.
 * - Auto : le meilleur modèle de l'offre (Gemini Flash avec l'analyse Supérieure, sinon Flash-Lite) ;
 * - Standard : Gemini Flash-Lite ;
 * - Supérieur : Gemini Flash (offres avec analyse Supérieure : Ultra).
 * « Analyse approfondie » (même menu) : l'analyse visuelle des passages retenus (Pro, Ultra), faite
 * avec le même modèle. Elle vaut accord pour l'envoi des images (préférence visualAnalysis).
 *
 * Le serveur reste juge : jamais plus que l'offre, quoi que demande l'application.
 */
export const ANALYSIS_LEVELS = ["auto", "standard", "superior"] as const;
export type AnalysisLevel = (typeof ANALYSIS_LEVELS)[number];
export type LevelModel = "lite" | "flash";

export const DEFAULT_LEVEL: AnalysisLevel = "auto";

export const isAnalysisLevel = (v: unknown): v is AnalysisLevel => (ANALYSIS_LEVELS as readonly unknown[]).includes(v);

/** Choix compris dans l'offre ? (Supérieur : analyse Supérieure de l'offre.) */
export const levelAllowed = (level: AnalysisLevel, offer: Offer | null | undefined): boolean =>
  level !== "superior" || Boolean(offer?.deepAnalysis);

/** Modèles réellement utilisés : texte, et analyse approfondie (null : pas d'images envoyées). */
export function analysisModels(
  level: AnalysisLevel,
  offer: Offer | null | undefined,
  consent: VisualPreference,
): { text: LevelModel; vision: LevelModel | null } {
  const text: LevelModel = level !== "standard" && offer?.deepAnalysis ? "flash" : "lite";
  return { text, vision: consent === "on" && visualAllowed(offer) ? text : null };
}
