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
    exportingBadge: "Export en cours",
  },
  composer: {
    placeholder: "Lien YouTube ou vidéo",
    placeholderShort: "Lien YouTube ou vidéo",
    add: "Ajouter des vidéos",
    addFiles: "Fichiers vidéo",
    addFilesHint: "",
    addFolder: "Dossier",
    addFolderHint: "",
    addSample: "Vidéo de test",
    addSampleHint: "1 min",
    submit: "Analyser",
    analyzing: (done: number, total: number) => (total > 1 ? `Analyse ${done + 1}/${total}…` : "Analyse…"),
    dropHere: "Déposez vos vidéos",
    remove: (name: string) => `Retirer « ${name} »`,
    youtubeChecking: "Vérification…",
    youtubePrivate: "Vidéo privée",
    youtubeNotFound: "Vidéo introuvable ou supprimée",
    youtubeImport: "Importer depuis YouTube",
    youtubeImportHint: "Coller un lien",
    youtubeField: "Lien de la vidéo YouTube",
    youtubeFieldPlaceholder: "https://www.youtube.com/watch?v=…",
    youtubeImportButton: "Importer",
    youtubeInvalid: {
      empty: "Collez le lien d'une vidéo YouTube.",
      "not-a-link": "Ce texte n'est pas un lien.",
      "not-youtube": "Ce lien n'est pas un lien YouTube.",
      "not-a-video": "Ce lien mène à une chaîne ou une playlist, pas à une vidéo.",
      incomplete: "Lien incomplet : l'identifiant de la vidéo est tronqué. Copiez à nouveau le lien entier.",
    },
    youtubeWhy:
      "YouTube ne permet pas aux sites de récupérer ses vidéos (conditions d'utilisation) : le fichier doit venir de vous.",
    youtubeOwn: "Votre vidéo :",
    youtubeOpenStudio: "Ouvrir dans YouTube Studio",
    youtubeStudioSteps: "menu ⋮ › Télécharger, puis",
    youtubeAddDownloaded: "ajouter le fichier téléchargé",
    youtubeOther: "Vidéo d'une autre chaîne : demandez le fichier à son auteur, avec son accord pour la réutiliser.",
    youtubeLinked: (author: string) => (author ? `YouTube · ${author}` : "YouTube"),
    youtubeUnavailableHelp: "Cette vidéo n'est pas accessible publiquement : retirez le lien, ou ajoutez directement le fichier si vous l'avez.",
    youtubeOffline: "Vérification impossible (connexion ?)",
    onlyLinks: "Ajoutez un fichier vidéo.",
    busyExport: "Export en cours : patientez.",
    duplicateLink: "Ce lien est déjà dans la liste.",
    duplicateFiles: (n: number) => (n > 1 ? `${n} fichiers étaient déjà ajoutés.` : "Ce fichier est déjà ajouté."),
    notVideo: (n: number) =>
      n > 1 ? `${n} fichiers ignorés : ce ne sont pas des vidéos.` : "1 fichier ignoré : ce n'est pas une vidéo.",
    overflow: (max: number) => `${max} vidéos maximum par analyse : les suivantes n'ont pas été ajoutées.`,
    noVideoInFolder: "Aucune vidéo trouvée dans ce dossier.",
    notYoutube: "Seuls les liens YouTube sont acceptés.",
    notAVideo: "Ce lien n'est pas une vidéo YouTube.",
    plainText: "Collez un lien YouTube ou ajoutez une vidéo.",
    sampleError: "La vidéo de test n'a pas pu être chargée.",
  },
  studio: {
    noVideoTitle: "Aucune vidéo ouverte",
    noVideoAction: "Importer une vidéo",
    goToExport: (n: number) => `Exporter ${n} clip${n > 1 ? "s" : ""}`,
  },
  clips: {
    title: "Vos clips",
    empty: "Aucun clip pour l'instant.",
    emptyAction: "Ouvrir le studio",
    edit: "Modifier",
    remove: "Supprimer",
    exportAll: (n: number) => `Tout exporter (${n})`,
    allReadyTitle: "Vos clips sont prêts",
    another: "Créer d'autres clips",
    keepTabOpen: "Gardez cet onglet ouvert.",
  },
} as const;

export type UiTexts = typeof fr;
