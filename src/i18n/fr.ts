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
    placeholder: "Collez un ou plusieurs liens YouTube, ou ajoutez vos vidéos avec +",
    placeholderShort: "Lien YouTube ou vidéo avec +",
    add: "Ajouter des vidéos",
    addFiles: "Fichiers vidéo",
    addFilesHint: "Un ou plusieurs à la fois",
    addFolder: "Dossier",
    addFolderHint: "Toutes les vidéos qu'il contient",
    addSample: "Vidéo de test",
    addSampleHint: "1 minute, pour essayer",
    submit: "Analyser",
    analyzing: (done: number, total: number) => (total > 1 ? `Analyse ${done + 1}/${total}…` : "Analyse…"),
    dropHere: "Déposez vos vidéos ou dossiers ici",
    remove: (name: string) => `Retirer « ${name} »`,
    youtubeChecking: "Vérification…",
    youtubeUnavailable: "Vidéo introuvable ou privée",
    youtubeOffline: "Vérification impossible (connexion ?)",
    youtubeNotice:
      "Liens YouTube reconnus et vérifiés, mais pas encore analysables : YouTube ne permet pas de récupérer la vidéo elle-même. Pour l'instant, ajoutez le fichier vidéo avec +.",
    onlyLinks: "Ajoutez au moins un fichier vidéo pour lancer l'analyse.",
    busyExport: "Un export est en cours : attendez qu'il se termine pour analyser d'autres vidéos.",
    duplicateLink: "Ce lien est déjà dans la liste.",
    duplicateFiles: (n: number) => (n > 1 ? `${n} fichiers étaient déjà ajoutés.` : "Ce fichier est déjà ajouté."),
    notVideo: (n: number) =>
      n > 1 ? `${n} fichiers ignorés : ce ne sont pas des vidéos.` : "1 fichier ignoré : ce n'est pas une vidéo.",
    overflow: (max: number) => `${max} vidéos maximum par analyse : les suivantes n'ont pas été ajoutées.`,
    noVideoInFolder: "Aucune vidéo trouvée dans ce dossier.",
    notYoutube: "Lien non pris en charge : seules les vidéos YouTube sont reconnues.",
    notAVideo: "Ce lien YouTube n'est pas une vidéo (playlist ou chaîne) : collez le lien d'une vidéo.",
    plainText: "Le texte libre n'est pas encore utilisé : collez un lien YouTube ou ajoutez une vidéo avec +.",
    sampleError: "La vidéo de test n'a pas pu être chargée.",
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
