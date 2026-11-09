/**
 * Contenu de la section « fonctionnalités » de la page d'accueil.
 * Modifier un texte, un statut ou l'ordre des onglets se fait ici.
 *
 * `status` doit rester honnête : il dit ce qui fonctionne déjà.
 */
export type FeatureKey = "extraction" | "montage" | "export";
export type FeatureStatus = "available" | "partial" | "soon";

export interface Feature {
  key: FeatureKey;
  number: string;
  title: string;
  text: string;
  status: FeatureStatus;
  statusLabel: string;
  /** Briques techniques mises en avant sous forme de pastilles. */
  tech: string[];
}

export const FEATURES: Feature[] = [
  {
    key: "extraction",
    number: "01",
    title: "Extraction",
    text: "L'IA écoute votre vidéo, la transcrit et note chaque passage selon son potentiel : anecdote, punchline, débat. Vous gardez les meilleurs en un clic.",
    status: "soon",
    statusLabel: "Analyse IA : bientôt · sélection manuelle disponible",
    tech: ["Transcription mot à mot", "Score de pertinence", "Français · Anglais"],
  },
  {
    key: "montage",
    number: "02",
    title: "Montage",
    text: "Recadrage 9:16, 1:1 ou 16:9 ajusté à la souris. Sous-titres synchronisés et hook d'accroche générés à partir de vos propres paroles.",
    status: "partial",
    statusLabel: "Recadrage disponible · sous-titres et hooks : bientôt",
    tech: ["Recadrage précis", "Sous-titres karaoké", "Hooks IA"],
  },
  {
    key: "export",
    number: "03",
    title: "Exportation",
    text: "MP4 en 1080p (Full HD), encodé directement dans votre navigateur. Aucun téléversement, aucun filigrane, aucune file d'attente.",
    status: "available",
    statusLabel: "Disponible",
    tech: ["Encodage local", "H.264 + AAC", "Sans filigrane"],
  },
];
