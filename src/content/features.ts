/**
 * Les trois étapes présentées en bas de la page d'accueil, dans l'ordre.
 * Leurs textes sont dans i18n/fr.ts et en.ts (t.home.features, même ordre). Garder des textes
 * courts et de longueur proche : les trois colonnes restent ainsi alignées et équilibrées.
 */
export type FeatureKey = "extraction" | "montage" | "export";

export interface Feature {
  key: FeatureKey;
}

export const FEATURES: Feature[] = [{ key: "extraction" }, { key: "montage" }, { key: "export" }];
