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
  durée Tout le clip / 3 s / 5 s, B-Roll ; l'analyse visuelle est passée le 26/11 dans le menu « Réflexion » du cadre de saisie). Tout s'applique dès le changement.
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
  elles ; accroche automatique sur le trait du milieu (`hook-placement.ts` › `autoHookPlacement`).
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

## Étape 5a (faite le 24/11) : Brand Kit, identités et logo
**Décisions du porteur (24/11)** : Brand Kit en trois étapes (5a logo, 5b couleurs et police sur les
sous-titres et l'accroche + filigrane, 5c cartons d'introduction et de conclusion) ; logo dans l'un
des **4 coins**, taille et opacité réglables ; marche **sans compte** (navigateur), comme les
préférences ; la **police** est choisie à l'étape 5b (inutile avant).
- **Onglet « Brand Kit »** (3e onglet de la fenêtre Préférences, `BrandSettings.tsx`) :
  - **Identité utilisée** : « Aucune » ou une des identités (vignette du logo). C'est une préférence de
    montage (`brandKit` dans `EDITING_KEYS`) : générale, ou propre à une vidéo (onglet « Cette
    vidéo »), donc gardée avec le projet. La première identité créée est utilisée d'office.
  - **Mes identités** (préférences générales seulement) : nom, logo (« Choisir un logo », Remplacer,
    Retirer), place (4 coins, « En haut à droite » par défaut), taille (Petit / Moyen / Grand),
    opacité (30 à 100 %, 90 % par défaut), couleurs principale et secondaire (gardées ; appliquées
    à l'étape 5b), suppression par double clic ; aperçu immédiat sur un clip 9:16 schématique.
    10 identités au plus.
- **Logo** (`lib/brand/logo.ts`) : PNG, WebP ou JPEG choisi, redessiné et réduit à 512 px au plus,
  gardé en WebP (PNG si le navigateur ne sait pas) dans l'identité elle-même : **pas d'espace de
  stockage Supabase** (le message du 24/11 en annonçait un : finalement inutile, plus simple).
  Seules ces images sont relues (`isBrandLogo` : ni SVG, ni lien vers un autre site).
- **Sur les clips** : posé par `drawOverlays` (même fonction pour l'aperçu du studio, de Résultats
  et l'export), sous l'accroche et les sous-titres, par-dessus les B-Roll. Place
  (`logoRect`, `lib/brand/kit.ts`) : cadre de 18 / 25 / 33 % du petit côté de l'image, hauteur au
  plus 70 % de la largeur du cadre (un logo carré ne devient pas énorme), marge de 5 %. Un clip avec
  logo passe par le rendu image par image à l'export. Changer d'identité ou la modifier refait
  l'export (le fichier gardé pendant la visite n'est pas réutilisé).
- **Garde** (`state/brand.ts`) : navigateur (IndexedDB `clips-studio-brand`, les logos y tiennent
  mieux que dans localStorage) et compte (table `brand_kits`, migration
  `20261124120000_brand_kit.sql`, RLS, 400 Ko et 10 identités au plus par compte). À la connexion,
  le compte fait foi ; les identités créées sans compte dans ce navigateur y sont ajoutées ; celles
  d'un autre compte ne sont plus montrées. Chaque changement est envoyé une seconde après le dernier.
- Tests : `tests/brand-kit.test.ts` (6) ; 562 tests passent. Vérifié dans le navigateur (sans
  compte) : création, logo, aperçu qui suit la place, suppression (l'identité utilisée revient à
  « Aucune »), et **export réel 1080 × 1920** d'un extrait de `test-parole.mp4` avec le logo en haut à
  droite, sans chevaucher l'accroche. **Pas vérifié** : le compte (migration à lancer), l'aperçu du
  studio et de Résultats sur un vrai projet, le réglage « Cette vidéo ».
- **À valider** : tailles et marges du logo ; un logo en haut peut toucher une accroche très large,
  un logo en bas peut toucher les sous-titres ou l'interface de TikTok.

## Étape 5b (faite le 24/11) : Brand Kit, police, couleurs et filigrane
**Décisions du porteur (24/11)** : 8 polices ; accroche sur un **bandeau de la couleur principale**
(texte noir ou blanc, le plus lisible) ; karaoké : **pastille de la couleur principale**, texte blanc
inchangé, une couleur choisie à la main dans le studio pour un clip reste prioritaire ; filigrane :
**texte fixe**, en bas au centre, désactivé par défaut.
- **Polices** (`BRAND_FONTS`, `lib/brand/kit.ts`) : TikTok Sans (celle d'avant, par défaut),
  Montserrat, Poppins, Inter (graisse 800), Bebas Neue, Anton, Archivo Black, Luckiest Guy (une seule
  graisse, 400). Toutes libres (OFL ; Apache pour Luckiest Guy), déclarées dans `app/layout.tsx`
  avec `next/font` : servies par le site (l'export est identique à l'aperçu), rien n'est téléchargé
  tant qu'une identité ne les utilise pas. La police de l'identité passe devant TikTok Sans (un
  caractère qui lui manque, un émoji par exemple, est pris dans les suivantes). Elle sert aux
  sous-titres (tous les styles), à l'accroche et au filigrane. Les sous-titres viraux gardent leurs
  couleurs selon le sens.
- **Couleurs** (`brandOverlayOf`, `lib/brand/logo.ts`) : principale = bandeau de l'accroche (texte
  `textOn`) et pastille du karaoké (`highlightColor` : couleur du clip, sinon celle de l'identité,
  sinon l'orange habituel). Secondaire : gardée, pas encore utilisée.
- **Filigrane** (`drawWatermark`, `lib/video/overlays.ts`) : texte de 30 caractères au plus (souvent
  « @pseudo »), blanc à 55 %, ombre douce, 3,4 % du petit côté de l'image, à 6 % du bas, centré ;
  jamais plus large que 80 % de l'image.
- **Partout pareil** : `drawOverlays` reçoit tout ce que l'identité change (`BrandOverlay`) et la
  police (`useActiveOverlayFace`, ou `font` pour l'export) : aperçus du studio et de Résultats,
  cadres de déplacement de l'accroche et des sous-titres (`OverlayHandle`, même police : le cadre
  colle au texte), export.
- **Onglet Brand Kit** : choix de la police (8 vignettes « Abc 123 » dans leur police), filigrane
  (interrupteur et texte), explication des couleurs ; l'aperçu 9:16 est maintenant dessiné par
  `drawOverlays` (vraie accroche, vrais sous-titres en karaoké, logo, filigrane).
- Tests : `tests/brand-kit.test.ts` (8 au total) ; 564 tests passent. Vérifié dans le navigateur
  (sans compte) : aperçu (Bebas Neue, bandeau et pastille violets, logo), puis **export réel
  1080 × 1920** d'un extrait de `test-parole.mp4` : accroche, karaoké, logo et filigrane « @clipsstudio »
  en Bebas Neue, comme l'aperçu. **Pas vérifié** : un vrai projet dans le studio (compte), les
  autres polices à l'export (même chemin que Bebas Neue).
- **À valider** : la liste des polices, la place et l'opacité du filigrane (en bas, il peut toucher
  l'interface de TikTok).

## Étape 5c (faite le 24/11) : cartons d'introduction et de conclusion
**Décisions du porteur (24/11)** : les deux cartons, chacun avec son interrupteur, **désactivés par
défaut** (l'introduction avec un avertissement : elle retarde l'accroche et peut coûter des vues) ;
durée au choix **1 / 1,5 / 2 s** (1,5 s par défaut, la même pour les deux) ; **fond de la couleur
principale, texte de la couleur secondaire** (noir ou blanc si le contraste est inférieur à 3).
- **Carton** (`drawCard`, `lib/brand/card.ts`) : fond plein, logo au centre (55 % de la largeur et
  22 % de la hauteur au plus), texte dessous (40 caractères, 3 lignes au plus, police de l'identité).
  Texte vide : logo seul ; sans logo ni texte : le nom de l'identité. Animation de 0,4 s (logo qui
  rebondit, texte qui glisse), puis image fixe. Silence pendant les cartons.
- **Export** (`withCards`, `withCardSilence`, `lib/video/export-clip.ts`) : dans le même encodage,
  le carton d'introduction avant la première image, tout le clip (image et son) décalé d'autant,
  la conclusion après la dernière image (même si elle tombe dans un passage retiré). Peu d'images en
  mémoire (`cardFrames` : la cadence de la vidéo, 30 images/s au plus, pendant l'animation, puis une
  image toutes les 0,5 s). Le son passe toujours par le traitement quand il y a un carton.
- Les cartons **allongent la vidéo** (jusqu'à 4 s) et n'apparaissent pas dans l'aperçu du studio ni
  de Résultats (ni dans la durée affichée) ; ils sont montrés dans l'onglet Brand Kit (petits aperçus
  sous celui du clip). Changer un carton refait l'export (signature de l'identité).
- Tests : `tests/brand-kit.test.ts` (11 au total) ; 567 tests passent. Vérifié dans le navigateur
  (sans compte) : **export réel** d'un extrait de 3 s avec les deux cartons de 1,5 s : 6,0 s, image et
  son de même durée, silence pendant les cartons, son du clip aligné à 0 ms près ; avec deux passages
  retirés (dont un à la fin) : 4,2 s comme attendu, image et son de même durée.
  **Pas vérifié** : un vrai projet (compte), la lecture du fichier sur un téléphone et sur TikTok.

## Étapes suivantes (non faites)
Brand Kit terminé (5a, 5b, 5c). Ensuite : modification ponctuelle d'un clip sans toucher au modèle.
