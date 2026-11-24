# Clips Studio (ClipIA) — Préférences de montage (et Brand Kit à venir)

Écrit le 18 novembre 2026. Demande du porteur : un bouton « Préférences » à côté de l'import, pour
que l'IA adapte les montages aux goûts de l'utilisateur (cadrage, audio, contenu), avec des
préférences gardées dans le compte et modifiables pour une seule vidéo ; puis un Brand Kit.

## Décisions du porteur (18/11)
- Préférences d'abord, Brand Kit ensuite (il réutilisera la même base : compte, réglages par vidéo).
- **Musique de fond et effets sonores : reportés** (aucune source légale et gratuite par API ; Pixabay
  n'a pas d'API pour la musique). La section Audio propose ce qui existe ou sera intégré.
- Brand Kit : introduction et conclusion en **cartons générés** (logo + texte sur la couleur, 1 à 2 s),
  pas de vidéos importées.
- **Un seul endroit** pour les réglages de montage : la fenêtre Préférences. Paramètres › Montage
  n'est plus qu'un lien qui l'ouvre.

## Étape 1 (faite le 18/11) : la base
- **Fenêtre** `src/components/preferences/PreferencesDialog.tsx` : bouton « Préférences » à côté
  de « + Importer » (cadre de l'accueil) et dans Paramètres › Montage. Onglets Audio (silences et
  intensité, volume harmonisé) et Contenu (sous-titres et couleur du karaoké, accroche affichée et
  durée Tout le clip / 3 s / 5 s, B-Roll, analyse visuelle). Tout s'applique dès le changement.
  Lignes partagées avec Paramètres : `src/components/ui/SettingRow.tsx`.
- **B-Roll** : l'interrupteur sous le cadre de l'accueil est retiré (fichier BrollToggle supprimé) ;
  le réglage est dans Préférences › Contenu, avec la recommandation ; fonctionnement inchangé
  (`brollAuto`, clips marqués « à illustrer », useAutoBroll).
- **Deux familles de préférences** (`src/lib/preferences.ts`) : l'affichage (langue, thème,
  animations, contraste, notification) reste propre à chaque appareil ; le **montage**
  (`EDITING_KEYS`) suit le compte. Valeurs relues toujours contrôlées (`cleanEditing`).
- **Compte** : table `editing_preferences` (une ligne par compte, RLS, migration
  `20261118090000_preferences_montage.sql`), `src/lib/cloud-preferences.ts`,
  `src/state/preferences-sync.tsx` (sous AuthProvider). À la connexion, le compte fait foi ; compte
  vide → les préférences du navigateur y sont envoyées ; ensuite chaque changement part au compte
  une seconde après le dernier. Sans compte : le navigateur seul. Table absente : rien ne casse
  (le navigateur reste la référence, message dans la console).
- **Réglages par vidéo** (onglet « Cette vidéo », visible quand des vidéos sont ajoutées et pas
  encore analysées, ou qu'un projet est ouvert) : seuls les réglages qui diffèrent sont gardés
  (`changeOverride`), avec « Propre à cette vidéo · Rétablir » et « Tout rétablir » ; point orange
  sur le bouton. Avant l'analyse ils accompagnent le fichier (`lib/video-preferences.ts`), puis
  passent au projet (`ProjectState.prefsOverride`), gardé dans l'historique et dans le compte
  (champ `preferences` de `projects.data`, contrôlé à la relecture). L'accord pour l'analyse
  visuelle reste un réglage du compte (jamais par vidéo). **Les préférences générales ne sont jamais
  modifiées par ces réglages** (vérifié dans le navigateur le 18/11).
- **Effet** : `useEditingPreferences` (préférences générales + réglages de la vidéo) est lu à la
  création des clips (`useMomentClips` → `clipFromMoment` : silences, volume, sous-titres, accroche
  `hookPrefs`, B-Roll). Studio : durée d'accroche 3 s ou 5 s ajoutée.
- Tests : `tests/preferences.test.ts` (valeurs par défaut, contrôle, réglages par vidéo, connexion,
  accroche, projet dans le compte).

## Étape 2 (faite le 18/11) : les styles de cadrage
- **Styles** (noms de la capture d'Opus Clip, demandés par le porteur) et compositions du moteur
  (`src/lib/montage/framing.ts`) : Fill = `full` ; Fit = `fit` et `square` ; **Split = `duo`**,
  **Three = `trio`**, **Four = `quad`** (nouveaux, une case par personne) ; Screen Share et
  Gameplay = `split` (webcam en haut, écran en bas), Gameplay pour un live avec webcam, Screen Share
  pour les autres vidéos.
- **Préférences** `framingPreferred` (« auto » ou un style : indication) et `framingExcluded`
  (obligatoire), dans le compte et par vidéo comme les autres. Fill et Fit jamais exclus ensemble
  (`cleanExcluded`, bouton désactivé), un style préféré exclu redevient « auto ».
- **Moteur 16** (`MONTAGE_ENGINE`, les montages automatiques existants sont refaits une fois) :
  `decide(traits, start, end, framing)`. Personnes à l'image = visages d'au moins 60 % de la taille
  du plus grand (décor écarté), de gauche à droite (trio : la plus grande en haut). Duo / trio / quad
  possibles seulement si le plan montre exactement 2 / 3 / 4 personnes du début à la fin, jamais en
  live ; une case = tête et épaules (3,2 hauteurs de visage), cadre fixe par plan (médiane). Notées
  comme les autres (chaque visage visible et lisible ; adéquation 0,9). Style exclu : jamais choisi ;
  style préféré : +0,15 par pas (gagne quand il convient, la raison affichée le dit) ; en live, il
  passe devant s'il est possible ; rien de permis possible : image entière, sinon plein cadre.
  Préférences dans la clé des montages gardés (`framingKey`) : un autre réglage = un autre calcul.
- **Partout où un montage est lancé** : clips (useAutoMontage), page Résultats, export (si le clip
  n'est pas encore monté), recalcul du studio : préférences de la vidéo (générales + propres).
- **Rendu** (`render.ts`, aperçu et export) : cases `PEOPLE_CELLS` (`geometry.ts`), traits fins entre
  elles ; accroche automatique sur le trait du milieu (`overlays.ts` › `hookSplitLayout`).
  **Vérifié dans le navigateur** (page d'essai temporaire, supprimée) sur des images réelles.
- **Studio** : le plan propose Split / Three / Four quand le moteur y a repéré ce nombre de
  personnes (`retarget` garde les personnes pour pouvoir y revenir) ; pictogrammes dans `VerticalFrame`.
- **Fenêtre** : onglet **Cadrage** (premier onglet), une rangée de 8 cartes illustrées (Automatique +
  7 styles) : clic = préféré, petit bouton = exclure / autoriser, description de la carte survolée
  dessous ; états distincts (préféré orange, exclu pâle et barré).
- Tests : `tests/framing.test.ts` (11) ; les 70 tests du moteur passent toujours.
- **Limite à surveiller** sur de vraies vidéos : une scène parfaitement immobile avec plusieurs
  visages peut être prise pour un live avec webcam par l'analyse (comportement d'avant), et alors
  sans duo / trio / quad. Les personnes qui parlent bougent assez pour l'éviter dans les essais.

## Étape 3 (faite le 22/11) : audio
- « Améliorer la voix » intégré (détail : `clipia-23-ameliorer-la-voix.md`) ; préférence
  `voiceCleanup` (Non / Légère / Normale, défaut Non) dans Préférences › Audio, appliquée aux
  nouveaux clips (`clipFromMoment`), modifiable par vidéo, studio (onglet Exportation) pour un clip.
- Priorité à la voix d'origine : assurée par le moteur et l'option Légère (pas de réglage en double).
- Musique de fond et effets sonores : toujours reportés (décision du 18/11).

## Cadrage : huit styles (fait le 24/11, moteur 17)
Demande du porteur : ajouter le carré aux Préférences ; les huit propositions disponibles et
réalisables dans le montage ; un repérage intelligent excellent. **Décisions du porteur (24/11)** :
Deux / Trois / Quatre **grisés** quand le plan a moins de personnes que de cases (avec la raison) ;
sans webcam repérée, Screen Share et Gameplay **indisponibles** ; Screen Share et Gameplay ont
**deux dispositions différentes** ; repérage de la personne qui parle : **oui** (étape suivante).
- **Un style = une composition** (`STYLE_OF_MODE`, `MODE_OF_STYLE` dans `lib/montage/framing.ts`) :
  Fill = `full`, Fit = `fit`, **Square = `square`** (nouvelle carte), Split = `duo`, Three = `trio`,
  Four = `quad`, **Screen Share = `screen`** (nouvelle composition : écran en haut, 55 %, personne
  de la webcam en bas, 45 %), **Gameplay = `split`** (webcam en haut, 35 % au lieu de 42 %).
  Préférences enregistrées avant : « Fit » exclu n'exclut plus le carré.
- **Personnes suivies** (`lib/montage/people.ts`, `trackPersons`) : chaque visage est rattaché à la
  personne la plus proche de l'image précédente (distance en tailles de visage) ; image ratée entre
  deux images vues = présente ; gardées si présentes au moins 40 % du plan et assez grandes (60 % de
  la plus grande) ; classées par importance (présence, taille, et parole quand elle sera mesurée).
  Le moteur choisit Split / Three / Four quand le plan montre 2 / 3 / 4 personnes suivies (plus
  besoin du bon nombre de visages sur chaque image). Les personnes sont gardées dans le plan
  (`CompositionSegment.persons`, au plus 4).
- **Studio** (panneau Montage) : les huit cadrages toujours affichés, dans l'ordre des Préférences.
  Impossible dans ce plan : grisé, et la raison au survol et sous la grille. Plus de personnes que de
  cases : les plus importantes sont gardées (Split possible avec trois personnes).
- **Webcam** : la zone montrée est rognée DANS l'incrustation, au format de sa case (`insideAspect`) ;
  l'écran évite l'incrustation entière ; la webcam entière est gardée (`Composition.webcam`).
- **Live** : le moteur garde Gameplay ; Screen Share seulement s'il est le style préféré ou choisi
  à la main. Essayé : « écran calme = Screen Share » faisait passer à tort les jeux calmes et les
  discussions (tests du moteur) ; retiré.
- Accroche : placée sur la jonction en Gameplay (comme avant) ; en haut de l'image en Screen Share.
- Tests : `tests/people.test.ts` (8) ; 546 tests passent. Vérifié dans le navigateur : Préférences
  (9 cartes), rendu des huit cadrages sur le live d'essai (page `/diagnostic`). Plusieurs personnes :
  aucune vidéo d'essai réelle, vérifié par les tests seulement.

## Personne qui parle (fait le 24/11, moteur 18)
- **Lecture des bouches** (`lib/montage/observe.ts`) : quand au moins deux visages nets (6 % de la
  hauteur, confiance 0,6) sont à l'image, l'ouverture de la bouche de chacun (quatre au plus) est lue
  par MediaPipe Face Landmarker, le modèle déjà servi pour les réactions (`face_landmarker.task`,
  rien à télécharger) : `FaceBox.mouth` = 0,6 × mâchoire + 0,4 × lèvre inférieure. Un seul visage :
  rien n'est lu (aucun temps perdu). Modèle absent : montage sans (comme avant).
- **Voix** (`analyze.ts`, `voiceAt`) : `Moment.voice` vrai quand le volume est au plus à 14 dB sous le
  niveau habituel de la parole (volume déjà mesuré pour les silences).
- **Qui parle** (`lib/montage/people.ts`, `talkingOf`) : sur environ une seconde, la personne dont
  la bouche bouge le plus, au-dessus d'un plancher (`talkMotion` 0,004) ET 1,8 fois plus que la
  suivante (`talkLead`), pendant que la voix est entendue. La comparaison entre personnes est le vrai
  critère. **Seuils mesurés le 24/11** sur les vidéos d'essai (visages de webcam) : visage immobile
  ≈ 0,001, bouche qui remue ≈ 0,006 (MediaPipe lit des valeurs faibles sur ces petits visages ; le
  premier seuil prévu, 0,05, n'aurait jamais rien repéré).
- **Personne suivie** (`activeSpeaker`) : change seulement quand une autre parle 2 images d'affilée
  (0,7 s), et dès sa première image ; avant toute parole, la première qui parle.
- **Effets** : importance (case du haut en Three, gardée en priorité en Split et Three/Four quand il y
  a plus de personnes que de cases, `PlanPerson.speaking`) ; plein écran et carré centrés sur elle,
  **coupe nette** à chaque prise de parole ; raison « Plein écran sur la personne qui parle ».
  Le choix du cadrage reste celui des mesures (un podcast à deux reste souvent en Split ; Fill
  préféré → le plein écran suit qui parle).
- Tests : `tests/people.test.ts` (12), dont un podcast simulé et les valeurs réelles mesurées ; 550
  tests passent. Vérifié dans le navigateur : lecture des bouches sur les vraies vidéos d'essai
  (page d'essai temporaire, supprimée), montage du live sans erreur.
- **Limite** : aucune vidéo d'essai à plusieurs personnes ; les seuils sont à confirmer sur un vrai
  podcast (gros visages : valeurs probablement plus fortes, la comparaison entre personnes tient).

## Étape 4 (faite le 24/11) : préférences de l'analyse IA
**Décisions du porteur (24/11)** : rythme, ton de l'accroche, émojis, formats favoris ; durée des
clips **obligatoire** (Automatique 15–45 s, Courts 15–30, Longs 30–45, Très longs 45–90) ; une
préférence changée après l'analyse s'applique aux **prochaines analyses** (rien n'est relancé seul),
avec un bouton « Relancer avec mes préférences » sur Résultats.
- **Onglet IA** (2e onglet de la fenêtre Préférences, `EditingSettings.tsx` › `AiSettings`) :
  Moments forts (durée, rythme Automatique / Posé / Dynamique, formats favoris parmi les 9 de la
  bibliothèque) et Accroche (ton Automatique / Curiosité / Information / Humour / Émotion /
  Percutant, émojis oui / non). Dans le compte et par vidéo, comme les autres (`EDITING_KEYS` :
  `clipLength`, `clipPace`, `favoriteFormats`, `hookTone`, `hookEmojis`).
- **Durée** (`CLIP_LENGTHS`, `clipSecondsOf`) : bornes envoyées à l'IA (min/maxSeconds, déjà prévues
  par le serveur, jusqu'à 600 s) et imposées par `fitMoments` ; aussi pour une analyse gardée
  (ramenée aux nouvelles bornes sans nouvel appel) et pour les clips créés depuis la recherche.
- **Indications** (`aiHintsOf`) : envoyées dans le MÊME appel Gemini (champ `hints`), seulement si
  elles diffèrent de l'automatique (sinon demande identique à avant). Serveur (`cleanHints`,
  `hintRules`) : valeurs connues seulement, consignes rédigées par le serveur (jamais recopiées) ;
  indications, jamais prioritaires sur l'authenticité ni la qualité ; les notes ne sont pas
  augmentées pour correspondre. Ton : la variante 1 de l'accroche, si c'est fidèle au passage.
  Statistique : noms des préférences utilisées dans `usage_events.details.hints`.
- **Émojis refusés** : retirés par le site à la création des clips (`clipFromMoment`, `stripEmojis`),
  même d'une analyse plus ancienne ; aucune nouvelle analyse nécessaire.
- **Relancer** : l'analyse garde la signature de ses indications (`hints`, `aiHintsKey` : rythme,
  formats, ton) ; si elle diffère des préférences actuelles, Résultats affiche « Vos préférences IA
  ont changé » et « Relancer avec mes préférences » (nouvelle analyse sans retranscrire, comptée).
- Coût : aucun appel en plus, quelques lignes de consignes ; pas de nouveau quota.
- Tests : `tests/ai-preferences.test.ts` (6) ; 556 tests passent. Vérifié dans le navigateur :
  onglet IA, enregistrement, réglage propre à une vidéo. **Pas vérifié** : une vraie analyse avec
  préférences (compte et fonction serveur redéployée nécessaires) ; code serveur contrôlé en syntaxe
  seulement (Deno absent du PC).

## Étapes suivantes (non faites)
5. **Brand Kit** : plusieurs identités (logo PNG/WebP dans le compte, couleurs, police choisie dans
   une liste fournie avec le site pour garantir l'export, styles de sous-titres et d'accroche,
   position du logo, filigrane, cartons d'introduction et de conclusion), aperçu immédiat, choix
   par projet, modification ponctuelle sans toucher au modèle.
