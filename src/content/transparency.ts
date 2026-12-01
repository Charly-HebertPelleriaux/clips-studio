/**
 * Contenu de la page « Transparence » (menu du compte › Transparence), en français et en anglais.
 *
 * Chaque affirmation de cette page doit être vraie dans le code au moment où on l'écrit : en cas
 * de changement d'un service, d'un modèle, d'une limite ou d'une donnée gardée, mettre cette page
 * à jour en même temps (et la date « updated »). Vérifiée le 17 novembre 2026, complétée le 26 novembre
 * (préférences, Brand Kit, Stripe, Pixabay, durées des clips) dans :
 *   supabase/functions (transcribe, analyze, search, vision), supabase/migrations, lib/ai, lib/video,
 *   lib/montage, lib/storage, lib/cloud, lib/project-history.ts, lib/offer.ts, public/_headers.
 * Les conditions des services d'IA (Groq, Google) ont été lues sur leurs sites en novembre 2026.
 *
 * Les critères de la note et leurs poids ne sont pas recopiés ici : la page les lit dans
 * lib/ai/editorial.ts (bloc « criteria »), pour qu'ils restent toujours exacts.
 *
 * Mise en forme des textes : **gras**.
 */
import type { UiLanguage } from "@/i18n";

/** Où se passe une étape : sur l'appareil, sur nos serveurs, chez un service d'IA ou un autre service. */
export type Where = "local" | "server" | "ai" | "external";

export type TBlock =
  | { p: string }
  | { list: string[] }
  | { h: string }
  | { note: string }
  /** Étapes numérotées, avec l'endroit où chacune se déroule. */
  | { steps: { title: string; text: string; where: Where }[] }
  /** Définitions (terme, explication, endroit éventuel). */
  | { defs: { term: string; text: string; where?: Where }[] }
  /** Trois colonnes « en bref ». */
  | { split: { title: string; where: Where; items: string[] }[] }
  /** Critères de la note sur 100 (lus dans lib/ai/editorial.ts). */
  | { criteria: true }
  | { links: { href: string; label: string }[] };

export interface TSection {
  id: string;
  title: string;
  intro: string;
  blocks: TBlock[];
}

export interface TransparencyContent {
  intro: string;
  /** Date de la dernière vérification (affichée en bas de page). */
  updated: string;
  sections: TSection[];
}

const fr: TransparencyContent = {
  intro:
    "Clips Studio transforme une longue vidéo en clips courts. Cette page raconte ce qui se passe vraiment entre le moment où vous ajoutez une vidéo et celui où vous téléchargez un clip : ce que fait l'IA, ce qui reste chez vous, ce qui part ailleurs, et ce que le service ne sait pas encore bien faire.",
  updated: "26 novembre 2026",
  sections: [
    {
      id: "en-bref",
      title: "L'essentiel",
      intro: "Le principe : ce qui n'a pas besoin de quitter votre appareil ne le quitte pas.",
      blocks: [
        {
          split: [
            {
              title: "Reste sur votre appareil",
              where: "local",
              items: [
                "La vidéo elle-même, image et son",
                "Le montage : découpe, cadrage, sous-titres, accroche",
                "L'export du fichier MP4 final",
              ],
            },
            {
              title: "Part chez un service d'IA",
              where: "ai",
              items: [
                "Le son compressé, pour la transcription",
                "Le texte transcrit, pour repérer les moments forts",
                "Quelques images réduites, seulement si vous activez l'analyse approfondie",
                "Avec l'analyse approfondie, des recherches Google faites par Gemini à partir du texte (sujet, émission, noms cités), pour relire les passages et identifier les intervenants",
              ],
            },
            {
              title: "Est gardé sur votre compte",
              where: "server",
              items: [
                "Votre adresse e-mail et votre profil",
                "L'historique de vos projets : noms, réglages, textes des clips",
                "Vos préférences de montage et votre Brand Kit",
                "Le registre de votre consommation d'IA",
              ],
            },
          ],
        },
        {
          note: "Clips Studio cherche les passages qui ont le plus de chances de retenir l'attention. Il ne peut pas garantir qu'un clip marchera : personne ne le peut.",
        },
      ],
    },
    {
      id: "fonctionnement",
      title: "Du fichier au clip, étape par étape",
      intro: "Voici le trajet complet d'une vidéo. Pour chaque étape : ce qui se passe, pourquoi, et où.",
      blocks: [
        {
          steps: [
            {
              title: "Vous ajoutez une vidéo",
              where: "local",
              text: "Depuis votre appareil (fichiers, dossier, glisser-déposer, copier-coller) ou depuis Google Drive, Dropbox et MEGA, jusqu'à 20 vidéos à la fois. Depuis un drive, la vidéo va directement du service à votre navigateur, sans passer par nos serveurs. Les liens YouTube ne sont pas pris en charge : on ne peut pas récupérer la vidéo de façon fiable et autorisée.",
            },
            {
              title: "Le navigateur lit la vidéo",
              where: "local",
              text: "Il vérifie qu'elle est lisible, mesure sa durée et en extrait le son, compressé (mono, environ 24 kbit/s) et découpé en tranches de 10 minutes. Au passage, il mesure le volume et reconnaît certains sons marquants (rires, applaudissements, cris, musique…) grâce à un petit modèle qui tourne sur votre appareil.",
            },
            {
              title: "Transcription",
              where: "ai",
              text: "Les tranches de son sont envoyées une à une au service de transcription (Whisper, chez Groq), qui renvoie le texte mot à mot, avec l'instant précis de chaque mot. Ce texte sert ensuite à tout : choisir les passages, écrire les sous-titres, couper les hésitations. Il est gardé dans votre navigateur : rouvrir la même vidéo ne refait pas la transcription et ne consomme pas de nouvelles minutes.",
            },
            {
              title: "Préparation des passages candidats",
              where: "local",
              text: "Avant de solliciter l'IA, Clips Studio découpe la transcription en phrases et repère sur votre appareil 8 à 24 passages prometteurs, à partir de mesures concrètes : phrases complètes, débit, silences, hésitations, questions, chiffres, pics de voix, sons marquants, réactions visibles à l'image. Ce tri oriente l'IA sans décider à sa place.",
            },
            {
              title: "Analyse par l'IA",
              where: "ai",
              text: "La transcription et les candidats sont envoyés à Google Gemini, en un seul appel, avec des consignes précises et un format de réponse imposé. L'IA lit l'ensemble, comprend le sujet, puis propose les passages qui tiennent debout seuls, avec pour chacun des notes par critère, des accroches et des textes de publication. Si vous avez écrit une consigne (« les moments les plus drôles »), elle oriente le choix sans abaisser les exigences.",
            },
            {
              title: "Vérification et classement",
              where: "local",
              text: "La réponse de l'IA n'est pas prise pour argent comptant. L'application vérifie que chaque accroche s'appuie sur une phrase réellement dite, que les chiffres et les noms ont bien été prononcés, impose la durée choisie (15 à 45 secondes par défaut, jusqu'à 90 selon vos préférences) en coupant de préférence à la fin d'une phrase, écarte les passages qui se chevauchent, puis calcule une note sur 100.",
            },
            {
              title: "Vos clips proposés",
              where: "local",
              text: "Chaque clip s'affiche avec un aperçu fidèle à l'export et sa note. Leur nombre dépend de la durée de la vidéo (environ un par tranche de 5 minutes) et de votre offre (3 au plus avec Gratuit, 10 avec Pro et Ultra). Au-delà des 3 premiers, les passages trop faibles face au meilleur sont écartés : il peut y en avoir moins, voire aucun, s'il n'y a pas assez de bons passages.",
            },
            {
              title: "Montage automatique, puis à votre main",
              where: "local",
              text: "Clips Studio repère les changements de plan et de scène, cherche les visages pour cadrer chaque plan à la verticale (et, quand plusieurs personnes sont à l'image, celle qui parle), retire les silences, les hésitations et les prises ratées, harmonise le volume, puis place l'accroche et les sous-titres. Tout reste modifiable dans le studio : bornes, cadrage, découpage des scènes, textes, style des sous-titres.",
            },
            {
              title: "Export",
              where: "local",
              text: "Le clip final est calculé et encodé par votre navigateur, en MP4 vertical 1080 × 1920, sans filigrane. Aucune vidéo n'est envoyée à nos serveurs pour l'export. C'est aussi pour cela qu'il faut un navigateur capable d'encoder la vidéo en 1080p (Chrome ou Edge aujourd'hui).",
            },
          ],
        },
      ],
    },
    {
      id: "intelligence-artificielle",
      title: "Le rôle exact de l'IA",
      intro:
        "L'IA intervient à des endroits précis. Le reste est fait par des calculs classiques, sur votre appareil, et tout ce qui compte pour le résultat final reste entre vos mains.",
      blocks: [
        {
          defs: [
            {
              term: "Automatisé, sans IA générative",
              text: "Lecture de la vidéo, mesure du son, détection des plans et des visages, retrait des silences et des hésitations, vérification des accroches, calcul de la note, montage et export.",
              where: "local",
            },
            {
              term: "Décidé par un modèle d'IA",
              text: "La transcription (Whisper). Le choix des passages, leurs notes par critère, les accroches et les textes de publication (Gemini). La description des images, la relecture des passages et l'identification des intervenants si vous activez l'analyse approfondie, et les réponses de la recherche IA.",
              where: "ai",
            },
            {
              term: "Laissé à vous",
              text: "Garder ou non un clip, ses bornes, le cadrage, les textes, le style des sous-titres, l'export. Rien n'est jamais publié à votre place.",
            },
          ],
        },
        { h: "Comment un passage est noté" },
        {
          p: "L'IA attribue à chaque passage une note de 0 à 10 sur sept critères. L'application les pondère pour obtenir une note sur 100, puis retire des points pour les défauts relevés : début ou fin en pleine phrase, mot de liaison en ouverture, répétitions, longs silences, contexte manquant… (40 points de pénalité au plus).",
        },
        { criteria: true },
        {
          p: "La qualité du son est **mesurée** par l'application, pas devinée. Les autres critères sont des jugements de l'IA, encadrés par des consignes : un passage doit se comprendre sans le reste de la vidéo, accrocher dès les premières secondes, aller quelque part, et ne pas répéter une idée déjà retenue.",
        },
        { h: "Pourquoi ce passage plutôt qu'un autre" },
        {
          list: [
            "Il se comprend seul : pas besoin d'avoir vu le début de la vidéo.",
            "Ses premières secondes donnent une raison de rester : une question, une surprise, une affirmation forte.",
            "Il raconte quelque chose de complet, avec une montée et une chute.",
            "Il s'adresse à un public identifiable.",
            "Il ne fait pas doublon avec un autre passage déjà choisi.",
          ],
        },
        { h: "Pourquoi une vidéo peut ne donner aucun clip" },
        {
          list: [
            "Aucun passage n'est assez solide : l'IA a pour consigne de ne jamais proposer un passage faible pour faire le nombre.",
            "La vidéo ne contient pas de parole : Clips Studio se rabat sur les passages les plus intenses au son, sans IA, et n'en trouve parfois aucun (son uniforme ou silence).",
            "Votre consigne ne correspond à rien dans la vidéo : l'IA ne force pas la correspondance.",
            "La vidéo est très courte : elle devient alors un seul clip.",
          ],
        },
        {
          note: "Une note élevée veut dire qu'un passage a les qualités d'un bon clip, pas qu'il fera des vues. La réussite d'une publication dépend aussi du moment, du compte, de l'algorithme de la plateforme et de bien d'autres choses que Clips Studio ne voit pas. Pour confronter les notes à vos vrais résultats, il y a la page Performances.",
        },
      ],
    },
    {
      id: "technologies",
      title: "Les technologies utilisées",
      intro: "Clips Studio s'appuie sur des outils et des services existants. Les voici tous, avec ce qu'ils font réellement.",
      blocks: [
        {
          defs: [
            {
              term: "Votre navigateur",
              text: "Lit et encode la vidéo (WebCodecs), calcule le montage, et utilise la carte graphique (WebGPU) pour l'amélioration de la qualité. L'interface elle-même (Next.js, React) est construite d'avance et s'exécute chez vous.",
              where: "local",
            },
            {
              term: "Mediabunny",
              text: "Bibliothèque libre qui lit les fichiers vidéo, en extrait le son et écrit le MP4 final.",
              where: "local",
            },
            {
              term: "MediaPipe",
              text: "Modèles libres de Google qui tournent dans votre navigateur : repérage des visages pour le cadrage, lecture des expressions pour les réactions visibles, reconnaissance des sons (YAMNet). Rien n'est envoyé.",
              where: "local",
            },
            {
              term: "Real-ESRGAN",
              text: "Modèle libre de super-résolution, qui reconstruit les détails d'une image trop petite pour le format vertical. La netteté HD, plus simple, ne l'utilise pas.",
              where: "local",
            },
            {
              term: "Groq · Whisper",
              text: "Transcription du son en texte horodaté : Whisper Large v3 Turbo, ou Whisper Large v3, plus précis, avec l'offre Ultra.",
              where: "ai",
            },
            {
              term: "Google · Gemini",
              text: "Analyse de la transcription, choix et notes des passages, accroches, textes de publication, recherche IA et analyse approfondie : Gemini 3.5 Flash-Lite (Réflexion Standard), ou Gemini 3.5 Flash (Réflexion Supérieur, offre Ultra). En Auto, le meilleur des deux selon votre offre. Un modèle de secours prend le relais si le premier est saturé.",
              where: "ai",
            },
            {
              term: "Supabase",
              text: "Comptes et connexion par lien e-mail, base de données (profil, historique, préférences de montage, Brand Kit, consommation), fonctions serveur qui appellent les IA en gardant les clés secrètes, et stockage de votre photo de profil.",
              where: "server",
            },
            {
              term: "Pixabay",
              text: "Banque de vidéos libres de droits, seulement si vous activez les B-Roll automatiques (Pro, Ultra). Elle reçoit des mots-clés en anglais, jamais votre texte ni votre vidéo.",
              where: "external",
            },
            {
              term: "Stripe",
              text: "Paiement des offres Pro et Ultra et versements du programme créateur, quand ils seront ouverts. Votre carte est saisie chez Stripe : Clips Studio ne voit jamais son numéro.",
              where: "external",
            },
            {
              term: "Cloudflare Pages",
              text: "Héberge et distribue les pages du site. Le site est « statique » : aucun serveur d'application ne voit passer vos vidéos.",
              where: "server",
            },
            {
              term: "Google Drive, Dropbox, MEGA",
              text: "Seulement si vous importez une vidéo depuis l'un d'eux. L'accès se limite aux fichiers que vous choisissez.",
              where: "external",
            },
          ],
        },
        { note: "Aucun autre service n'intervient : pas d'outil de mesure d'audience, pas de publicité, pas de traceur tiers." },
      ],
    },
    {
      id: "donnees",
      title: "Vos données",
      intro:
        "Ce qui est collecté, où cela va, combien de temps cela reste, et ce que vous pouvez y faire. Nous distinguons ce qui est en place aujourd'hui de ce qui reste à faire.",
      blocks: [
        { h: "Ce qu'il faut pour avoir un compte" },
        {
          p: "Une adresse e-mail, rien d'autre. Il n'y a pas de mot de passe : la connexion se fait par un lien envoyé par e-mail. Le pseudo, le nom affiché, la biographie et la photo du profil sont facultatifs.",
        },
        { h: "Ce qui est gardé sur votre compte" },
        {
          list: [
            "**Profil** : adresse e-mail, offre, date de création, et ce que vous choisissez d'y mettre (pseudo, nom, biographie, couleur, photo).",
            "**Historique des projets** (100 au plus, les plus anciens sont retirés automatiquement) : nom, taille et durée du fichier, et les réglages de chaque clip, y compris ses textes (accroche, sous-titres). Jamais la vidéo.",
            "**Préférences de montage et Brand Kit** : vos réglages pour les prochaines vidéos, et vos identités (nom, couleurs, police, textes, logo réduit à 512 pixels au plus).",
            "**Registre de consommation** : pour chaque transcription, analyse, recherche ou analyse approfondie, sa date, sa quantité et quelques chiffres techniques (nombre de moments forts, durée de la vidéo, coût). Il sert à appliquer les quotas de votre offre et à calculer vos statistiques. Il ne contient ni texte, ni image, ni nom de fichier.",
            "**Performances** que vous saisissez vous-même sur la page Performances.",
          ],
        },
        { h: "Ce qui reste dans votre navigateur" },
        {
          list: [
            "Vos préférences d'affichage (langue, apparence, accessibilité), et une copie de vos préférences de montage et de votre Brand Kit.",
            "Les transcriptions, analyses et montages déjà calculés, pour rouvrir une vidéo sans tout refaire. Ils s'effacent d'eux-mêmes quand ils ne servent plus (30 jours pour les montages, 120 jours pour le reste), ou d'un clic dans Paramètres › Données et confidentialité.",
            "L'accès aux fichiers que vous avez ouverts (Chrome et Edge), pour les retrouver à la reprise d'un projet.",
            "Votre session de connexion.",
          ],
        },
        { h: "Ce qui est envoyé aux services d'IA" },
        {
          list: [
            "**À Groq** : le son compressé, tranche par tranche, le temps de la transcription.",
            "**À Google** : le texte de la transcription (analyse, recherche IA) ; et, si vous l'activez, quelques images réduites des passages candidats (640 pixels, compressées), avec le texte qui y est dit.",
            "**B-Roll automatiques** (si vous les activez, offres Pro et Ultra) : le texte des clips retenus, à Google, pour choisir les passages à illustrer ; puis des mots-clés en anglais (« city traffic night »), à **Pixabay**, pour trouver les vidéos. Votre navigateur télécharge ensuite ces vidéos directement depuis Pixabay. Les résultats de Pixabay sont gardés 24 h sur nos serveurs, sans lien avec votre compte (Pixabay l'exige).",
            "Jamais la vidéo complète, jamais le nom du fichier, jamais votre adresse e-mail.",
          ],
        },
        {
          p: "Nos serveurs ne gardent ni le son, ni le texte, ni les images : ils les transmettent, puis ne notent que des chiffres. Les services d'IA ont leurs propres règles. Selon les conditions qu'ils publient (lues en novembre 2026), Groq ne conserve pas les contenus par défaut, peut les garder jusqu'à 30 jours pour la fiabilité et la lutte contre les abus, et ne s'en sert pas pour entraîner des modèles. Avec l'offre payante de Gemini, Google indique garder les requêtes un temps limité, uniquement pour détecter les abus.",
        },
        {
          note: "Pendant la phase de test, Clips Studio utilise un accès gratuit à Gemini. Les conditions de Google pour les accès gratuits peuvent lui permettre d'utiliser les contenus envoyés pour améliorer ses produits. C'est l'une des raisons pour lesquelles le passage à l'offre payante est prévu avant toute ouverture au public.",
        },
        { h: "Paiements" },
        {
          p: "Le paiement n'est pas encore ouvert. Quand il le sera, il passera par Stripe : la carte est saisie sur la page de Stripe, et Clips Studio ne voit jamais son numéro. Seuls l'état de votre abonnement, les montants et les dates sont gardés. Les traces de paiement que la loi oblige à conserver restent après la suppression du compte, détachées de celui-ci. Les commissions du programme créateur sont versées par Stripe Connect.",
        },
        { h: "Où sont stockées les données" },
        {
          p: "Les données du compte sont dans une base de données Supabase ; les pages du site sont servies par Cloudflare. Les services d'IA traitent les contenus sur leurs propres serveurs, qui peuvent se trouver hors de l'Union européenne (Groq indique garder aux États-Unis les données qu'il conserve). La région d'hébergement de la base sera précisée dans la politique de confidentialité.",
        },
        { h: "Combien de temps" },
        {
          list: [
            "Historique : vos 100 projets les plus récents.",
            "Profil, registre de consommation, performances : tant que le compte existe.",
            "Données du navigateur : 30 ou 120 jours sans usage, voir plus haut.",
            "Aucune durée plus courte n'est encore fixée pour les comptes inactifs : ce sera fait avant l'ouverture au public.",
          ],
        },
        { h: "Ce que vous pouvez faire" },
        {
          list: [
            "Retirer un projet de l'historique (barre latérale) ou une performance (page Performances).",
            "Effacer les données gardées dans ce navigateur (Paramètres › Données et confidentialité).",
            "Modifier ou réinitialiser votre profil, retirer votre photo (Profil).",
            "Vous déconnecter de tous vos appareils (Paramètres › Compte).",
            "Supprimer votre compte (Profil › Compte) : profil, photo, historique, préférences, Brand Kit, consommation et performances sont effacés immédiatement et définitivement.",
          ],
        },
        { h: "Ce qui reste à faire" },
        {
          list: [
            "Une politique de confidentialité complète et des mentions légales : le service est encore en test, réservé à l'équipe du projet.",
            "Une adresse de contact pour poser une question ou exercer vos droits.",
            "Le passage aux offres payantes des services d'IA, et la non-conservation des contenus quand ils la proposent.",
            "Une durée de conservation pour les comptes inactifs.",
            "L'export de vos données dans un fichier.",
          ],
        },
      ],
    },
    {
      id: "limites",
      title: "Les limites de Clips Studio",
      intro: "Le service fait gagner du temps, mais il se trompe. Autant savoir où.",
      blocks: [
        { h: "L'IA" },
        {
          list: [
            "Elle juge surtout à partir de ce qui est dit. Un moment fort avant tout visuel (un geste, une action de jeu, une réaction muette) peut lui échapper. Les indices sonores, les réactions repérées sur les visages et l'analyse approfondie réduisent ce risque sans le supprimer.",
            "Elle peut mal comprendre l'ironie, une référence de niche ou un contexte que la vidéo ne donne pas.",
            "Deux analyses de la même vidéo ne donnent pas forcément exactement les mêmes passages.",
            "Les notes sont des estimations argumentées, pas des mesures.",
          ],
        },
        { h: "La transcription" },
        {
          list: [
            "Noms propres, jargon, accents marqués, voix qui se chevauchent et musique forte provoquent des erreurs, qui se retrouvent dans les sous-titres : relisez-les avant de publier.",
            "Seuls le français et l'anglais sont pris en charge pour le contenu des vidéos.",
            "Le retrait automatique des hésitations peut, rarement, emporter un mot utile ou laisser un raccord audible.",
          ],
        },
        { h: "Le traitement vidéo" },
        {
          list: [
            "Tout se fait sur votre appareil : s'il est peu puissant, une longue vidéo prend du temps, et la super-résolution IA peut être trop lente pour être proposée.",
            "L'export demande un navigateur qui sait encoder la vidéo en 1080p : Chrome ou Edge. Firefox ne le permet pas aujourd'hui.",
            "Le cadrage suit les visages. Sans visage (écran de jeu, diapositives), il s'appuie sur des repères moins sûrs et peut viser la mauvaise zone : vérifiez-le dans le studio.",
            "Les clips durent de 15 à 45 secondes (jusqu'à 90 secondes si vous le choisissez), au format vertical 9:16 uniquement.",
          ],
        },
        { h: "Durées et volumes" },
        {
          list: [
            "20 vidéos au plus par envoi.",
            "Une durée maximale par vidéo, qui dépend de l'offre.",
            "Des minutes de transcription, des vidéos analysées et des recherches IA comptées chaque mois selon l'offre, avec un garde-fou de 30 analyses sur 24 heures.",
            "Sans compte, vous pouvez importer une vidéo et revoir des clips déjà détectés, mais pas lancer l'IA, monter ni exporter.",
          ],
        },
      ],
    },
    {
      id: "offres-et-couts",
      title: "Les offres, et ce que coûte le service",
      intro:
        "Une bonne partie de Clips Studio tourne sur votre appareil et ne coûte rien à faire fonctionner. Ce qui coûte, ce sont surtout les appels aux services d'IA. Les offres sont construites autour de cette réalité.",
      blocks: [
        { h: "Ce qui coûte, et ce qui ne coûte pas" },
        {
          defs: [
            {
              term: "Transcription",
              text: "Facturée à Clips Studio selon la durée de son transcrite. D'où les minutes d'IA comptées chaque mois.",
              where: "ai",
            },
            {
              term: "Analyse des moments forts et recherche IA",
              text: "Facturées selon la quantité de texte lue et écrite par l'IA : une longue vidéo coûte plus cher à analyser. D'où un nombre de vidéos et de recherches par mois, et une durée maximale par vidéo.",
              where: "ai",
            },
            {
              term: "Analyse approfondie",
              text: "Chaque image envoyée est facturée, comme chaque recherche Google de la relecture (une seule par analyse) : le nombre d'images est plafonné, avec un budget fixé à l'avance.",
              where: "ai",
            },
            {
              term: "B-Roll automatiques",
              text: "La banque de vidéos Pixabay est gratuite ; seul le choix des passages à illustrer est facturé (un court texte relu par l'IA, moins d'un centime par vidéo). D'où une limite de 100 clips par jour et par compte.",
              where: "ai",
            },
            {
              term: "Modèles les plus précis",
              text: "La Réflexion Supérieur et la transcription haute précision coûtent plusieurs fois plus cher que les versions standard.",
              where: "ai",
            },
            {
              term: "Montage, sous-titres, export",
              text: "Calculés par votre appareil : ils ne coûtent rien au service, et sont ouverts à toutes les offres.",
              where: "local",
            },
            {
              term: "Comptes, base de données, hébergement, e-mails",
              text: "Des frais fixes, faibles par utilisateur, qui augmentent avec le nombre de comptes.",
              where: "server",
            },
          ],
        },
        { h: "La logique des offres" },
        {
          list: [
            "**Gratuit** : de quoi traiter des vidéos courtes chaque mois, avec toutes les fonctions de montage et l'export 1080p sans filigrane.",
            "**Pro** : des vidéos longues, davantage de clips par vidéo, plus de minutes et de recherches, l'analyse approfondie, les B-Roll automatiques et la super-résolution IA.",
            "**Ultra** : les quotas les plus larges, les modèles les plus précis pour la transcription et l'analyse, et le programme créateur.",
          ],
        },
        {
          p: "Les différences entre offres suivent ce que coûtent réellement les services extérieurs, et elles sont appliquées par nos serveurs, pas seulement affichées. Les chiffres exacts sont sur la page Offres. Aucun paiement n'est encore possible : le service est en test.",
        },
        { links: [{ href: "/offres", label: "Voir les offres" }] },
      ],
    },
  ],
};

const en: TransparencyContent = {
  intro:
    "Clips Studio turns a long video into short clips. This page tells you what really happens between the moment you add a video and the moment you download a clip: what the AI does, what stays with you, what goes elsewhere, and what the service still does not do well.",
  updated: "26 November 2026",
  sections: [
    {
      id: "en-bref",
      title: "The essentials",
      intro: "The rule: whatever does not need to leave your device does not leave it.",
      blocks: [
        {
          split: [
            {
              title: "Stays on your device",
              where: "local",
              items: ["The video itself, picture and sound", "The editing: trimming, framing, subtitles, hook", "Exporting the final MP4 file"],
            },
            {
              title: "Goes to an AI service",
              where: "ai",
              items: [
                "The compressed audio, for transcription",
                "The transcript text, to find the highlights",
                "A few reduced images, only if you turn on deep analysis",
                "With deep analysis, Google searches run by Gemini from the text (topic, show, names mentioned), to review the passages and identify the speakers",
              ],
            },
            {
              title: "Is kept on your account",
              where: "server",
              items: ["Your email address and profile", "Your project history: names, settings, clip texts", "Your editing preferences and Brand Kit", "Your AI usage log"],
            },
          ],
        },
        {
          note: "Clips Studio looks for the passages most likely to hold attention. It cannot guarantee that a clip will perform: nobody can.",
        },
      ],
    },
    {
      id: "fonctionnement",
      title: "From file to clip, step by step",
      intro: "Here is the full journey of a video. For each step: what happens, why, and where.",
      blocks: [
        {
          steps: [
            {
              title: "You add a video",
              where: "local",
              text: "From your device (files, folder, drag and drop, copy and paste) or from Google Drive, Dropbox and MEGA, up to 20 videos at once. From a drive, the video goes straight from the service to your browser, never through our servers. YouTube links are not supported: the video cannot be retrieved reliably and lawfully.",
            },
            {
              title: "Your browser reads the video",
              where: "local",
              text: "It checks that the video can be read, measures its length and extracts the audio, compressed (mono, about 24 kbit/s) and cut into 10-minute chunks. Along the way it measures loudness and recognises some striking sounds (laughter, applause, shouts, music…) with a small model running on your device.",
            },
            {
              title: "Transcription",
              where: "ai",
              text: "The audio chunks are sent one by one to the transcription service (Whisper, run by Groq), which returns the text word by word, with the exact time of each word. Everything else relies on this text: choosing passages, writing subtitles, cutting hesitations. It is kept in your browser: reopening the same video does not transcribe it again or use new minutes.",
            },
            {
              title: "Preparing candidate passages",
              where: "local",
              text: "Before calling the AI, Clips Studio splits the transcript into sentences and, on your device, picks 8 to 24 promising passages from concrete measurements: complete sentences, pace, silences, hesitations, questions, numbers, voice peaks, striking sounds, visible reactions. This shortlist guides the AI without deciding for it.",
            },
            {
              title: "AI analysis",
              where: "ai",
              text: "The transcript and the candidates are sent to Google Gemini in a single call, with precise instructions and a required answer format. The AI reads the whole thing, understands the topic, then suggests the passages that stand on their own, each with scores per criterion, hooks and publishing texts. If you wrote an instruction (“the funniest moments”), it steers the choice without lowering the bar.",
            },
            {
              title: "Checking and ranking",
              where: "local",
              text: "The AI's answer is not taken at face value. The app checks that each hook is based on a sentence that was actually said, that numbers and names were really spoken, enforces the chosen length (15 to 45 seconds by default, up to 90 depending on your preferences), preferably cutting at the end of a sentence, drops overlapping passages, then computes a score out of 100.",
            },
            {
              title: "Your suggested clips",
              where: "local",
              text: "Each clip comes with a preview identical to the export and its score. How many you get depends on the video's length (about one per 5-minute stretch) and on your plan (3 at most on Free, 10 on Pro and Ultra). Beyond the top 3, passages too weak next to the best one are dropped: there may be fewer, or none, if there are not enough good passages.",
            },
            {
              title: "Automatic editing, then yours",
              where: "local",
              text: "Clips Studio spots shot and scene changes, looks for faces to frame each shot vertically (and, when several people are on screen, the one speaking), removes silences, hesitations and failed takes, evens out the volume, then places the hook and subtitles. Everything stays editable in the studio: boundaries, framing, scene splits, texts, subtitle style.",
            },
            {
              title: "Export",
              where: "local",
              text: "The final clip is rendered and encoded by your browser, as a vertical 1080 × 1920 MP4, without a watermark. No video is sent to our servers to export. That is also why you need a browser able to encode 1080p video (Chrome or Edge today).",
            },
          ],
        },
      ],
    },
    {
      id: "intelligence-artificielle",
      title: "Exactly what the AI does",
      intro: "The AI steps in at specific points. The rest is done by ordinary calculations on your device, and everything that matters for the final result stays in your hands.",
      blocks: [
        {
          defs: [
            {
              term: "Automated, without generative AI",
              text: "Reading the video, measuring the sound, detecting shots and faces, removing silences and hesitations, checking hooks, computing the score, editing and exporting.",
              where: "local",
            },
            {
              term: "Decided by an AI model",
              text: "Transcription (Whisper). Choosing passages, their scores per criterion, hooks and publishing texts (Gemini). Describing images, reviewing the passages and identifying the speakers if you turn on deep analysis, and the answers of the AI search.",
              where: "ai",
            },
            {
              term: "Left to you",
              text: "Keeping a clip or not, its boundaries, framing, texts, subtitle style, exporting. Nothing is ever published for you.",
            },
          ],
        },
        { h: "How a passage is scored" },
        {
          p: "The AI gives each passage a score from 0 to 10 on seven criteria. The app weights them into a score out of 100, then subtracts points for the flaws it finds: starting or ending mid-sentence, a linking word as the opener, repetitions, long silences, missing context… (40 penalty points at most).",
        },
        { criteria: true },
        {
          p: "Audio quality is **measured** by the app, not guessed. The other criteria are the AI's judgement, framed by instructions: a passage must make sense without the rest of the video, hook from the first seconds, go somewhere, and not repeat an idea already chosen.",
        },
        { h: "Why this passage rather than another" },
        {
          list: [
            "It makes sense on its own: no need to have seen the start of the video.",
            "Its first seconds give a reason to stay: a question, a surprise, a strong statement.",
            "It tells something complete, with a build-up and a payoff.",
            "It speaks to an identifiable audience.",
            "It does not duplicate a passage already chosen.",
          ],
        },
        { h: "Why a video may produce no clip" },
        {
          list: [
            "No passage is strong enough: the AI is instructed never to suggest a weak passage just to reach a number.",
            "The video has no speech: Clips Studio falls back on the most intense passages by sound, without AI, and sometimes finds none (steady sound or silence).",
            "Your instruction matches nothing in the video: the AI does not force a match.",
            "The video is very short: it then becomes a single clip.",
          ],
        },
        {
          note: "A high score means a passage has the qualities of a good clip, not that it will get views. How a post performs also depends on timing, the account, the platform's algorithm and many things Clips Studio cannot see. To compare scores with your real results, use the Performance page.",
        },
      ],
    },
    {
      id: "technologies",
      title: "The technology behind it",
      intro: "Clips Studio relies on existing tools and services. Here they all are, with what they actually do.",
      blocks: [
        {
          defs: [
            {
              term: "Your browser",
              text: "Reads and encodes video (WebCodecs), computes the editing, and uses the graphics card (WebGPU) to enhance quality. The interface itself (Next.js, React) is built in advance and runs on your side.",
              where: "local",
            },
            { term: "Mediabunny", text: "Open-source library that reads video files, extracts their audio and writes the final MP4.", where: "local" },
            {
              term: "MediaPipe",
              text: "Google's open-source models running in your browser: face detection for framing, facial expressions for visible reactions, sound recognition (YAMNet). Nothing is sent.",
              where: "local",
            },
            {
              term: "Real-ESRGAN",
              text: "Open-source super-resolution model that rebuilds detail in an image too small for the vertical format. The simpler HD sharpening does not use it.",
              where: "local",
            },
            {
              term: "Groq · Whisper",
              text: "Turns audio into time-stamped text: Whisper Large v3 Turbo, or the more accurate Whisper Large v3 with the Ultra plan.",
              where: "ai",
            },
            {
              term: "Google · Gemini",
              text: "Transcript analysis, choosing and scoring passages, hooks, publishing texts, AI search and deep analysis: Gemini 3.5 Flash-Lite (Standard reasoning), or Gemini 3.5 Flash (Superior reasoning, Ultra plan). Auto picks the better of the two for your plan. A fallback model takes over if the first one is overloaded.",
              where: "ai",
            },
            {
              term: "Supabase",
              text: "Accounts and email-link sign-in, database (profile, history, editing preferences, Brand Kit, usage), server functions that call the AIs while keeping keys secret, and storage for your profile photo.",
              where: "server",
            },
            {
              term: "Pixabay",
              text: "Royalty-free video library, only if you turn on automatic B-roll (Pro, Ultra). It receives English keywords, never your text or your video.",
              where: "external",
            },
            {
              term: "Stripe",
              text: "Payment for the Pro and Ultra plans and creator program payouts, once they open. Your card is entered on Stripe's side: Clips Studio never sees its number.",
              where: "external",
            },
            {
              term: "Cloudflare Pages",
              text: "Hosts and serves the site's pages. The site is “static”: no application server ever sees your videos.",
              where: "server",
            },
            {
              term: "Google Drive, Dropbox, MEGA",
              text: "Only if you import a video from one of them. Access is limited to the files you choose.",
              where: "external",
            },
          ],
        },
        { note: "No other service is involved: no analytics tool, no advertising, no third-party tracker." },
      ],
    },
    {
      id: "donnees",
      title: "Your data",
      intro: "What is collected, where it goes, how long it stays and what you can do about it. We separate what is in place today from what remains to be done.",
      blocks: [
        { h: "What an account requires" },
        {
          p: "An email address, nothing else. There is no password: you sign in with a link sent by email. The username, display name, bio and profile photo are optional.",
        },
        { h: "What is kept on your account" },
        {
          list: [
            "**Profile**: email address, plan, creation date, and whatever you choose to add (username, name, bio, colour, photo).",
            "**Project history** (100 at most, older ones are removed automatically): file name, size and length, and each clip's settings, including its texts (hook, subtitles). Never the video.",
            "**Editing preferences and Brand Kit**: your settings for future videos, and your identities (name, colours, font, texts, logo downscaled to 512 pixels at most).",
            "**Usage log**: for each transcription, analysis, search or deep analysis, its date, amount and a few technical figures (number of highlights, video length, cost). It enforces your plan's quotas and computes your statistics. It holds no text, no image and no file name.",
            "**Performance figures** you enter yourself on the Performance page.",
          ],
        },
        { h: "What stays in your browser" },
        {
          list: [
            "Your display preferences (language, appearance, accessibility), and a copy of your editing preferences and Brand Kit.",
            "Transcripts, analyses and edits already computed, so a video can be reopened without redoing everything. They clear themselves when unused (30 days for edits, 120 days for the rest), or with one click in Settings › Data and privacy.",
            "Access to the files you opened (Chrome and Edge), to find them again when you resume a project.",
            "Your sign-in session.",
          ],
        },
        { h: "What is sent to AI services" },
        {
          list: [
            "**To Groq**: the compressed audio, chunk by chunk, for the transcription.",
            "**To Google**: the transcript text (analysis, AI search); and, if you turn it on, a few reduced images of the candidate passages (640 pixels, compressed), with what is said in them.",
            "**Automatic B-roll** (if you turn it on, Pro and Ultra plans): the text of the selected clips, to Google, to choose the parts to illustrate; then English keywords (“city traffic night”), to **Pixabay**, to find the footage. Your browser then downloads that footage straight from Pixabay. Pixabay results are kept 24 hours on our servers, with no link to your account (Pixabay requires it).",
            "Never the full video, never the file name, never your email address.",
          ],
        },
        {
          p: "Our servers keep neither the audio, the text nor the images: they pass them on and only record figures. The AI services have their own rules. According to the terms they publish (read in November 2026), Groq does not retain content by default, may keep it up to 30 days for reliability and abuse prevention, and does not use it to train models. With Gemini's paid tier, Google says it keeps requests for a limited time, solely to detect abuse.",
        },
        {
          note: "During the test phase, Clips Studio uses free access to Gemini. Google's terms for free access may allow it to use submitted content to improve its products. This is one of the reasons why moving to the paid tier is planned before any public launch.",
        },
        { h: "Payments" },
        {
          p: "Payment isn't open yet. Once it is, it will go through Stripe: your card is entered on Stripe's page, and Clips Studio never sees its number. Only your subscription status, amounts and dates are kept. Payment records the law requires us to keep remain after the account is deleted, detached from it. Creator program commissions are paid out through Stripe Connect.",
        },
        { h: "Where data is stored" },
        {
          p: "Account data lives in a Supabase database; the site's pages are served by Cloudflare. The AI services process content on their own servers, which may be outside the European Union (Groq says it keeps the data it retains in the United States). The database's hosting region will be stated in the privacy policy.",
        },
        { h: "How long" },
        {
          list: [
            "History: your 100 most recent projects.",
            "Profile, usage log, performance figures: as long as the account exists.",
            "Browser data: 30 or 120 days without use, see above.",
            "No shorter period has been set yet for inactive accounts: this will be done before the public launch.",
          ],
        },
        { h: "What you can do" },
        {
          list: [
            "Remove a project from your history (sidebar) or a performance entry (Performance page).",
            "Clear the data kept in this browser (Settings › Data and privacy).",
            "Edit or reset your profile, remove your photo (Profile).",
            "Sign out of all your devices (Settings › Account).",
            "Delete your account (Profile › Account): profile, photo, history, preferences, Brand Kit, usage and performance figures are erased immediately and permanently.",
          ],
        },
        { h: "Still to do" },
        {
          list: [
            "A full privacy policy and legal notice: the service is still in testing, open to the project team only.",
            "A contact address to ask a question or exercise your rights.",
            "Moving to the AI services' paid tiers, and zero data retention where they offer it.",
            "A retention period for inactive accounts.",
            "Exporting your data to a file.",
          ],
        },
      ],
    },
    {
      id: "limites",
      title: "What Clips Studio can't do (yet)",
      intro: "The service saves time, but it makes mistakes. Better to know where.",
      blocks: [
        { h: "The AI" },
        {
          list: [
            "It mostly judges from what is said. A highlight that is above all visual (a gesture, a game action, a silent reaction) can slip past it. Sound cues, reactions read from faces and deep analysis reduce this risk without removing it.",
            "It can misread irony, a niche reference or context the video does not give.",
            "Two analyses of the same video do not always return exactly the same passages.",
            "Scores are reasoned estimates, not measurements.",
          ],
        },
        { h: "Transcription" },
        {
          list: [
            "Names, jargon, strong accents, overlapping voices and loud music cause errors, which end up in the subtitles: read them before publishing.",
            "Only French and English are supported for video content.",
            "Automatic hesitation removal can, rarely, take a useful word with it or leave an audible join.",
          ],
        },
        { h: "Video processing" },
        {
          list: [
            "Everything runs on your device: if it is not very powerful, a long video takes time, and AI super-resolution can be too slow to offer.",
            "Exporting needs a browser that can encode 1080p video: Chrome or Edge. Firefox cannot today.",
            "Framing follows faces. Without a face (game screen, slides), it relies on weaker cues and may aim at the wrong area: check it in the studio.",
            "Clips last 15 to 45 seconds (up to 90 seconds if you choose), in vertical 9:16 format only.",
          ],
        },
        { h: "Lengths and volumes" },
        {
          list: [
            "20 videos at most per upload.",
            "A maximum length per video, depending on the plan.",
            "Transcription minutes, videos analysed and AI searches counted each month by plan, with a safeguard of 30 analyses per 24 hours.",
            "Without an account you can import a video and review clips already detected, but not run the AI, edit or export.",
          ],
        },
      ],
    },
    {
      id: "offres-et-couts",
      title: "Plans, and what the service costs to run",
      intro: "Much of Clips Studio runs on your device and costs nothing to operate. What costs money is mostly calling AI services. The plans are built around that.",
      blocks: [
        { h: "What costs money, and what doesn't" },
        {
          defs: [
            { term: "Transcription", text: "Billed to Clips Studio by length of audio transcribed. Hence the AI minutes counted each month.", where: "ai" },
            {
              term: "Highlight analysis and AI search",
              text: "Billed by how much text the AI reads and writes: a long video costs more to analyse. Hence a number of videos and searches per month, and a maximum length per video.",
              where: "ai",
            },
            { term: "Deep analysis", text: "Each image sent is billed, as is each Google search of the review (one review per analysis): the number of images is capped, with a budget set in advance.", where: "ai" },
            {
              term: "Automatic B-roll",
              text: "The Pixabay video library is free; only choosing the parts to illustrate is billed (a short text read by the AI, under one cent per video). Hence a limit of 100 clips per day per account.",
              where: "ai",
            },
            { term: "Most accurate models", text: "Superior reasoning and high-accuracy transcription cost several times more than the standard versions.", where: "ai" },
            { term: "Editing, subtitles, export", text: "Computed by your device: they cost the service nothing and are open to every plan.", where: "local" },
            { term: "Accounts, database, hosting, emails", text: "Fixed costs, small per user, which grow with the number of accounts.", where: "server" },
          ],
        },
        { h: "How the plans are organised" },
        {
          list: [
            "**Free**: enough to process short videos each month, with every editing feature and 1080p export without a watermark.",
            "**Pro**: long videos, more clips per video, more minutes and searches, deep analysis, automatic B-roll and AI super-resolution.",
            "**Ultra**: the largest quotas, the most accurate models for transcription and analysis, and the creator program.",
          ],
        },
        {
          p: "The differences between plans follow what external services really cost, and they are enforced by our servers, not just displayed. Exact figures are on the Plans page. No payment is possible yet: the service is in testing.",
        },
        { links: [{ href: "/offres", label: "See the plans" }] },
      ],
    },
  ],
};

export const TRANSPARENCY: Record<UiLanguage, TransparencyContent> = { fr, en };
