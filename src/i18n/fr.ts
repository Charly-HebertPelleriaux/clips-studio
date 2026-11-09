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
    youtubeUnavailable: "Vidéo introuvable ou privée",
    youtubeOffline: "Vérification impossible (connexion ?)",
    youtubeNotice: "YouTube ne permet pas de récupérer la vidéo : ajoutez le fichier avec +.",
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
