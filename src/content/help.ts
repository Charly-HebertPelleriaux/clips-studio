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
                "**Importez** une vidéo depuis l'accueil (fichier, dossier ou glisser-déposer), puis cliquez sur la flèche d'envoi (ou [[Entrée]]).",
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
      intro: "Au centre de l'accueil, le cadre de saisie reçoit vos vidéos et, si vous le souhaitez, une consigne pour l'IA.",
      articles: [
        {
          id: "ajouter",
          title: "Ajouter des vidéos",
          blocks: [
            {
              list: [
                "Le bouton **+**, en bas à gauche du cadre, propose : **Fichiers vidéo**, **Dossier** (Chrome et Edge) et **Depuis un drive** (voir ci-dessous). Vous pouvez aussi **glisser-déposer** un ou plusieurs fichiers (ou un dossier entier) dans le cadre, ou coller un fichier ([[Ctrl]] + [[V]]).",
                "Les vidéos ajoutées s'affichent en haut du cadre ; **×** en retire une.",
                "Jusqu'à 20 vidéos par analyse. Formats conseillés : **MP4**, **MOV** ou **WebM**.",
                "Écrivez dans le cadre ce que vous voulez retrouver (facultatif : « les moments les plus drôles »…), puis cliquez sur la **flèche** ou appuyez sur [[Entrée]] pour lancer l'analyse ([[Maj]] + [[Entrée]] va à la ligne). [[/]] place le curseur dans le cadre depuis n'importe où sur l'accueil.",
                "À gauche de la flèche, **Réflexion** choisit le modèle d'IA de l'analyse : **Auto** (le meilleur de votre offre, par défaut), **Standard** ou **Supérieur** (plus fin, offre Ultra). Le même menu active l'**Analyse approfondie** (Pro, Ultra ; voir **Clips détectés**).",
                "Le **micro** dicte la consigne au lieu de la taper (Chrome, Edge, Safari) : un clic lance la dictée, un autre l'arrête. Le navigateur demande l'accès au micro la première fois.",
              ],
            },
          ],
        },
        {
          id: "drive",
          title: "Importer depuis un drive",
          blocks: [
            {
              p: "**+** › **Depuis un drive** (survolez-le ou cliquez dessus) importe une vidéo rangée sur **Google Drive**, **Dropbox** ou **MEGA**, sans passer par votre appareil.",
            },
            {
              steps: [
                "Choisissez le service : sa fenêtre s'ouvre (la première fois, il vous demande votre accord).",
                "Sélectionnez une ou plusieurs vidéos.",
                "Votre navigateur les télécharge, puis les ajoute comme des fichiers de l'appareil. **Annuler** arrête le téléchargement.",
              ],
            },
            {
              list: [
                "**MEGA** : collez le lien de partage du fichier, clé comprise (après « # »), dans le cadre de saisie de l'accueil : l'import démarre aussitôt (ou avec la flèche, ou [[Entrée]]). Coller le lien n'importe où sur la page ([[Ctrl]] + [[V]]) fonctionne aussi. Les liens de dossier ne sont pas pris en charge.",
                "Accès limité : Google Drive et Dropbox ne donnent accès qu'aux vidéos choisies. La vidéo va directement du service à votre navigateur, sans passer par nos serveurs.",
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
              p: "La vidéo elle-même reste sur votre appareil : si le navigateur n'y a plus accès, il vous demande simplement de la sélectionner à nouveau. Le montage est retrouvé tel quel.",
            },
            { tip: "Renommer un projet : survolez-le et cliquez sur le crayon, ou sélectionnez-le au clavier et appuyez sur [[F2]]." },
          ],
        },
      ],
    },
    {
      id: "preferences",
      title: "Préférences de montage",
      intro: "Le bouton Préférences, à côté du + de l'accueil, règle à l'avance comment vos prochaines vidéos seront montées.",
      articles: [
        {
          id: "onglets",
          title: "Les cinq onglets",
          blocks: [
            {
              list: [
                "**Cadrage** : les huit styles de cadrage, avec un style préféré (favorisé quand il convient) et des styles exclus (jamais utilisés). Plein écran et Image entière ne peuvent pas être exclus tous les deux.",
                "**IA** : durée des clips (automatique 15 à 45 s, courts, longs ou très longs jusqu'à 90 s), rythme, formats favoris, ton de l'accroche, émojis, et **Noter selon vos résultats** (voir Performances).",
                "**Brand Kit** : votre identité visuelle sur les clips (voir ci-dessous).",
                "**Audio** : réduire les bruits parasites, retirer les silences et les hésitations (et leur intensité), harmoniser le volume.",
                "**Contenu** : style des sous-titres et couleur du karaoké, accroche affichée et sa durée, B-Roll automatiques (Pro, Ultra).",
              ],
            },
            {
              p: "Connecté, vos préférences sont gardées dans votre compte et vous suivent sur tous vos appareils. Elles valent pour les **prochaines vidéos** : un projet déjà ouvert garde ses réglages, et chaque clip reste modifiable dans le studio. Vous pouvez aussi changer les préférences d'une seule vidéo sans toucher aux autres.",
            },
          ],
        },
        {
          id: "brand-kit",
          title: "Brand Kit : votre identité sur les clips",
          blocks: [
            {
              p: "Une identité regroupe ce qui rend vos clips reconnaissables. Créez-la dans **Préférences › Brand Kit**, puis choisissez-la dans **Identité utilisée** : elle s'applique à toutes vos vidéos, ou à une seule.",
            },
            {
              list: [
                "**Logo** : image PNG, WebP ou JPEG (fond transparent conseillé), placée dans un coin, en petit, moyen ou grand, avec l'opacité de votre choix.",
                "**Couleurs** : la principale colore le bandeau de l'accroche et le mot prononcé du karaoké (une couleur choisie pour un clip reste prioritaire).",
                "**Police** : huit polices fournies avec le site, pour les sous-titres, l'accroche et le filigrane.",
                "**Filigrane** : un texte fixe en bas du clip (« @votrechaine »). Facultatif : Clips Studio n'ajoute jamais le sien.",
                "**Cartons** d'introduction et de conclusion : votre logo et un texte sur la couleur principale, de 1 à 2 s, ajoutés à l'export seulement, sans son. Désactivés par défaut.",
              ],
            },
            {
              tip: "Une introduction retarde l'accroche : beaucoup de gens font défiler dès la première seconde. Préférez un carton de conclusion.",
            },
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
                "Les sons sont reconnus dans votre navigateur (rires, applaudissements, acclamations, cris, musique, bruits de jeu…) : un rire suivi d'une réaction ou des acclamations renforcent un passage ; un bruit de jeu isolé, non. Le son n'est pas envoyé pour cela.",
                "Sur les passages retenus, quelques images sont regardées dans votre navigateur : un sourire, un rire, une expression de surprise ou un mouvement soudain renforcent un passage déjà intéressant, mais ne suffisent jamais à en faire un clip. Ce sont des indices visibles, pas des émotions certaines ; personne n'est identifié et aucune image n'est envoyée ni gardée.",
                "L'IA lit toute la transcription, choisit les meilleurs passages et rédige une accroche fidèle à ce qui est dit.",
              ],
            },
            {
              p: "Chaque clip dure entre **15 et 45 secondes** par défaut ; **Préférences › IA › Durée des clips** propose aussi des clips courts (15 à 30 s), longs (30 à 45 s) ou très longs (45 à 90 s). Une vidéo sans parole reste possible : les passages sont alors choisis d'après le son (intensité et réactions reconnues), sans accroche ni sous-titres.",
            },
            {
              p: "La pertinence passe avant la quantité : l'IA parcourt toute la vidéo, écarte les doublons, puis les passages trop faibles face au meilleur sont retirés (au-delà des 3 premiers). Vous obtenez jusqu'à 3 clips par vidéo avec l'offre Gratuite, jusqu'à 10 avec Pro et Ultra. Dès 4 clips, la page les classe par note, avec l'aperçu du clip choisi.",
            },
            {
              p: "Vos **Préférences › IA** orientent le choix : rythme (posé ou dynamique), formats favoris (histoire, débat, révélation, humour…), ton de l'accroche et émojis. Après un changement, **Relancer avec mes préférences** apparaît sur les résultats d'une vidéo déjà analysée.",
            },
            {
              tip: "Les résultats sont gardés dans ce navigateur : rouvrir la même vidéo plus tard ne consomme pas de nouvelles minutes d'IA.",
            },
          ],
        },
        {
          id: "analyse-visuelle",
          title: "Analyse approfondie (Pro et Ultra)",
          blocks: [
            {
              p: "Avec les offres **Pro** et **Ultra**, l'IA peut aussi regarder ce qui se passe à l'image pour mieux choisir et classer les clips : une action (un but marqué sans être commenté, une victoire, une chute), un changement de scène, la réaction d'une personne ou du public, un objet montré, un texte important affiché à l'écran, et le lien entre ce qui est dit et ce qui est montré.",
            },
            {
              steps: [
                "Le moteur habituel (parole, son, réactions) choisit d'abord les passages candidats.",
                "Pour les meilleurs d'entre eux seulement (8 à 24 selon l'offre), quelques images sont extraites dans votre navigateur, réduites et compressées.",
                "Ces images, avec le texte dit dans ces passages, sont envoyées à Google Gemini, qui décrit ce qui s'y voit. **La vidéo, le son et le nom du fichier ne sont jamais envoyés.** Clips Studio ne garde ni les images ni leur description sur ses serveurs.",
                "Ce qui est vu enrichit la sélection et la note (quelques points au plus) : l'image renforce un passage déjà intéressant, elle ne le remplace pas, et une image spectaculaire sans intérêt pour le récit ne fait pas gagner de points.",
              ],
            },
            {
              p: "L'analyse approfondie ne démarre qu'avec votre accord : activez-la dans le menu **Réflexion** du cadre de saisie (ou à la question posée une fois sur l'accueil). Elle utilise le modèle choisi dans ce menu. Une analyse approfondie est décomptée par vidéo analysée ; rouvrir la même vidéo ou relancer l'analyse avec une autre consigne réutilise ce qui a déjà été vu, sans nouvel envoi. Si elle échoue, les clips sont choisis comme d'habitude et un message l'indique.",
            },
            {
              tip: "Les personnes ne sont jamais identifiées : l'IA décrit seulement des actions et des expressions (« sourit », « lève les bras »).",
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
          title: "Exporter, partager ou modifier",
          blocks: [
            {
              list: [
                "Cliquez sur l'aperçu pour le lire : il montre le clip tel qu'il sera exporté (montage, accroche, sous-titres, silences retirés).",
                "**Exporter** : le clip est créé puis téléchargé. **Tout exporter** les enchaîne un par un.",
                "**Partager** : copiez le texte de publication, puis envoyez la vidéo à TikTok, Instagram, YouTube ou une messagerie depuis votre téléphone (voir **Exporter › Partager depuis un téléphone**).",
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
              p: "Le montage intelligent travaille en deux étapes. **1. Découpage** : le clip est découpé en **plans** (chaque changement de prise de vue : coupure franche, fondu, fondu enchaîné…), pile sur la bonne image, puis les plans sont regroupés en **scènes** (une même séquence : même lieu, même décor, mêmes personnes). Un mouvement de caméra, quelqu'un qui bouge, un zoom ou un changement de lumière ne créent pas de plan. **2. Cadrage de chaque plan** : chaque plan est examiné seul et reçoit la composition adaptée à ce qu'il montre :",
            },
            {
              list: [
                "**Plein écran** : remplit tout l'écran vertical, cadré sur le sujet.",
                "**Image entière** : toute l'image, à pleine largeur, sur un fond flouté.",
                "**Carré flouté** : une zone carrée nette, centrée sur l'action, sur un fond flouté.",
                "**Deux, Trois ou Quatre personnes** : une case par personne, seulement quand le plan montre exactement ce nombre de personnes. Quand plusieurs personnes sont à l'image, celle qui parle est repérée (sa bouche bouge pendant que la voix est entendue) : en Trois personnes, elle passe dans la case du haut ; en plein écran, le cadre la suit.",
                "**Partage d'écran** : la webcam en haut, l'écran en bas (tutoriels, présentations).",
                "**Jeu vidéo** : la webcam en haut sur un tiers de l'écran, le jeu en bas (lives).",
                "Les styles que l'IA peut utiliser se règlent dans **Préférences › Cadrage** : un style exclu n'est jamais choisi ; le style préféré est favorisé quand il convient au plan.",
              ],
            },
            {
              p: "La timeline montre le clip tel qu'il sera exporté, avec une piste par élément : accroche, sous-titres, B-Roll, plans et son. Cliquer une piste y place la lecture et ouvre son onglet à droite (**Réglages**, **Son**, **Légende**, **Texte**, **B-Roll** ; touches [[1]] à [[5]]). **−** et **+** (ou [[Ctrl]] + molette) zooment la timeline ; [[?]] affiche la liste des raccourcis. Sur la piste des plans, chaque plan est un bloc avec sa miniature et un écart plus large sépare les scènes. Cliquez un plan (ou lisez le clip) pour l'ouvrir dans **Réglages** : les huit cadrages sont montrés sur sa propre image, il suffit de choisir. Un cadrage impossible reste visible, grisé, avec sa raison (« Aucune webcam repérée », « 2 personnes repérées dans ce plan (il en faut 4) »). Le bouton « … pour toute la scène » donne ce cadrage à tous les plans de la scène. Des corrections qui s'annulent (une image à droite puis une à gauche) ramènent le découpage automatique : rien n'est compté comme modifié. Il n'y a pas de transition : le cadrage change net, pile au changement de plan.",
            },
            {
              p: "**Corriger le découpage** : sous un plan ouvert, **Corriger la coupure** permet de la déplacer d'une image (**‹ 1 image**, **1 image ›**), de la retirer (le plan rejoint le précédent) ou de réunir deux scènes. Une vignette marquée d'un point jaune est une coupure incertaine, « à vérifier ». Vos corrections sont gardées : une **Nouvelle analyse** refait tout le découpage et demande d'abord votre accord avant de les remplacer. **Rétablir** revient au découpage automatique.",
            },
            {
              p: "**Découpage** : **Moins de plans** ne garde que les changements évidents, **Équilibré** (conseillé) tous les changements de plan nets, **Plus de plans** aussi les changements discrets (au risque de quelques coupures en trop).",
            },
          ],
        },
        {
          id: "silences",
          title: "Silences et hésitations",
          blocks: [
            {
              p: "Le son de chaque clip est écouté dans votre navigateur : les pauses trop longues sont raccourcies (pas supprimées) et les « euh » retirés, sans jamais couper un mot ni une respiration. Ce qui reste d'une pause dépend de sa place (entre deux mots, après une virgule, entre deux phrases) et du rythme de la personne : quelqu'un qui parle lentement garde son rythme. Le résumé indique la durée gagnée. L'interrupteur permet de garder toutes les pauses.",
            },
            {
              list: [
                "**Intensité** : légère (seules les très longues pauses), équilibrée (naturel avant tout, par défaut), intensive (rythme plus serré).",
                "**Hésitations** : les garder, retirer les évidentes (« euh », « je je »), ou toutes (aussi « hum », « bah » d'hésitation, mots commencés puis repris). Un « hum » de réponse ou un « bah oui » voulu restent toujours.",
                "**Respirations** et **pauses expressives** (phrase en suspens, silence avant une chute) : gardées par défaut.",
                "**Prises ratées** : une phrase recommencée (« Bonjour, aujourd'hui nous allons… Bonjour, aujourd'hui je vais »), une erreur de diction corrigée aussitôt ou des mots répétés sans le vouloir sont repérés. Une répétition voulue (« très très », « On ne lâche rien. On ne lâche rien ! ») n'est jamais retirée. Les cas certains sont coupés, les autres marqués « à vérifier » : chacun est listé sous le titre, **Garder** ou **Couper** change d'avis, et toucher le texte fait écouter le passage.",
                "Dans le doute, le son d'origine est gardé : mieux vaut une pause un peu longue qu'un mot abîmé. Chaque raccord est vérifié puis fondu (ni clic, ni trou dans le bruit de fond), et l'image reste synchronisée avec le son.",
                "L'intensité de départ se change dans **Préférences › Audio** ; tout le reste se règle clip par clip (onglet **Son** du studio).",
              ],
            },
          ],
        },
        {
          id: "b-roll",
          title: "B-Roll automatiques (Pro, Ultra)",
          blocks: [
            {
              p: "Des vidéos d'illustration réelles et libres de droits (Pixabay, jamais de vidéo générée par IA) s'affichent quelques secondes à la place de l'image, sur les passages qui gagnent à être montrés : un objet, un lieu, une action dont on parle. Idéal pour les podcasts, interviews audio, narrations et commentaires sans montage face caméra. Rien n'est ajouté quand l'image n'apporterait rien.",
            },
            {
              list: [
                "**Activer** : bouton **Préférences**, à côté du bouton **+** sur l'accueil, onglet **Contenu**, avant d'importer. Elle est désactivée au départ. Pour un clip créé sans l'option : **Ajouter des B-Roll** dans le studio.",
                "Le studio montre chaque B-Roll dans l'aperçu, avec l'accroche et les sous-titres par-dessus ; le son reste celui du clip. Le panneau **B-Roll** les liste : toucher la vignette fait aller au passage, **Plus tôt / Plus tard** le déplacent, **− / +** changent sa durée, **Changer** propose d'autres vidéos, **×** le retire.",
                "À l'export, les vidéos sont téléchargées en haute qualité directement depuis Pixabay, puis intégrées au clip. Si l'une d'elles ne peut pas être téléchargée, le passage est exporté sans illustration et un message l'indique.",
                "Seul le texte des clips est relu par l'IA pour choisir les passages et les mots-clés ; votre vidéo ne quitte pas votre appareil.",
              ],
            },
          ],
        },
        {
          id: "volume",
          title: "Volume harmonisé",
          blocks: [
            {
              p: "Chaque clip est amené au même volume, environ -14 LUFS (le niveau de TikTok, Reels et Shorts) : plus de clip trop faible, plus de passage qui fait sursauter. Le calcul se fait dans votre navigateur, pendant l'écoute des silences : rien n'est envoyé. Le gain appliqué s'affiche à côté du titre (par exemple « +4,1 dB ») ; l'aperçu du studio le fait entendre, et l'interrupteur permet de comparer avec le son d'origine.",
            },
            {
              list: [
                "Seule la **voix** est mesurée : les pauses, respirations et bruits ne faussent pas le calcul.",
                "Un **même gain** pour tout le clip : les nuances (chuchotement, rire, emphase, respirations) gardent leur place. Seul un passage nettement plus fort ou plus faible que le reste est un peu rapproché, en douceur.",
                "Les **crêtes** sont retenues juste sous le maximum (-1 dBTP) par un limiteur qui anticipe : ni saturation, ni distorsion.",
                "**Bruit de fond** : le gain est réduit s'il le rendrait gênant. Un clip **presque muet** est laissé tel quel.",
                "Activé par défaut ; à couper dans **Préférences › Audio** pour les nouveaux clips, ou clip par clip dans l'onglet **Son** du studio.",
              ],
            },
          ],
        },
        {
          id: "accroche",
          title: "L'accroche",
          blocks: [
            {
              list: [
                "Dans l'onglet **Texte** du studio, modifiez le texte librement, ou choisissez l'une des **accroches proposées par l'IA**.",
                "Durée d'affichage : **tout le clip**, ou le nombre de secondes de votre choix (de 0,5 à 120 s ; 3 s proposées). Pour les prochaines vidéos : **Préférences › Contenu › Accroche**, où vous pouvez aussi ne pas l'afficher du tout.",
                "Le ton de l'accroche (curiosité, information, humour, émotion, percutant) et les émojis se choisissent dans **Préférences › IA**. Le texte reste toujours fidèle à ce qui est dit.",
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
                "Dans l'onglet **Légende** du studio : style **Classique**, **Karaoké** (le mot prononcé s'allume, dans la couleur de votre choix : **Couleur du mot prononcé**), **Viral** (en majuscules, les mots apparaissent un à un ; jusqu'à deux mots par ligne s'allument en couleur néon selon leur sens — rouge pour le négatif, vert pour le positif, jaune pour les chiffres et les mots forts —, avec un émoji au-dessus des mots importants) ou **Aucun**. Karaoké et Viral : toutes les offres. Le style des prochaines vidéos se choisit dans **Préférences › Contenu**.",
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
              p: "Sous l'aperçu, le panneau **Moments forts** reprend tous les passages proposés, en liste. **Sélectionner** ouvre un autre clip dans le studio ; **Exporter** l'exporte directement. Une ligne se déplie pour le détail : format, raison du choix, accroche, détail de la note.",
            },
          ],
        },
        {
          id: "recherche",
          title: "Rechercher dans la vidéo",
          blocks: [
            {
              p: "Retrouvez n'importe quel passage d'une vidéo déjà analysée en tapant un mot, une expression ou une phrase prononcés. Le bouton **Rechercher** l'ouvre, en haut du studio et de la page Clips détectés.",
            },
            {
              list: [
                "Les accents, les majuscules et la ponctuation sont ignorés : « deja » trouve « déjà ».",
                "Chaque passage trouvé affiche son extrait, son heure de début et, si elle est connue, sa fin (heures de la vidéo d'origine). S'il fait partie d'un clip, sa position dans le clip monté est indiquée, ou la mention « retiré au montage » s'il tombe dans un silence ou une hésitation retirés.",
                "**Retrouver** lit le clip ouvert à partir de ce passage, ou ouvre un petit aperçu s'il est ailleurs dans la vidéo. Les flèches [[↑]] [[↓]] et [[Entrée]] marchent depuis le champ de recherche.",
                "**Ouvrir le clip** ouvre le clip qui contient le passage, placé dessus. **Créer un clip** en crée un nouveau (à la durée de vos préférences, 15 à 45 s par défaut, à partir du début de la phrase) sans chevaucher les autres.",
              ],
            },
            {
              tip: "La recherche par **Mots-clés** utilise la transcription déjà gardée dans ce navigateur : gratuite, sans minute d'IA consommée, et elle marche même hors ligne.",
            },
          ],
        },
        {
          id: "recherche-ia",
          title: "Recherche IA : décrire le passage avec vos mots",
          blocks: [
            {
              p: "Dans le même panneau, choisissez **Recherche IA** pour décrire ce que vous cherchez en langage courant : « le moment où je parle du prix », « quand tout le monde rigole », « l'explication du fonctionnement du logiciel ». L'IA comprend le sens de la demande et retrouve l'idée même si la vidéo la dit avec d'autres mots.",
            },
            {
              list: [
                "La recherche ne part qu'au clic sur **Rechercher avec l'IA** (ou [[Entrée]]) : rien n'est envoyé pendant que vous tapez. Seul le texte de la transcription est envoyé, jamais la vidéo ni le son.",
                "Chaque recherche envoyée compte pour **1 recherche IA**, même sans résultat : 20 par mois avec l'offre Gratuite, 150 avec Pro, 300 avec Ultra, remises à zéro le 1er du mois. Ce qu'il vous reste est affiché sous le bouton.",
                "La même demande sur la même vidéo est resservie depuis ce navigateur, sans rien décompter : le bouton devient **Afficher le résultat déjà obtenu**.",
                "Les passages affichés sont ceux de la transcription (texte et heures réels) ; l'IA indique seulement lesquels correspondent, avec une courte explication et la mention **Correspond** ou **Idée proche**. Les rires et applaudissements repérés dans le son sont pris en compte.",
                "La transcription n'indique pas qui parle : quand votre demande vise une personne (« je », « l'invité »), un avertissement vous invite à vérifier en écoutant.",
                "**Retrouver**, **Ouvrir le clip** et **Créer un clip** marchent comme pour la recherche par mots-clés.",
              ],
            },
            {
              tip: "Si aucun passage ne correspond, l'IA le dit plutôt que d'en inventer un : essayez une autre formulation, ou la recherche par mots-clés (gratuite).",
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
                "**Sous-titres (.srt)** (onglet **Exportation**, ou lien sur la carte du clip dans les Résultats) : les sous-titres seuls, tels qu'affichés dans le clip (texte corrigé, silences retirés), minutés comme la vidéo montée. Le fichier porte le même nom que la vidéo : la plupart des lecteurs le chargent seuls, et il s'importe dans les logiciels de montage.",
                "**Image de couverture** (onglet **Exportation**) : un JPEG 1080 × 1920 du moment le plus expressif du clip, avec l'accroche et le logo du Brand Kit. À choisir comme couverture en publiant sur Reels ou TikTok.",
              ],
            },
          ],
        },
        {
          id: "qualite",
          title: "Améliorer la qualité de l'image",
          blocks: [
            {
              p: "Une vidéo recadrée en 9:16 est presque toujours agrandie : une source 1080p l'est d'environ ×1,8, une source 720p d'environ ×2,7. Dans l'onglet **Exportation**, l'interrupteur **Améliorer la qualité** (désactivé par défaut) analyse la vidéo et choisit seul le traitement :",
            },
            {
              list: [
                "**Rien**, si la vidéo a déjà assez de pixels pour ce cadrage.",
                "**Netteté HD** : agrandissement soigné et netteté adaptative, instantané, pour tous les comptes.",
                "**Super-résolution IA** (offres Pro et Ultra) : les détails sont reconstruits par une IA, puis mêlés à l'image d'origine pour rester fidèles. Le traitement prend du temps (estimé avant l'export) et se fait sur la carte graphique de votre appareil : la vidéo n'est envoyée nulle part.",
              ],
            },
            {
              p: "Les zones immobiles sont stabilisées d'une image à l'autre (pas de scintillement). L'accroche et les sous-titres sont dessinés après, toujours nets. **Réglages › Comparer avant / après** montre l'effet sur une image du clip, au pixel près.",
            },
            {
              tip: "Si la carte graphique n'est pas disponible ou s'arrête pendant l'export, le clip est exporté normalement, sans amélioration : vous ne perdez jamais votre clip.",
            },
          ],
        },
        {
          id: "voix",
          title: "Améliorer la voix",
          blocks: [
            {
              p: "Dans l'onglet **Son** du studio, l'interrupteur **Améliorer la voix** (désactivé par défaut ; à activer pour toutes vos nouvelles vidéos dans **Préférences › Audio › Réduire les bruits parasites**) baisse les bruits autour de la voix : ventilation, souffle du micro, vent, ronflement électrique, fond constant, petits parasites. Tout se fait dans votre navigateur : la vidéo n'est envoyée nulle part, et rien n'est à installer ni à payer.",
            },
            {
              list: [
                "Le son du clip est d'abord **analysé** : le panneau dit ce qu'il a entendu et de combien le bruit baisse entre les mots.",
                "Le traitement est **volontairement prudent** : le bruit est baissé de 8 dB (Légère) ou 13 dB (Normale) au plus, jamais effacé. Il reste un fond naturel : pas de « vide » entre les mots, pas de voix métallique.",
                "La **voix** passe telle quelle : consonnes (s, f, t…), fins de phrases, respirations et intonation sont préservées. Une voix déjà propre n'est presque pas touchée.",
                "**Vent** et souffle dans le micro : seuls les graves sont baissés, et seulement pendant la bouffée.",
                "**Réglages › Écouter avant / après** : les deux sons sont joués ensemble, passez de l'un à l'autre pendant la lecture (la voix est au même volume dans les deux). Le lecteur du studio, lui, joue le son d'origine.",
                "Avec le **volume harmonisé**, le volume est réglé sur le son débruité : le bruit ayant baissé, un clip bruyant peut être un peu plus fort sans devenir gênant.",
              ],
            },
            {
              tip: "Le traitement est calculé une seule fois puis réutilisé (écoute et export) : il n'est jamais appliqué deux fois. S'il échoue, le clip est exporté avec le son d'origine.",
            },
          ],
        },
        {
          id: "partager",
          title: "Partager depuis un téléphone",
          blocks: [
            {
              p: "Sur la carte d'un clip, **Partager** évite de télécharger le fichier puis de le chercher dans une autre application :",
            },
            {
              steps: [
                "**Copier le texte de publication** (choisissez TikTok, Reels ou Shorts) : vous le collerez dans l'application au moment de publier.",
                "**Préparer la vidéo** : elle est fabriquée sur votre téléphone, sans être téléchargée.",
                "**Partager la vidéo** : le menu de partage du téléphone s'ouvre ; choisissez TikTok, Instagram, YouTube, une messagerie… Sur iPhone, **Enregistrer la vidéo** la range dans Photos.",
              ],
            },
            {
              p: "La publication se termine toujours dans l'application choisie : Clips Studio ne publie rien et ne se connecte à aucun de vos comptes. La vidéo va directement du navigateur à l'application, sans passer par nos serveurs.",
            },
            {
              tip: "Le partage d'une vidéo demande un navigateur récent (Safari sur iPhone, Chrome ou Samsung Internet sur Android) et une adresse en https. Ailleurs (Firefox sur ordinateur, page ouverte depuis Instagram ou TikTok…), **Télécharger la vidéo** prend le relais, avec l'endroit où trouver le fichier.",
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
                "Envie de faire autre chose pendant ce temps ? Activez la notification de fin d'export dans **Paramètres › Général**.",
              ],
            },
          ],
        },
      ],
    },
    {
      id: "performances",
      title: "Performances",
      intro: "Ajoutez les vues de vos clips publiés pour voir lesquels marchent le mieux.",
      articles: [
        {
          id: "saisir",
          title: "Ajouter les résultats d'un clip",
          blocks: [
            {
              steps: [
                "Ouvrez **Performances** dans la barre latérale.",
                "Choisissez la plateforme, puis cliquez sur **Ajouter** à côté du clip dans **À remplir**.",
                "Recopiez les vues et la date de publication. Les autres chiffres sont facultatifs.",
              ],
            },
            {
              tip: "Relevez vos chiffres **7 jours** après la publication pour tous vos clips : les vues d'un clip récent changent encore beaucoup.",
            },
            {
              p: "Aucune connexion à TikTok, Instagram ou YouTube n'est demandée. Seuls ces chiffres, les dates et la note du clip sont gardés, sur votre compte.",
            },
          ],
        },
        {
          id: "comprendre",
          title: "Lire le classement",
          blocks: [
            {
              p: "Vos clips sont classés du plus vu au moins vu. **vs d'habitude** compare les vues d'un clip à celles de vos autres clips sur la même plateforme : ×2 veut dire deux fois plus que d'habitude. Cliquez sur un clip pour modifier ou supprimer ses chiffres.",
            },
            {
              p: "Sous le classement, une phrase dit si les clips les mieux notés font plus de vues. Elle apparaît à partir de 8 clips publiés depuis au moins 3 jours.",
            },
            {
              p: "L'onglet **Étude** cherche quels critères de la note vont avec vos vues, à partir de 30 clips issus de 3 vidéos. Avec l'option **Noter selon vos résultats** (Préférences › IA, désactivée par défaut), vos prochaines analyses donnent plus de poids à ces critères, seulement si l'étude a vérifié que cela classe mieux vos clips.",
            },
          ],
        },
      ],
    },
    {
      id: "offres",
      title: "Compte, offres et minutes d'IA",
      intro: "Trois offres : Gratuit, Pro et Ultra. Toutes exportent en 1080p, sans filigrane.",
      articles: [
        {
          id: "credits",
          title: "Les minutes d'IA",
          blocks: [
            {
              p: "Chaque minute de vidéo transcrite par l'IA consomme une minute d'IA, et chaque vidéo analysée compte dans les vidéos du mois. Les deux compteurs reviennent à zéro le 1er de chaque mois. Votre consommation est affichée en bas de la barre latérale et dans **Paramètres › Offre et utilisation**.",
            },
            {
              p: "Rouvrir une vidéo déjà analysée ne coûte rien : la transcription et les moments forts sont gardés dans ce navigateur. Le montage et l'export se font sur votre appareil et ne consomment rien.",
            },
          ],
        },
        {
          id: "premium",
          title: "Gratuit, Pro et Ultra",
          blocks: [
            {
              list: [
                "**Gratuit** : 3 h 30 d'IA, 15 vidéos et 20 recherches IA par mois, vidéos jusqu'à 20 min, jusqu'à 3 clips par vidéo. Montage intelligent, sous-titres animés, Brand Kit, voix débruitée, netteté HD.",
                "**Pro** (12 €/mois, ou 120 €/an) : 10 h d'IA, 60 vidéos, 150 recherches IA et 60 analyses approfondies par mois, vidéos jusqu'à 1 h 30, jusqu'à 10 clips par vidéo, B-Roll automatiques, amélioration de la qualité par IA.",
                "**Ultra** (29 €/mois, ou 290 €/an) : 40 h d'IA, 120 vidéos, 300 recherches IA et 120 analyses approfondies par mois, vidéos jusqu'à 3 h, transcription haute précision et Réflexion **Supérieur** (modèle d'IA plus puissant), programme créateur.",
              ],
            },
            {
              p: "Toutes les offres exportent en 1080p, sans filigrane et sans limite de montage ni d'export. Pro et Ultra ne sont pas encore en vente : **Mettre à niveau le forfait**, dans le menu du profil, mène à la page des offres. Le paiement passera par Stripe : Clips Studio ne voit jamais votre numéro de carte.",
            },
          ],
        },
        {
          id: "programme-createur",
          title: "Programme créateur (Ultra)",
          blocks: [
            {
              p: "Abonné Ultra, vous pouvez créer votre code dans **Paramètres › Programme créateur** et le partager (le lien ouvre la page des offres avec votre code déjà saisi).",
            },
            {
              list: [
                "Un nouveau client qui utilise votre code obtient une réduction sur son abonnement Pro ou Ultra pendant ses premiers mois.",
                "Vous touchez une commission sur ce qu'il paie réellement, pendant ses premiers mois d'abonnement.",
                "Chaque commission est validée après un délai de sécurité, puis versée sur votre compte bancaire à partir d'un seuil minimum.",
              ],
            },
            {
              p: "Les taux, durées et seuils exacts sont affichés dans Paramètres › Programme créateur et dans les conditions du programme. Les gains dépendent des abonnements réellement payés : ils ne sont pas garantis. Le programme s'ouvrira en même temps que le paiement.",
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
      title: "Paramètres et profil",
      intro: "Cliquez sur votre profil, en bas de la barre latérale, puis sur Paramètres ou Profil.",
      articles: [
        {
          id: "general",
          title: "Ce que vous pouvez régler",
          blocks: [
            {
              list: [
                "**Langue** de l'interface : automatique (celle du navigateur), français ou anglais. Aussi accessible directement depuis le menu du profil.",
                "**Thème** : sombre, clair ou celui du système.",
                "**Accessibilité** : réduire les animations, renforcer le contraste.",
                "**Notification** à la fin d'un export.",
                "**Montage** : ouvre les **Préférences de montage** (voir **Préférences de montage**, plus haut).",
                "**Compte** : adresse e-mail, profil, se déconnecter (ou partout), supprimer le compte.",
                "**Offre et utilisation** : votre offre, vos compteurs du mois, leur date de remise à zéro et ce que l'offre comprend.",
                "**Données et confidentialité** : effacer les transcriptions et analyses gardées ici, réinitialiser les préférences.",
                "**Programme créateur** (Ultra) : votre code et vos commissions.",
                "Le champ **Rechercher** trouve n'importe quel réglage et permet de le changer sur place.",
              ],
            },
            { tip: "Les préférences de montage et le Brand Kit suivent votre compte, sur tous vos appareils. L'affichage (langue, thème, animations, contraste) reste propre à chaque appareil." },
          ],
        },
        {
          id: "profil",
          title: "Votre profil",
          blocks: [
            {
              list: [
                "Menu du profil › **Profil** : pseudo, nom affiché, biographie, couleur et photo, tous facultatifs sauf le pseudo.",
                "**Statistiques** : vidéos analysées, moments forts repérés, durée de vidéo analysée, temps gagné (estimation prudente), clips exportés, et votre parcours (série de jours, record, mois le plus productif…).",
                "**Distinctions** : dix étapes à débloquer (première vidéo, 10 vidéos, 50 moments forts, une consigne donnée à l'IA…), qui font monter votre niveau, de Spectateur à Réalisateur.",
                "**Supprimer mon compte**, en bas de la page : profil, photo, historique, préférences, Brand Kit, consommation et performances sont effacés immédiatement et définitivement. Un abonnement actif doit d'abord être résilié.",
              ],
            },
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
      q: "Mes minutes d'IA (ou mes vidéos du mois) sont épuisées",
      a: "Elles reviennent le 1er du mois. En attendant, les vidéos déjà analysées restent disponibles, et vous pouvez toujours monter et exporter leurs clips.",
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
                "**Import** a video from the home page (file, folder or drag and drop), then click the send arrow (or [[Enter]]).",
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
      intro: "In the middle of the home page, the input box takes your videos and, if you like, a request for the AI.",
      articles: [
        {
          id: "ajouter",
          title: "Adding videos",
          blocks: [
            {
              list: [
                "The **+** button, at the bottom left of the box, offers **Video files**, **Folder** (Chrome and Edge) and **From a cloud drive** (see below). You can also **drag and drop** one or more files (or a whole folder) into the box, or paste a file ([[Ctrl]] + [[V]]).",
                "Added videos show at the top of the box; **×** removes one.",
                "Up to 20 videos per analysis. Recommended formats: **MP4**, **MOV** or **WebM**.",
                "Type what you want to find in the box (optional: “the funniest moments”…), then click the **arrow** or press [[Enter]] to start the analysis ([[Shift]] + [[Enter]] adds a new line). [[/]] puts the cursor in the box from anywhere on the home page.",
                "Left of the arrow, **Reasoning** picks the AI model for the analysis: **Auto** (the best one in your plan, by default), **Standard** or **Superior** (finer, Ultra plan). The same menu turns on **Deep analysis** (Pro, Ultra; see **Detected clips**).",
                "The **microphone** dictates the request instead of typing it (Chrome, Edge, Safari): one click starts dictation, another stops it. The browser asks for microphone access the first time.",
              ],
            },
          ],
        },
        {
          id: "drive",
          title: "Importing from a cloud drive",
          blocks: [
            {
              p: "**+** › **From a cloud drive** (hover over it or click it) imports a video stored on **Google Drive**, **Dropbox** or **MEGA**, without going through your device.",
            },
            {
              steps: [
                "Choose the service: its window opens (the first time, it asks for your permission).",
                "Select one or more videos.",
                "Your browser downloads them, then adds them like files from your device. **Cancel** stops the download.",
              ],
            },
            {
              list: [
                "**MEGA**: paste the file's share link, including the key (after “#”), into the home page input box: the import starts right away (or with the arrow, or [[Enter]]). Pasting the link anywhere on the page ([[Ctrl]] + [[V]]) works too. Folder links aren't supported.",
                "Limited access: Google Drive and Dropbox only share the videos you choose. The video goes straight from the service to your browser, never through our servers.",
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
              p: "The video itself stays on your device: if the browser no longer has access to it, it simply asks you to select it again. Your edit comes back exactly as it was.",
            },
            { tip: "To rename a project, hover over it and click the pencil, or select it with the keyboard and press [[F2]]." },
          ],
        },
      ],
    },
    {
      id: "preferences",
      title: "Editing preferences",
      intro: "The Preferences button, next to the + on the home page, sets in advance how your next videos are edited.",
      articles: [
        {
          id: "onglets",
          title: "The five tabs",
          blocks: [
            {
              list: [
                "**Framing**: the eight framing styles, with a preferred style (favoured when it fits) and excluded styles (never used). Fill and Fit can't both be excluded.",
                "**AI**: clip length (automatic 15 to 45 s, short, long or very long up to 90 s), pace, favourite formats, hook tone, emojis, and **Score from your results** (see Performance).",
                "**Brand Kit**: your visual identity on clips (see below).",
                "**Audio**: reduce background noise, remove silences and filler words (and how strongly), even out the volume.",
                "**Content**: caption style and karaoke colour, whether the hook is shown and for how long, automatic B-roll (Pro, Ultra).",
              ],
            },
            {
              p: "Signed in, your preferences are kept in your account and follow you on every device. They apply to **your next videos**: a project that's already open keeps its settings, and every clip stays editable in the editor. You can also change the preferences of a single video without touching the others.",
            },
          ],
        },
        {
          id: "brand-kit",
          title: "Brand Kit: your identity on clips",
          blocks: [
            {
              p: "An identity gathers what makes your clips recognisable. Create it in **Preferences › Brand Kit**, then pick it under **Identity in use**: it applies to all your videos, or to just one.",
            },
            {
              list: [
                "**Logo**: a PNG, WebP or JPEG image (transparent background recommended), placed in a corner, small, medium or large, at the opacity you choose.",
                "**Colours**: the primary one colours the hook banner and the karaoke's spoken word (a colour chosen for a clip still wins).",
                "**Font**: eight fonts shipped with the site, for captions, the hook and the watermark.",
                "**Watermark**: a fixed text at the bottom of the clip (“@yourchannel”). Optional: Clips Studio never adds its own.",
                "Intro and outro **cards**: your logo and a text on the primary colour, 1 to 2 s, added on export only, without sound. Off by default.",
              ],
            },
            {
              tip: "An intro delays the hook: many people scroll away in the first second. An outro card is usually the better choice.",
            },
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
                "Sounds are recognized in your browser (laughter, applause, cheering, screams, music, game sounds…): laughter followed by a reaction or cheering strengthens a section; an isolated game sound doesn't. The sound isn't uploaded for this.",
                "On the shortlisted sections, a few frames are looked at in your browser: a smile, a laugh, a surprised expression or a sudden movement strengthens a section that's already interesting, but never makes a clip on its own. These are visible cues, not certain emotions; nobody is identified and no image is uploaded or kept.",
                "The AI reads the whole transcript, picks the best sections and writes a hook that stays true to what is said.",
              ],
            },
            {
              p: "Each clip lasts **15 to 45 seconds** by default; **Preferences › AI › Clip length** also offers short (15 to 30 s), long (30 to 45 s) or very long clips (45 to 90 s). Videos without speech work too: sections are then picked by sound (intensity and recognized reactions), without a hook or captions.",
            },
            {
              p: "Relevance comes before quantity: the AI scans the whole video and drops duplicates, then sections that are too weak next to the best one are removed (beyond the top 3). You get up to 3 clips per video on the Free plan, up to 10 on Pro and Ultra. From 4 clips on, the page ranks them by score, with a preview of the selected clip.",
            },
            {
              p: "Your **Preferences › AI** steer the choice: pace (calm or dynamic), favourite formats (storytelling, debate, reveal, humour…), hook tone and emojis. After a change, **Re-run with my preferences** appears on the results of an already analyzed video.",
            },
            {
              tip: "Results are kept in this browser: reopening the same video later doesn't use AI minutes again.",
            },
          ],
        },
        {
          id: "analyse-visuelle",
          title: "Deep analysis (Pro and Ultra)",
          blocks: [
            {
              p: "With the **Pro** and **Ultra** plans, the AI can also look at what happens on screen to pick and rank clips better: an action (a goal scored without commentary, a win, a fall), a scene change, a person's or the audience's reaction, an object being shown, important on-screen text, and how what is said relates to what is shown.",
            },
            {
              steps: [
                "The usual engine (speech, sound, reactions) first picks the candidate sections.",
                "For the best of them only (8 to 24 depending on the plan), a few images are extracted in your browser, downscaled and compressed.",
                "These images, with the text spoken in those sections, are sent to Google Gemini, which describes what can be seen. **The video, the audio and the file name are never sent.** Clips Studio keeps neither the images nor their description on its servers.",
                "What is seen enriches the selection and the score (a few points at most): the image reinforces a section that is already interesting, it doesn't replace it, and a spectacular image with no value for the story earns no points.",
              ],
            },
            {
              p: "Deep analysis only starts with your consent: turn it on in the **Reasoning** menu of the input box (or when asked once on the home page). It uses the model picked in that menu. One deep analysis is counted per analyzed video; reopening the same video or running the analysis again with another request reuses what has already been seen, with nothing sent again. If it fails, clips are picked as usual and a message says so.",
            },
            {
              tip: "People are never identified: the AI only describes actions and expressions (“smiles”, “raises their arms”).",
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
          title: "Export, share or edit",
          blocks: [
            {
              list: [
                "Click the preview to play it: it shows the clip exactly as it will be exported (edit, hook, captions, silences removed).",
                "**Export**: the clip is rendered, then downloaded. **Export all** exports them one after another.",
                "**Share**: copy the post text, then send the video to TikTok, Instagram, YouTube or a messaging app from your phone (see **Exporting › Sharing from a phone**).",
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
              p: "Smart editing works in two steps. **1. Splitting**: the clip is split into **shots** (every change of camera take: hard cut, fade, dissolve…), right on the correct frame, then shots are grouped into **scenes** (one sequence: same place, same set, same people). A camera move, someone moving, a zoom or a lighting change never creates a shot. **2. Framing each shot**: each shot is looked at on its own and gets the layout that suits what it shows:",
            },
            {
              list: [
                "**Fill**: fills the whole vertical screen, framed on the subject.",
                "**Fit**: the whole image, full width, on a blurred background.",
                "**Square**: a sharp square area, centred on the action, on a blurred background.",
                "**Split, Three or Four**: one box per person, only when the shot shows exactly that many people. When several people are on screen, the one speaking is detected (their mouth moves while the voice is heard): in Three, they move to the top box; in Fill, the frame follows them.",
                "**Screen Share**: webcam on top, screen below (tutorials, presentations).",
                "**Gameplay**: webcam on the top third, game below (live streams).",
                "The styles the AI may use are set in **Preferences › Framing**: an excluded style is never chosen; the preferred style is favoured when it suits the shot.",
              ],
            },
            {
              p: "The timeline shows the clip as it will be exported, with one track per element: hook, captions, B-roll, shots and sound. Clicking a track moves playback there and opens its tab on the right (**Settings**, **Sound**, **Captions**, **Text**, **B-roll**; keys [[1]] to [[5]]). **−** and **+** (or [[Ctrl]] + scroll wheel) zoom the timeline; [[?]] shows the list of shortcuts. On the shots track, each shot is a block with its thumbnail, and a wider gap separates scenes. Click a shot (or play the clip) to open it in **Settings**: all eight framings are shown on its own image, just pick one. An impossible framing stays visible, greyed out, with its reason (“No webcam detected”, “2 people detected in this shot (4 needed)”). The “… for the whole scene” button gives that framing to every shot of the scene. Fixes that cancel out (one frame right, then one frame left) bring back the automatic split: nothing counts as edited. There are no transitions: the framing switches at once, right on the shot change.",
            },
            {
              p: "**Fixing the split**: under an open shot, **Fix the cut** moves it by one frame (**‹ 1 frame**, **1 frame ›**), removes it (the shot joins the previous one) or joins two scenes. A thumbnail with a yellow dot is an uncertain cut, to check. Your fixes are kept: a **New analysis** redoes the whole split and asks before replacing them. **Restore** goes back to the automatic split.",
            },
            {
              p: "**Shots**: **Fewer shots** keeps only obvious changes, **Balanced** (recommended) every clear shot change, **More shots** subtle changes too (at the risk of a few extra cuts).",
            },
          ],
        },
        {
          id: "silences",
          title: "Silences and filler words",
          blocks: [
            {
              p: "Each clip's audio is listened to in your browser: overlong pauses are shortened (not removed) and “um”s are taken out, without ever cutting a word or a breath. What remains of a pause depends on where it falls (between two words, after a comma, between two sentences) and on the speaker's own rhythm: someone who speaks slowly keeps their pace. The summary shows the time saved. The switch lets you keep every pause.",
            },
            {
              list: [
                "**Strength**: light (only very long pauses), balanced (natural first, the default), strong (tighter pace).",
                "**Filler words**: keep them, remove the obvious ones (“um”, “I I”), or all of them (also hesitant “hmm”s and words started then restarted). A “hmm” used as an answer always stays.",
                "**Breaths** and **expressive pauses** (trailing sentences, a beat before a punchline): kept by default.",
                "**Flubbed takes**: a restarted sentence (“Today we are going to… Today I'll show you”), a slip corrected right away or words repeated by accident are found. A deliberate repetition (“very very”, “We never give up. We never give up!”) is never removed. Clear cases are removed, the others are marked “to check”: each one is listed under the title, **Keep** or **Remove** changes your mind, and tapping the text plays the passage.",
                "When in doubt, the original audio is kept: a slightly long pause is better than a damaged word. Every join is checked and crossfaded (no click, no gap in the background noise), and the picture stays in sync with the sound.",
                "The starting strength is set in **Preferences › Audio**; everything else is adjusted clip by clip (**Sound** tab in the editor).",
              ],
            },
          ],
        },
        {
          id: "b-roll",
          title: "Automatic B-roll (Pro, Ultra)",
          blocks: [
            {
              p: "Real, royalty-free footage (Pixabay, never AI-generated video) replaces the image for a few seconds on the parts worth showing: an object, a place, an action being talked about. Best for podcasts, audio interviews, narration and commentary without on-camera editing. Nothing is added when the image would bring nothing.",
            },
            {
              list: [
                "**Turn it on**: the **Preferences** button, next to the **+** button on the home page, **Content** tab, before importing. It starts off. For a clip created without it: **Add B-roll** in the editor.",
                "The editor shows each B-roll in the preview, with the hook and captions on top; the sound stays the clip's. The **B-roll** panel lists them: tap the thumbnail to jump to the part, **Earlier / Later** move it, **− / +** change its length, **Change** offers other footage, **×** removes it.",
                "On export, the footage is downloaded in high quality straight from Pixabay, then built into the clip. If one can't be downloaded, that part is exported without footage and a message says so.",
                "Only the clips' text is read by the AI to choose the parts and keywords; your video never leaves your device.",
              ],
            },
          ],
        },
        {
          id: "volume",
          title: "Even volume",
          blocks: [
            {
              p: "Every clip is brought to the same volume, about -14 LUFS (the level of TikTok, Reels and Shorts): no more clips that are too quiet, no more passages that make you jump. It's computed in your browser while the silences are analysed: nothing is uploaded. The applied gain is shown next to the title (for example “+4.1 dB”); the editor preview lets you hear it, and the switch lets you compare with the original sound.",
            },
            {
              list: [
                "Only the **voice** is measured: pauses, breaths and noises don't skew the result.",
                "**One gain** for the whole clip: nuances (whispers, laughs, emphasis, breaths) keep their place. Only a passage that is clearly louder or quieter than the rest is gently brought closer.",
                "**Peaks** are held just below the maximum (-1 dBTP) by a look-ahead limiter: no clipping, no distortion.",
                "**Background noise**: the gain is reduced if it would make the noise bothersome. An **almost silent** clip is left as is.",
                "On by default; turn it off in **Preferences › Audio** for new clips, or clip by clip in the **Sound** tab of the editor.",
              ],
            },
          ],
        },
        {
          id: "accroche",
          title: "The hook",
          blocks: [
            {
              list: [
                "In the editor's **Text** tab, edit the text freely, or pick one of the **hooks suggested by the AI**.",
                "Display time: the **whole clip**, or any number of seconds (0.5 to 120 s; 3 s suggested). For future videos: **Preferences › Content › Hook**, where you can also hide it entirely.",
                "The hook's tone (curiosity, information, humour, emotion, punchy) and emojis are set in **Preferences › AI**. The text always stays true to what is said.",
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
                "In the editor's **Captions** tab: style **Classic**, **Karaoke** (the spoken word lights up, in the color of your choice: **Spoken word color**), **Viral** (in capitals, words pop in one by one; up to two words per line light up in neon colour by meaning — red for negative, green for positive, yellow for numbers and strong words —, with an emoji above key words) or **None**. Karaoke and Viral: every plan. The style for future videos is set in **Preferences › Content**.",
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
              p: "Below the preview, the **Highlights** panel lists every suggested section. **Select** opens another clip in the editor; **Export** exports it straight away. A row expands for the details: format, why it was picked, hook, score breakdown.",
            },
          ],
        },
        {
          id: "recherche",
          title: "Searching the video",
          blocks: [
            {
              p: "Find any passage of an analysed video by typing a word, phrase or sentence that is spoken in it. The **Search** button opens it, at the top of the editor and of the Detected clips page.",
            },
            {
              list: [
                "Accents, capitals and punctuation are ignored: “deja” finds “déjà”.",
                "Each passage found shows its excerpt, its start time and, when known, its end time (times of the original video). If it belongs to a clip, its position in the edited clip is shown, or “removed in the edit” when it falls in a removed silence or hesitation.",
                "**Go to passage** plays the open clip from that point, or opens a small preview when it is elsewhere in the video. [[↑]] [[↓]] and [[Enter]] work from the search field.",
                "**Open clip** opens the clip containing the passage, positioned on it. **Create a clip** makes a new one (at the length set in your preferences, 15 to 45 s by default, from the start of the sentence) without overlapping the others.",
              ],
            },
            {
              tip: "**Keywords** search uses the transcript already kept in this browser: free, no AI minutes used, and it works even offline.",
            },
          ],
        },
        {
          id: "recherche-ia",
          title: "AI search: describe the passage in your own words",
          blocks: [
            {
              p: "In the same panel, choose **AI search** to describe what you are looking for in everyday language: “the moment I talk about the price”, “when everyone laughs”, “the explanation of how the software works”. The AI understands the meaning of the request and finds the idea even when the video puts it in other words.",
            },
            {
              list: [
                "The search is only sent when you click **Search with AI** (or press [[Enter]]): nothing is sent while you type. Only the transcript text is sent, never the video or the sound.",
                "Each search sent counts as **1 AI search**, even with no result: 20 per month on the Free plan, 150 on Pro, 300 on Ultra, reset on the 1st of the month. What you have left is shown under the button.",
                "The same request on the same video is served again from this browser, without counting anything: the button becomes **Show the result already obtained**.",
                "The passages shown come from the transcript (real text and times); the AI only says which ones match, with a short explanation and a **Match** or **Related idea** label. Laughter and applause detected in the sound are taken into account.",
                "The transcript does not say who is speaking: when your request is about a person (“I”, “the guest”), a warning asks you to check by listening.",
                "**Go to passage**, **Open clip** and **Create a clip** work as in keyword search.",
              ],
            },
            {
              tip: "If no passage matches, the AI says so rather than making one up: try another wording, or keyword search (free).",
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
                "**Captions (.srt)** (**Export** tab, or the link on the clip's card in Results): the captions alone, as shown in the clip (edited text, silences removed), timed to the edited video. The file has the same name as the video, so most players load it automatically, and it imports into editing software.",
                "**Cover image** (**Export** tab): a 1080 × 1920 JPEG of the clip's most expressive moment, with the hook and your Brand Kit logo. Set it as the cover when posting on Reels or TikTok.",
              ],
            },
          ],
        },
        {
          id: "qualite",
          title: "Enhancing image quality",
          blocks: [
            {
              p: "A video cropped to 9:16 is almost always enlarged: about ×1.8 for a 1080p source, about ×2.7 for a 720p source. In the **Export** tab, the **Enhance quality** switch (off by default) analyses the video and picks the processing by itself:",
            },
            {
              list: [
                "**Nothing**, if the video already has enough pixels for this framing.",
                "**HD sharpening**: careful upscaling and adaptive sharpening, instant, for every account.",
                "**AI super-resolution** (Pro and Ultra plans): details are rebuilt by an AI, then blended with the original image to stay faithful. It takes time (estimated before export) and runs on your device's graphics card: the video is never uploaded.",
              ],
            },
            {
              p: "Still areas are stabilised from one frame to the next (no flicker). The hook and subtitles are drawn afterwards and stay sharp. **Settings › Compare before / after** shows the effect on one frame of the clip, pixel for pixel.",
            },
            {
              tip: "If the graphics card isn't available or stops during the export, the clip is exported normally, without enhancement: you never lose your clip.",
            },
          ],
        },
        {
          id: "voix",
          title: "Enhancing the voice",
          blocks: [
            {
              p: "In the studio's **Sound** tab, the **Enhance voice** switch (off by default; turn it on for all your new videos in **Preferences › Audio › Reduce background noise**) lowers the noise around the voice: fans, mic hiss, wind, electrical hum, constant background, small clicks. Everything happens in your browser: the video is never uploaded, and there is nothing to install or pay for.",
            },
            {
              list: [
                "The clip's audio is **analysed** first: the panel says what it heard and how much the noise drops between words.",
                "Processing is **deliberately gentle**: the noise is lowered by 8 dB (Light) or 13 dB (Normal) at most, never wiped out. A natural background remains: no “dead air” between words, no metallic voice.",
                "The **voice** goes through untouched: consonants (s, f, t…), sentence endings, breaths and intonation are preserved. An already clean voice is barely touched.",
                "**Wind** and breath on the mic: only the low frequencies are lowered, and only during the gust.",
                "**Settings › Listen before / after**: both sounds play together; switch between them while playing (the voice is at the same level in both). The studio player itself plays the original sound.",
                "With **volume levelling**, the volume is set on the denoised sound: with less noise, a noisy clip can be a little louder without the noise becoming distracting.",
              ],
            },
            {
              tip: "Processing is computed once and reused (listening and export): it is never applied twice. If it fails, the clip is exported with its original sound.",
            },
          ],
        },
        {
          id: "partager",
          title: "Sharing from a phone",
          blocks: [
            {
              p: "On a clip's card, **Share** saves you downloading the file and then hunting for it in another app:",
            },
            {
              steps: [
                "**Copy the post text** (pick TikTok, Reels or Shorts): you'll paste it into the app when you post.",
                "**Prepare the video**: it's made on your phone, without being downloaded.",
                "**Share video**: your phone's share menu opens; pick TikTok, Instagram, YouTube, a messaging app… On iPhone, **Save Video** puts it in Photos.",
              ],
            },
            {
              p: "Posting is always finished in the app you pick: Clips Studio posts nothing and never signs in to your accounts. The video goes straight from the browser to the app, without going through our servers.",
            },
            {
              tip: "Sharing a video needs a recent browser (Safari on iPhone, Chrome or Samsung Internet on Android) and an https address. Elsewhere (Firefox on a computer, a page opened from Instagram or TikTok…), **Download video** takes over, and tells you where to find the file.",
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
                "Want to do something else meanwhile? Turn on the export notification in **Settings › General**.",
              ],
            },
          ],
        },
      ],
    },
    {
      id: "performances",
      title: "Performance",
      intro: "Add your posted clips' views to see which ones work best.",
      articles: [
        {
          id: "saisir",
          title: "Adding a clip's results",
          blocks: [
            {
              steps: [
                "Open **Performance** in the sidebar.",
                "Pick the platform, then click **Add** next to the clip in **To fill in**.",
                "Copy the views and the posting date. The other numbers are optional.",
              ],
            },
            {
              tip: "Read your numbers **7 days** after posting for all your clips: a recent clip's views still change a lot.",
            },
            {
              p: "No TikTok, Instagram or YouTube connection is needed. Only these numbers, the dates and the clip's score are kept, on your account.",
            },
          ],
        },
        {
          id: "comprendre",
          title: "Reading the ranking",
          blocks: [
            {
              p: "Your clips are ranked from most to least viewed. **vs usual** compares a clip's views with your other clips on the same platform: ×2 means twice as many as usual. Click a clip to edit or delete its numbers.",
            },
            {
              p: "Below the ranking, one sentence says whether your higher-scored clips get more views. It shows up from 8 clips posted at least 3 days ago.",
            },
            {
              p: "The **Study** tab looks for the score criteria that go with your views, from 30 clips across 3 videos. With **Score from your results** on (Preferences › AI, off by default), your next analyses give those criteria more weight, only if the study checked that it ranks your clips better.",
            },
          ],
        },
      ],
    },
    {
      id: "offres",
      title: "Account, plans and AI minutes",
      intro: "Three plans: Free, Pro and Ultra. All export in 1080p, watermark-free.",
      articles: [
        {
          id: "credits",
          title: "AI minutes",
          blocks: [
            {
              p: "Each minute of video transcribed by the AI uses one AI minute, and each analysed video counts towards the month's videos. Both counters reset on the 1st of every month. Your usage is shown at the bottom of the sidebar and in **Settings › Plan and usage**.",
            },
            {
              p: "Reopening a video that was already analysed is free: the transcript and highlights are kept in this browser. Editing and export run on your device and use nothing.",
            },
          ],
        },
        {
          id: "premium",
          title: "Free, Pro and Ultra",
          blocks: [
            {
              list: [
                "**Free**: 3 h 30 of AI, 15 videos and 20 AI searches per month, videos up to 20 min, up to 3 clips per video. Smart editing, animated captions, Brand Kit, voice cleanup, HD sharpening.",
                "**Pro** (€12/month, or €120/year): 10 h of AI, 60 videos, 150 AI searches and 60 deep analyses per month, videos up to 1 h 30, up to 10 clips per video, automatic B-roll, AI quality enhancement.",
                "**Ultra** (€29/month, or €290/year): 40 h of AI, 120 videos, 300 AI searches and 120 deep analyses per month, videos up to 3 h, high-accuracy transcription and **Superior** reasoning (more powerful AI model), creator program.",
              ],
            },
            {
              p: "Every plan exports in 1080p, with no watermark and no limit on editing or exports. Pro and Ultra aren't on sale yet: **Upgrade plan**, in the profile menu, leads to the plans page. Payment will go through Stripe: Clips Studio never sees your card number.",
            },
          ],
        },
        {
          id: "programme-createur",
          title: "Creator program (Ultra)",
          blocks: [
            {
              p: "As an Ultra subscriber, you can create your code in **Settings › Creator program** and share it (the link opens the plans page with your code already filled in).",
            },
            {
              list: [
                "A new customer who uses your code gets a discount on their Pro or Ultra subscription for their first months.",
                "You earn a commission on what they actually pay, during their first months of subscription.",
                "Each commission is confirmed after a safety period, then paid to your bank account once a minimum amount is reached.",
              ],
            },
            {
              p: "The exact rates, durations and thresholds are shown in Settings › Creator program and in the program terms. Earnings depend on subscriptions actually paid: they aren't guaranteed. The program will open at the same time as payments.",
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
      title: "Settings and profile",
      intro: "Click your profile at the bottom of the sidebar, then Settings or Profile.",
      articles: [
        {
          id: "general",
          title: "What you can adjust",
          blocks: [
            {
              list: [
                "Interface **language**: automatic (your browser's), French or English. Also available straight from the profile menu.",
                "**Theme**: dark, light or your system's.",
                "**Accessibility**: reduce motion, increase contrast.",
                "**Notification** when an export finishes.",
                "**Editing**: opens the **Editing preferences** (see **Editing preferences**, above).",
                "**Account**: email address, profile, sign out (or everywhere), delete the account.",
                "**Plan and usage**: your plan, this month's counters, when they reset and what the plan includes.",
                "**Data and privacy**: clear the transcripts and analyses kept here, reset preferences.",
                "**Creator program** (Ultra): your code and your commissions.",
                "The **Search** field finds any setting and lets you change it in place.",
              ],
            },
            { tip: "Editing preferences and the Brand Kit follow your account, on all your devices. Display settings (language, theme, motion, contrast) stay specific to each device." },
          ],
        },
        {
          id: "profil",
          title: "Your profile",
          blocks: [
            {
              list: [
                "Profile menu › **Profile**: username, display name, bio, colour and photo, all optional except the username.",
                "**Stats**: videos analysed, highlights found, video length analysed, time saved (a cautious estimate), clips exported, and your journey (day streak, record, most productive month…).",
                "**Badges**: ten milestones to unlock (first video, 10 videos, 50 highlights, guiding the AI with a request…), which raise your level, from Spectator to Director.",
                "**Delete my account**, at the bottom of the page: profile, photo, history, preferences, Brand Kit, usage and performance are erased immediately and for good. An active subscription must be cancelled first.",
              ],
            },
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
      q: "My AI minutes (or this month's videos) are used up",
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
