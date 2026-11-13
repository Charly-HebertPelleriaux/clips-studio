/**
 * Manuel d'utilisation (page « Aide », app/aide), en français et en anglais.
 *
 * Chaque partie a un identifiant (ancre de l'adresse : /aide#studio), un titre, une phrase
 * d'introduction et des articles. Un article est une suite de blocs :
 *   p : paragraphe · list : liste à puces · steps : étapes numérotées · tip : astuce encadrée.
 * Dans les textes : **gras**, et [[Ctrl]] pour une touche du clavier.
 * Les raccourcis clavier sont ajoutés par la page elle-même (lib/shortcuts.ts).
 *
 * Garder les deux langues alignées : mêmes parties, mêmes identifiants, même ordre.
 */
import type { UiLanguage } from "@/i18n";

export type HelpBlock = { p: string } | { list: string[] } | { steps: string[] } | { tip: string };

export interface HelpArticle {
  id: string;
  title: string;
  blocks: HelpBlock[];
}

export interface HelpSection {
  id: string;
  title: string;
  intro: string;
  articles: HelpArticle[];
}

export interface HelpFaq {
  q: string;
  a: string;
}

export interface HelpContent {
  sections: HelpSection[];
  faq: HelpFaq[];
}

const fr: HelpContent = {
  sections: [
    {
      id: "premiers-pas",
      title: "Premiers pas",
      intro: "Une vidéo longue entre, des clips verticaux prêts à publier sortent. Trois étapes suffisent.",
      articles: [
        {
          id: "en-bref",
          title: "Le parcours en bref",
          blocks: [
            {
              steps: [
                "**Importez** une vidéo depuis l'accueil (fichier, dossier ou glisser-déposer), puis cliquez sur **Analyser**.",
                "Dans **Clips détectés**, l'IA vous propose les meilleurs passages, déjà montés : recadrés en 9:16, avec une accroche et des sous-titres.",
                "Cliquez sur **Exporter** pour télécharger un clip tel quel, ou sur **Modifier** pour l'ajuster dans le studio avant de l'exporter.",
              ],
            },
            {
              tip: "Tout se passe dans votre navigateur : votre vidéo n'est jamais envoyée sur un serveur. Seul le son est transmis à l'IA pour la transcription.",
            },
          ],
        },
        {
          id: "compte",
          title: "Faut-il un compte ?",
          blocks: [
            {
              p: "Sans compte, vous pouvez importer une vidéo et parcourir l'application. La **détection des clips par l'IA**, le **montage**, l'**export** et l'**historique des projets** demandent un compte gratuit.",
            },
            {
              p: "La connexion se fait sans mot de passe : saisissez votre adresse e-mail et cliquez sur le lien reçu. Le même lien crée le compte la première fois.",
            },
          ],
        },
      ],
    },
    {
      id: "importer",
      title: "Importer une vidéo",
      intro: "Le bouton « Importer une vidéo » de l'accueil accepte vos fichiers vidéo.",
      articles: [
        {
          id: "ajouter",
          title: "Ajouter des vidéos",
          blocks: [
            {
              list: [
                "**Importer une vidéo** ouvre le sélecteur de fichiers. Vous pouvez aussi **glisser-déposer** un ou plusieurs fichiers (ou un dossier entier) sur la zone d'import, ou coller un fichier ([[Ctrl]] + [[V]]).",
                "Le bouton **+** propose : **Fichiers vidéo**, **Dossier** (Chrome et Edge), une **Vidéo de test** d'une minute pour essayer, et l'import **depuis un drive** (voir ci-dessous).",
                "Jusqu'à 20 vidéos par analyse. Formats conseillés : **MP4**, **MOV** ou **WebM**.",
                "Une fois les vidéos ajoutées, le bouton devient **Analyser** ; [[Entrée]] lance l'analyse et [[/]] ramène au bouton depuis n'importe où sur l'accueil.",
              ],
            },
          ],
        },
        {
          id: "drive",
          title: "Importer depuis un drive",
          blocks: [
            {
              p: "**+** › **Depuis un drive** importe une vidéo rangée sur **Google Drive**, **OneDrive** (compte Microsoft personnel), **Dropbox** ou **MEGA**, sans passer par votre ordinateur.",
            },
            {
              steps: [
                "Choisissez le service : sa fenêtre s'ouvre (la première fois, il vous demande votre accord).",
                "Sélectionnez une ou plusieurs vidéos.",
                "Votre navigateur les télécharge, puis les ajoute comme des fichiers de l'ordinateur. **Annuler** arrête le téléchargement.",
              ],
            },
            {
              list: [
                "**MEGA** : collez le lien de partage du fichier, clé comprise (après « # »), dans le champ qui s'ouvre, ou directement sur la page ([[Ctrl]] + [[V]]). Les liens de dossier ne sont pas pris en charge.",
                "Accès limité : Google Drive et Dropbox ne donnent accès qu'aux vidéos choisies, OneDrive en lecture seule. La vidéo va directement du service à votre navigateur, sans passer par nos serveurs.",
                "Jusqu'à 4 Go par vidéo ; la durée dépend de votre connexion.",
              ],
            },
            { tip: "La fenêtre de connexion ne s'ouvre pas ? Autorisez les fenêtres pop-up pour ce site, puis réessayez." },
          ],
        },
        {
          id: "reprendre",
          title: "Reprendre un projet",
          blocks: [
            {
              p: "Vos projets apparaissent dans la barre latérale (avec un compte, ils vous suivent d'un appareil à l'autre). Cliquez sur l'un d'eux pour rouvrir son montage.",
            },
            {
              p: "La vidéo elle-même reste sur votre ordinateur : si le navigateur n'y a plus accès, il vous demande simplement de la sélectionner à nouveau. Le montage est retrouvé tel quel.",
            },
            { tip: "Renommer un projet : survolez-le et cliquez sur le crayon, ou sélectionnez-le au clavier et appuyez sur [[F2]]." },
          ],
        },
      ],
    },
    {
      id: "resultats",
      title: "Clips détectés",
      intro: "La page Résultats rassemble les passages que l'IA juge les plus forts, prêts à être exportés.",
      articles: [
        {
          id: "detection",
          title: "Comment les clips sont choisis",
          blocks: [
            {
              steps: [
                "Le son de la vidéo est extrait dans votre navigateur, puis transcrit par l'IA.",
                "Les passages qui commencent et finissent sur des phrases entières sont mesurés (débit, silences, hésitations, questions, chiffres, intensité de la voix).",
                "L'IA lit toute la transcription, choisit les meilleurs passages et rédige une accroche fidèle à ce qui est dit.",
              ],
            },
            {
              p: "Chaque clip dure entre **15 et 45 secondes**. Une vidéo sans parole reste possible : les passages sont alors choisis d'après l'intensité du son, sans accroche ni sous-titres.",
            },
            {
              tip: "Les résultats sont gardés dans ce navigateur : rouvrir la même vidéo plus tard ne consomme pas de nouvelles minutes d'IA.",
            },
          ],
        },
        {
          id: "note",
          title: "La note sur 100",
          blocks: [
            {
              p: "Chaque clip reçoit une note de potentiel. C'est une estimation argumentée, pas une prédiction de viralité. **Pourquoi cette note ?** détaille la grille : adéquation au format, public visé, force de l'accroche, cohérence, originalité, qualité audio, ainsi que les points forts, les points faibles et les pénalités.",
            },
          ],
        },
        {
          id: "actions",
          title: "Exporter ou modifier",
          blocks: [
            {
              list: [
                "Cliquez sur l'aperçu pour le lire : il montre le clip tel qu'il sera exporté (montage, accroche, sous-titres, silences retirés).",
                "**Exporter** : le clip est créé puis téléchargé. **Tout exporter** les enchaîne un par un.",
                "**Modifier** : le clip s'ouvre seul dans le studio.",
              ],
            },
          ],
        },
      ],
    },
    {
      id: "studio",
      title: "Monter dans le studio",
      intro: "Le studio affiche un seul clip à la fois, avec sa timeline et tous ses réglages.",
      articles: [
        {
          id: "montage",
          title: "Montage intelligent",
          blocks: [
            {
              p: "Le montage intelligent travaille en deux étapes. **1. Découpage en scènes** : le clip est coupé à chaque changement de l'image (le streamer passe en plein écran, revient à sa webcam, la retire…), pile sur la coupure. **2. Cadrage de chaque scène** : chaque scène est examinée seule et reçoit la composition adaptée à ce qu'elle montre :",
            },
            {
              list: [
                "**Plein écran** : un cadre 9:16 qui suit le sujet.",
                "**Carré flouté** : une zone carrée nette sur un fond flouté.",
                "**Image entière** : toute l'image, à pleine largeur, sur fond flouté.",
                "**Écran partagé** : webcam en haut, écran en bas (lives et tutoriels).",
              ],
            },
            {
              p: "La timeline montre les scènes (une coupure à chaque changement de scène). Pour changer le cadrage d'une scène, choisissez-le dans la liste des scènes du panneau **Montage intelligent** : le choix ne vaut que pour cette scène. **Recalculer** relance le montage automatique.",
            },
          ],
        },
        {
          id: "silences",
          title: "Silences et hésitations",
          blocks: [
            {
              p: "Les blancs trop longs et les « euh » sont retirés automatiquement, sans jamais couper un mot. Le résumé indique la durée gagnée. L'interrupteur permet de garder toutes les pauses ; le réglage par défaut se change dans **Paramètres › Montage**.",
            },
          ],
        },
        {
          id: "accroche",
          title: "L'accroche",
          blocks: [
            {
              list: [
                "Modifiez le texte librement, ou choisissez l'une des **accroches proposées par l'IA**.",
                "Durée d'affichage : **tout le clip** ou les **3 premières secondes**.",
                "**Glissez-la** dans l'aperçu pour la déplacer : elle s'aimante aux repères (centre, marges, sous la webcam…).",
                "Maintenez [[Alt]] pour la placer librement ; les flèches la déplacent au pixel près ([[Maj]] : 10 pixels).",
                "**Replacer automatiquement** la remet à sa place d'origine.",
              ],
            },
          ],
        },
        {
          id: "sous-titres",
          title: "Les sous-titres",
          blocks: [
            {
              list: [
                "Style **Classique**, **Karaoké** (le mot prononcé s'allume, offre Premium) ou **Aucun**.",
                "**Modifier le texte** déroule la liste des sous-titres du clip : corrigez un mot, l'aperçu suit. Un sous-titre vide est masqué. **Rétablir l'original** reprend la transcription.",
                "Pour les déplacer, mettez la lecture en pause pendant qu'un sous-titre est affiché, puis glissez-le.",
              ],
            },
          ],
        },
        {
          id: "moments",
          title: "Changer de clip",
          blocks: [
            {
              p: "Sous l'aperçu, le panneau **Moments forts** reprend tous les passages proposés. **Sélectionner** ouvre un autre clip dans le studio ; **Exporter** l'exporte directement.",
            },
          ],
        },
      ],
    },
    {
      id: "export",
      title: "Exporter",
      intro: "L'export fabrique un fichier MP4 directement dans votre navigateur.",
      articles: [
        {
          id: "format",
          title: "Le fichier exporté",
          blocks: [
            {
              list: [
                "Vidéo **MP4** verticale en **1080 × 1920**, prête pour TikTok, Instagram Reels et YouTube Shorts.",
                "**Aucun filigrane**, quelle que soit l'offre.",
                "Le fichier est téléchargé dès qu'il est prêt. Une modification du clip demande un nouvel export.",
              ],
            },
          ],
        },
        {
          id: "conseils",
          title: "Pour un export sans souci",
          blocks: [
            {
              list: [
                "Utilisez une version récente de **Chrome** ou **Edge** : Firefox et Safari ne savent pas encore produire ce format.",
                "**Gardez l'onglet ouvert** pendant l'export. Avec peu de mémoire, fermez les autres onglets.",
                "Dans le studio, [[Ctrl]] + [[Entrée]] ([[⌘]] + [[Entrée]] sur Mac) exporte le clip ouvert.",
                "Envie de faire autre chose pendant ce temps ? Activez la notification de fin d'export dans **Paramètres › Montage**.",
              ],
            },
          ],
        },
      ],
    },
    {
      id: "offres",
      title: "Compte, offres et crédits",
      intro: "L'offre Gratuite donne accès à tout l'essentiel ; Premium arrivera bientôt.",
      articles: [
        {
          id: "credits",
          title: "Les minutes d'IA",
          blocks: [
            {
              p: "Chaque minute de son transcrite par l'IA consomme une minute de crédit. Les crédits reviennent le 1er de chaque mois. Votre consommation est affichée en bas de la barre latérale et dans **Paramètres › Compte**.",
            },
            {
              p: "Le nombre de minutes, la durée maximale d'une vidéo et le nombre de moments proposés dépendent de l'offre : voir la page **Offres**.",
            },
          ],
        },
        {
          id: "premium",
          title: "Premium",
          blocks: [
            {
              p: "Premium ajoutera le cadrage automatique sur les visages, les sous-titres karaoké, plus de moments par analyse et plus de minutes d'IA. Il n'est pas encore en vente : **Mettre à niveau le forfait**, dans le menu du profil, mène à la page des offres.",
            },
          ],
        },
        {
          id: "deconnexion",
          title: "Se déconnecter",
          blocks: [
            {
              p: "Menu du profil (en bas de la barre latérale) › **Se déconnecter**. Pour fermer aussi les sessions ouvertes sur vos autres appareils : **Paramètres › Compte › Se déconnecter partout**.",
            },
          ],
        },
      ],
    },
    {
      id: "parametres",
      title: "Paramètres",
      intro: "Cliquez sur votre profil, en bas de la barre latérale, puis sur Paramètres.",
      articles: [
        {
          id: "general",
          title: "Ce que vous pouvez régler",
          blocks: [
            {
              list: [
                "**Langue** de l'interface : automatique (celle du navigateur), français ou anglais. Aussi accessible directement depuis le menu du profil.",
                "**Apparence** : sombre, claire ou celle du système.",
                "**Réduire les animations**.",
                "**Montage** : retirer d'emblée les silences, sous-titres karaoké par défaut (Premium), notification de fin d'export.",
                "**Données de ce navigateur** : effacer les transcriptions et analyses gardées ici.",
              ],
            },
            { tip: "Ces préférences sont gardées dans ce navigateur : sur un autre appareil, réglez-les à nouveau." },
          ],
        },
      ],
    },
  ],
  faq: [
    {
      q: "« Export impossible dans ce navigateur »",
      a: "L'export demande Chrome ou Edge à jour (encodage H.264). Ouvrez le site dans l'un d'eux : vos projets vous y attendent si vous êtes connecté.",
    },
    {
      q: "Le lien de connexion ne fonctionne pas",
      a: "Un lien ne sert qu'une fois et expire au bout d'un moment. Demandez-en un nouveau depuis la fenêtre de connexion, et pensez à vérifier vos courriers indésirables.",
    },
    {
      q: "On me demande de sélectionner à nouveau ma vidéo",
      a: "Le navigateur n'a plus accès au fichier (déplacé, renommé, ou autorisation retirée). Sélectionnez le même fichier : le montage est retrouvé tel quel.",
    },
    {
      q: "Mes crédits d'IA sont épuisés",
      a: "Ils reviennent le 1er du mois. En attendant, les vidéos déjà analysées restent disponibles, et vous pouvez toujours monter et exporter leurs clips.",
    },
    {
      q: "Aucun clip n'est proposé",
      a: "La vidéo est peut-être trop courte, sans passage qui se détache, ou sans son. Essayez une vidéo plus longue où quelqu'un parle.",
    },
    {
      q: "L'export est lent ou s'interrompt",
      a: "Gardez l'onglet au premier plan si possible, fermez les autres onglets et évitez de lancer plusieurs exports en même temps (ils s'enchaînent un par un).",
    },
  ],
};

const en: HelpContent = {
  sections: [
    {
      id: "premiers-pas",
      title: "Getting started",
      intro: "A long video goes in, vertical clips ready to post come out. It takes three steps.",
      articles: [
        {
          id: "en-bref",
          title: "The flow at a glance",
          blocks: [
            {
              steps: [
                "**Import** a video from the home page (file, folder or drag and drop), then click **Analyze**.",
                "In **Detected clips**, the AI suggests the best sections, already edited: framed in 9:16, with a hook and captions.",
                "Click **Export** to download a clip as is, or **Edit** to adjust it in the editor before exporting.",
              ],
            },
            {
              tip: "Everything happens in your browser: your video is never uploaded to a server. Only the sound is sent to the AI for transcription.",
            },
          ],
        },
        {
          id: "compte",
          title: "Do I need an account?",
          blocks: [
            {
              p: "Without an account, you can import a video and look around the app. **AI clip detection**, **editing**, **export** and **project history** require a free account.",
            },
            {
              p: "Signing in needs no password: enter your email address and click the link you receive. The same link creates your account the first time.",
            },
          ],
        },
      ],
    },
    {
      id: "importer",
      title: "Importing a video",
      intro: "The “Import a video” button on the home page takes your video files.",
      articles: [
        {
          id: "ajouter",
          title: "Adding videos",
          blocks: [
            {
              list: [
                "**Import a video** opens the file picker. You can also **drag and drop** one or more files (or a whole folder) onto the import area, or paste a file ([[Ctrl]] + [[V]]).",
                "The **+** button offers **Video files**, **Folder** (Chrome and Edge), a one-minute **Sample video** to try things out, and importing **from a cloud drive** (see below).",
                "Up to 20 videos per analysis. Recommended formats: **MP4**, **MOV** or **WebM**.",
                "Once videos are added, the button becomes **Analyze**; [[Enter]] starts the analysis and [[/]] brings you back to the button from anywhere on the home page.",
              ],
            },
          ],
        },
        {
          id: "drive",
          title: "Importing from a cloud drive",
          blocks: [
            {
              p: "**+** › **From a cloud drive** imports a video stored on **Google Drive**, **OneDrive** (personal Microsoft account), **Dropbox** or **MEGA**, without going through your computer.",
            },
            {
              steps: [
                "Choose the service: its window opens (the first time, it asks for your permission).",
                "Select one or more videos.",
                "Your browser downloads them, then adds them like files from your computer. **Cancel** stops the download.",
              ],
            },
            {
              list: [
                "**MEGA**: paste the file's share link, including the key (after “#”), into the field that opens, or straight onto the page ([[Ctrl]] + [[V]]). Folder links aren't supported.",
                "Limited access: Google Drive and Dropbox only share the videos you choose, OneDrive is read-only. The video goes straight from the service to your browser, never through our servers.",
                "Up to 4 GB per video; how long it takes depends on your connection.",
              ],
            },
            { tip: "The sign-in window doesn't open? Allow pop-ups for this site, then try again." },
          ],
        },
        {
          id: "reprendre",
          title: "Resuming a project",
          blocks: [
            {
              p: "Your projects appear in the sidebar (with an account, they follow you from one device to another). Click one to reopen its edit.",
            },
            {
              p: "The video itself stays on your computer: if the browser no longer has access to it, it simply asks you to select it again. Your edit comes back exactly as it was.",
            },
            { tip: "To rename a project, hover over it and click the pencil, or select it with the keyboard and press [[F2]]." },
          ],
        },
      ],
    },
    {
      id: "resultats",
      title: "Detected clips",
      intro: "The Results page gathers the sections the AI rates as the strongest, ready to export.",
      articles: [
        {
          id: "detection",
          title: "How clips are picked",
          blocks: [
            {
              steps: [
                "The video's sound is extracted in your browser, then transcribed by the AI.",
                "Sections that start and end on full sentences are measured (pace, silences, filler words, questions, figures, voice intensity).",
                "The AI reads the whole transcript, picks the best sections and writes a hook that stays true to what is said.",
              ],
            },
            {
              p: "Each clip lasts **15 to 45 seconds**. Videos without speech work too: sections are then picked by sound intensity, without a hook or captions.",
            },
            {
              tip: "Results are kept in this browser: reopening the same video later doesn't use AI minutes again.",
            },
          ],
        },
        {
          id: "note",
          title: "The score out of 100",
          blocks: [
            {
              p: "Each clip gets a potential score. It's a reasoned estimate, not a prediction of virality. **Why this score?** shows the breakdown: format fit, target audience, hook strength, coherence, originality, audio quality, plus strengths, weaknesses and penalties.",
            },
          ],
        },
        {
          id: "actions",
          title: "Export or edit",
          blocks: [
            {
              list: [
                "Click the preview to play it: it shows the clip exactly as it will be exported (edit, hook, captions, silences removed).",
                "**Export**: the clip is rendered, then downloaded. **Export all** exports them one after another.",
                "**Edit**: the clip opens on its own in the editor.",
              ],
            },
          ],
        },
      ],
    },
    {
      id: "studio",
      title: "Editing in the studio",
      intro: "The editor shows one clip at a time, with its timeline and all its settings.",
      articles: [
        {
          id: "montage",
          title: "Smart editing",
          blocks: [
            {
              p: "Smart editing works in two steps. **1. Splitting into scenes**: the clip is cut at every change of the picture (the streamer goes full screen, back to the webcam, removes it…), right on the cut. **2. Framing each scene**: each scene is looked at on its own and gets the layout that suits what it shows:",
            },
            {
              list: [
                "**Full screen**: a 9:16 frame that follows the subject.",
                "**Blurred square**: a sharp square area on a blurred background.",
                "**Whole image**: the whole image, full width, on a blurred background.",
                "**Split screen**: webcam on top, screen below (live streams and tutorials).",
              ],
            },
            {
              p: "The timeline shows the scenes (a cut at every scene change). To change a scene's framing, pick it in the scene list of the **Smart editing** panel: the choice only applies to that scene. **Recompute** runs the automatic edit again.",
            },
          ],
        },
        {
          id: "silences",
          title: "Silences and filler words",
          blocks: [
            {
              p: "Overly long pauses and “um”s are removed automatically, without ever cutting a word. The summary shows the time saved. The switch lets you keep every pause; the default is set in **Settings › Editing**.",
            },
          ],
        },
        {
          id: "accroche",
          title: "The hook",
          blocks: [
            {
              list: [
                "Edit the text freely, or pick one of the **hooks suggested by the AI**.",
                "Display time: the **whole clip** or the **first 3 seconds**.",
                "**Drag it** in the preview to move it: it snaps to guides (center, margins, below the webcam…).",
                "Hold [[Alt]] to place it freely; arrow keys nudge it pixel by pixel ([[Shift]]: 10 pixels).",
                "**Place automatically** puts it back where it started.",
              ],
            },
          ],
        },
        {
          id: "sous-titres",
          title: "Captions",
          blocks: [
            {
              list: [
                "Style: **Classic**, **Karaoke** (the spoken word lights up, Premium plan) or **None**.",
                "**Edit text** opens the list of the clip's captions: fix a word and the preview follows. An empty caption is hidden. **Restore original** brings back the transcript.",
                "To move them, pause while a caption is showing, then drag it.",
              ],
            },
          ],
        },
        {
          id: "moments",
          title: "Switching clips",
          blocks: [
            {
              p: "Below the preview, the **Highlights** panel lists every suggested section. **Select** opens another clip in the editor; **Export** exports it straight away.",
            },
          ],
        },
      ],
    },
    {
      id: "export",
      title: "Exporting",
      intro: "Export creates an MP4 file right in your browser.",
      articles: [
        {
          id: "format",
          title: "The exported file",
          blocks: [
            {
              list: [
                "A vertical **MP4** video at **1080 × 1920**, ready for TikTok, Instagram Reels and YouTube Shorts.",
                "**No watermark**, whatever your plan.",
                "The file downloads as soon as it's ready. Changing the clip requires a new export.",
              ],
            },
          ],
        },
        {
          id: "conseils",
          title: "For a smooth export",
          blocks: [
            {
              list: [
                "Use a recent version of **Chrome** or **Edge**: Firefox and Safari can't produce this format yet.",
                "**Keep the tab open** while exporting. Low on memory? Close your other tabs.",
                "In the editor, [[Ctrl]] + [[Enter]] ([[⌘]] + [[Enter]] on a Mac) exports the open clip.",
                "Want to do something else meanwhile? Turn on the export notification in **Settings › Editing**.",
              ],
            },
          ],
        },
      ],
    },
    {
      id: "offres",
      title: "Account, plans and credits",
      intro: "The Free plan covers all the essentials; Premium is coming soon.",
      articles: [
        {
          id: "credits",
          title: "AI minutes",
          blocks: [
            {
              p: "Each minute of sound transcribed by the AI uses one minute of credit. Credits come back on the 1st of every month. Your usage is shown at the bottom of the sidebar and in **Settings › Account**.",
            },
            {
              p: "The number of minutes, the maximum video length and the number of suggested moments depend on your plan: see the **Plans** page.",
            },
          ],
        },
        {
          id: "premium",
          title: "Premium",
          blocks: [
            {
              p: "Premium will add automatic face framing, karaoke captions, more moments per analysis and more AI minutes. It isn't on sale yet: **Upgrade plan**, in the profile menu, leads to the plans page.",
            },
          ],
        },
        {
          id: "deconnexion",
          title: "Signing out",
          blocks: [
            {
              p: "Profile menu (bottom of the sidebar) › **Sign out**. To also end the sessions open on your other devices: **Settings › Account › Sign out everywhere**.",
            },
          ],
        },
      ],
    },
    {
      id: "parametres",
      title: "Settings",
      intro: "Click your profile at the bottom of the sidebar, then Settings.",
      articles: [
        {
          id: "general",
          title: "What you can adjust",
          blocks: [
            {
              list: [
                "Interface **language**: automatic (your browser's), French or English. Also available straight from the profile menu.",
                "**Appearance**: dark, light or your system's.",
                "**Reduce motion**.",
                "**Editing**: remove silences right away, karaoke captions by default (Premium), export notification.",
                "**Data in this browser**: clear the transcripts and analyses kept here.",
              ],
            },
            { tip: "These preferences are kept in this browser: set them again on another device." },
          ],
        },
      ],
    },
  ],
  faq: [
    {
      q: "“Export isn't possible in this browser”",
      a: "Export needs an up-to-date Chrome or Edge (H.264 encoding). Open the site in one of them: your projects will be waiting if you're signed in.",
    },
    {
      q: "The sign-in link doesn't work",
      a: "A link works only once and expires after a while. Ask for a new one from the sign-in window, and remember to check your spam folder.",
    },
    {
      q: "I'm asked to select my video again",
      a: "The browser no longer has access to the file (moved, renamed, or permission removed). Select the same file: your edit comes back exactly as it was.",
    },
    {
      q: "My AI credits are used up",
      a: "They come back on the 1st of the month. Meanwhile, videos already analyzed stay available, and you can still edit and export their clips.",
    },
    {
      q: "No clip is suggested",
      a: "The video may be too short, have no section that stands out, or have no sound. Try a longer video where someone is speaking.",
    },
    {
      q: "Export is slow or stops",
      a: "Keep the tab in the foreground if you can, close other tabs and avoid starting several exports at once (they run one after another).",
    },
  ],
};

export const HELP: Record<UiLanguage, HelpContent> = { fr, en };
