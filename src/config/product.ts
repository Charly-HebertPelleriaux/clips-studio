/**
 * Identité du produit : tout le nom affiché dans l'application vient d'ici.
 *
 * NOM PROVISOIRE. Le nom définitif sera choisi après une recherche
 * d'antériorité à l'INPI ; il suffira alors de modifier ce fichier.
 */
export const PRODUCT = {
  /** Nom affiché (en-têtes, titres d'onglet, pied de page). */
  name: "Clips Studio",
  /** Phrase d'accroche courte, utilisée dans le titre de la page d'accueil. */
  tagline: "vos longues vidéos en clips courts",
  /** Description pour les moteurs de recherche. */
  description:
    "Découpez, recadrez et exportez vos vidéos pour TikTok, Reels et Shorts, directement dans votre navigateur.",
  /** Adresse publique du site (URL canoniques, sitemap, partages). À changer avec le domaine définitif. */
  url: "https://clips-studio-e8a.pages.dev",
  /** Préfixe des fichiers créés par l'application (vidéo de test, exports). */
  fileSlug: "clips-studio",
} as const;
