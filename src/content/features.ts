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
  /** Points clés, affichés sur une ligne (« A, b, c »). */
  tech: string[];
}

export const FEATURES: Feature[] = [
  {
    key: "extraction",
    number: "01",
    title: "Extraction",
    text: "L'IA transcrit votre vidéo et note chaque passage : anecdote, punchline, débat. Sans parole, elle choisit au son. Vous gardez les meilleurs en un clic.",
    status: "available",
    statusLabel: "Disponible avec un compte gratuit",
    tech: ["Transcription mot à mot", "score de pertinence", "français et anglais"],
  },
  {
    key: "montage",
    number: "02",
    title: "Montage",
    text: "Un montage 9:16 qui s'adapte au contenu (plein écran, image entière, écran partagé webcam et jeu), avec sous-titres et accroche tirés de vos paroles. Tout reste modifiable.",
    status: "available",
    statusLabel: "Disponible",
    tech: ["Montage automatique", "écran partagé", "sous-titres karaoké", "accroches IA"],
  },
  {
    key: "export",
    number: "03",
    title: "Exportation",
    text: "Un MP4 en 1080p encodé dans votre navigateur : aucun téléversement, aucun filigrane, aucune file d'attente.",
    status: "available",
    statusLabel: "Disponible",
    tech: ["Encodage local", "H.264 + AAC", "sans filigrane"],
  },
];
