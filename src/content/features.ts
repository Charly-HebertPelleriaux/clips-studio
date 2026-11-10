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
    text: "L'IA écoute votre vidéo, la transcrit et note chaque passage selon son potentiel : anecdote, punchline, débat. Sans parole (jeu, musique), les passages sont choisis au son. Vous gardez les meilleurs en un clic.",
    status: "available",
    statusLabel: "Disponible · avec un compte gratuit",
    tech: ["Transcription mot à mot", "Score de pertinence", "Français · Anglais"],
  },
  {
    key: "montage",
    number: "02",
    title: "Montage",
    text: "Montage 9:16 automatique qui s'adapte au contenu : plein écran, image entière, écran partagé webcam et jeu. Sous-titres karaoké et accroche tirés de vos propres paroles, tout reste modifiable.",
    status: "available",
    statusLabel: "Disponible",
    tech: ["Montage automatique", "Écran partagé", "Sous-titres karaoké", "Accroches IA"],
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
