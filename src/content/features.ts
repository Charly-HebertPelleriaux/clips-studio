/**
 * Les trois étapes présentées en bas de la page d'accueil.
 * Modifier un texte ou l'ordre se fait ici. Garder des textes courts et de longueur proche :
 * les trois colonnes restent ainsi alignées et équilibrées.
 */
export type FeatureKey = "extraction" | "montage" | "export";

export interface Feature {
  key: FeatureKey;
  title: string;
  text: string;
}

export const FEATURES: Feature[] = [
  {
    key: "extraction",
    title: "Extraction",
    text: "L'IA écoute votre vidéo et repère ses passages les plus forts.",
  },
  {
    key: "montage",
    title: "Montage",
    text: "Cadrage vertical, sous-titres et accroches, prêts et modifiables.",
  },
  {
    key: "export",
    title: "Exportation",
    text: "Des clips en 1080p, sans filigrane, pour TikTok, Reels et Shorts.",
  },
];
