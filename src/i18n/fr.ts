/**
 * Textes de l'interface, en français.
 *
 * Les nouvelles pages lisent leurs textes ici ; les plus anciens composants
 * y seront migrés au fil des modifications. Pour traduire l'interface plus
 * tard, il suffira de créer un fichier `en.ts` de même forme.
 */
export const fr = {
  steps: {
    lockedNoVideo: "Importez d'abord une vidéo",
    lockedNoClip: "Ajoutez d'abord un extrait",
  },
  header: {
    changeVideo: "Changer de vidéo",
    exportingBadge: "Export en cours",
  },
  import: {
    title: "Nouveau projet",
    subtitle: "Deux réglages, une vidéo, et vous êtes dans le studio. Tout reste modifiable ensuite.",
    languageLabel: "Langue de la vidéo",
    languageHint: "Servira à la transcription et aux sous-titres (bientôt disponibles).",
    aspectLabel: "Format des clips",
    aspectHint: "Modifiable ensuite pour chaque clip.",
  },
  studio: {
    noVideoTitle: "Aucune vidéo ouverte",
    noVideoText:
      "La vidéo n'est jamais envoyée sur un serveur : après un rechargement de la page, il faut la choisir à nouveau.",
    noVideoAction: "Importer une vidéo",
    goToExport: (n: number) => `Exporter ${n} clip${n > 1 ? "s" : ""}`,
  },
  clips: {
    title: "Vos clips",
    empty: "Aucun clip pour l'instant.",
    emptyAction: "Choisir des passages dans le studio",
    edit: "Modifier",
    remove: "Supprimer",
    exportAll: (n: number) => `Tout exporter (${n})`,
    allReadyTitle: "Vos clips sont prêts",
    allReadyText: "Téléchargez-les, puis publiez-les sur TikTok, Reels ou Shorts.",
    another: "Créer d'autres clips",
    keepTabOpen: "Gardez cet onglet ouvert pendant l'export.",
  },
} as const;

export type UiTexts = typeof fr;
