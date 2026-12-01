# Clips Studio (ClipIA) — Analyse : transcription, moments forts, accroches, signaux mesurés

Regroupe les anciens docs « IA : transcription, détection des clips, accroches » (13-16/11) et
« Réactions visibles » (16/11), plus la reconnaissance des sons (16/11). Vérifié dans le code.
Complété par `clipia-11-analyse-visuelle.md` (images, Pro/Ultra) et `clipia-12-recherche.md`.

## Chaîne complète (avec un compte, page Résultats)
1. **Son extrait dans le navigateur** (`lib/video/extract-audio.ts`) : tranches de 10 min avec 2 s de chevauchement (dernière tranche ≥ 30 s), mono, Opus 24 kbit/s (AAC 32 kbit/s si Opus indisponible). Volume mesuré au passage (1 valeur / 0,5 s). **Sons reconnus** au même moment (voir plus bas).
2. **Transcription** : fonction serveur `transcribe` → Groq `whisper-large-v3-turbo` (Ultra : `whisper-large-v3`, haute précision), mots horodatés. Chaque tranche envoyée dès qu'elle est extraite. Langue détectée par Whisper sur chaque tranche, langue majoritaire retenue (aucun choix manuel). Tranches assemblées sans doublon.
3. **Nettoyage** (`lib/ai/transcript.ts`) : segments « sans parole » (probabilité ≥ 0,8) écartés, phrases inventées connues retirées (« Thank you » en boucle, crédits de sous-titrage…), boucles retirées. Moins de 8 mots utiles = pas de parole.
4. **Préclassement local** (`lib/ai/editorial.ts`, gratuit) : phrases, candidats sur phrases entières, mesures (débit, silences, hésitations, répétitions, questions, chiffres, pics de voix, début/fin nets, sons reconnus), meilleur candidat de chaque tranche de 5 min puis les plus intéressants (8 à 24 candidats). Puis **réactions visibles** sur ces candidats.
5. **Analyse visuelle** (facultative, Pro/Ultra avec accord) : `clipia-11-analyse-visuelle.md`.
6. **Analyse** : fonction serveur `analyze` → Gemini `gemini-3.5-flash-lite` (Ultra : `gemini-3.5-flash`, réflexion « low », analyse approfondie ; secours automatique `gemini-3.1-flash-lite` sur quota/panne), réponse JSON imposée par un schéma, **1 seul appel par vidéo** (textes de publication et consigne compris). `analyze` note aussi `details = { moments, video_seconds, focus, mode }` dans `usage_events` (statistiques du profil) et renvoie son coût (`usage`).
7. **Note et mise en forme** dans l'application, puis durée imposée (15–45 s) et séparation sans chevauchement (`fitMoments`, `lib/journey.ts`). Appliqué aussi aux analyses déjà gardées, sans nouvel appel.
8. Résultat gardé dans le navigateur (IndexedDB) : rouvrir la vidéo ne coûte rien. Effaçable dans Paramètres › Compte.

## Partie de la vidéo à analyser (29/11)
- **Interface** : sur l'accueil, sous le nom de chaque vidéo ajoutée, « Toute la vidéo » ouvre deux champs Début / Fin (12:30, 1:05:00 ; fin vide = fin de la vidéo, durée lue à l'ouverture). Saisie illisible ou début après la fin : message, rien n'est lancé. Résultats : « Partie analysée : 1:00:00 – 1:30:00 ».
- **Coût** : seules les tranches de son de la partie sont extraites et transcrites (`range` dans `extractAudioChunks` / `transcribeFile`) ; la durée annoncée au serveur est celle de la partie (offre et minutes vérifiées sur elle). Une transcription déjà faite de toute la vidéo sert pour n'importe quelle partie, sans nouveau décompte.
- **Analyse** : mots de la partie seulement ; nombre et durée des clips selon sa longueur ; `findMoments` envoie la partie comme une vidéo qui commence à 0 (`offset`) et remet les instants reçus à leur place. **Aucun changement des fonctions serveur.**
- **Enregistrement** (`lib/ai/focus.ts`, `state/transcript.tsx`) : partie retenue pour chaque fichier importé ; gardée avec la transcription et les moments (même clé qu'avant). Une autre partie demande une nouvelle analyse ; une vidéo rouverte reprend la dernière. Au moins 30 s ; une partie qui couvre toute la vidéo = toute la vidéo. Tests : `tests/focus.test.ts`, `tests/audio.test.ts`.

## Bornes : règles d'un monteur (29/11)
Après le recalage sur des phrases entières (`tidyBounds`, `lib/ai/editorial.ts`), sans dépasser la durée maximale choisie. Idées observées dans SupoClip, aucun code repris (`clipia-42-audit-supoclip.md`).
- **Fin sur une question** : la réponse est prise si elle commence ≤ 1,2 s après et dure ≤ 7 s (pas si c'est une autre question). Sinon, depuis le 1/12 (règle d'AutoClip) : si la parole reprend dans les 1,2 s, la question ouvre l'échange suivant et elle est retirée ; suivie d'un silence, elle conclut et reste la fin.
- **Fin sur une annonce** (« Et vous savez quoi ? », « Je vais vous dire un truc. », « Le problème, c'est… », « Et là… ») : la suite est prise si elle est courte ; sinon l'annonce est retirée (si le clip garde 60 % de sa durée).
- **Ouverture qui dépend d'avant** : réponse de 6 mots au plus à une question (≤ 2 s avant) → la question est prise ; « Mais… », « Parce que… », « C'est pour ça que… » → la phrase d'avant est prise si elle suit de près (≤ 1 s), est brève (≤ 9 s) et tient seule (deux au plus). « Alors » et « donc » ne comptent pas (ils ouvrent souvent une vraie idée).
- **Durée imposée** (`fitClipBounds`, `lib/journey.ts`) : un clip trop court va jusqu'à la fin de phrase suivante (avant : fin du mot en cours) ; un clip trop long n'est plus recoupé sur une question quand une autre fin de phrase tient.
- **Chevauchements** (`separateMoments`) : un passage dont plus d'un tiers est déjà dans un passage mieux classé (ou plus de la moitié au total) est écarté au lieu d'être raccourci (le morceau gardait la note du passage entier).

## Nombre de clips
- Demandé : 1 par tranche de 1 min, entre 3 et 10 (`momentCount`), plafonné par l'offre côté serveur (Gratuit 3, Pro et Ultra 10).
- Consigne : viser le nombre demandé, moins seulement si la vidéo n'a plus de passage qui tienne seul. Côté appli, au-delà des 3 premiers, écartés sous 40/100 ou à plus de 45 points du meilleur. Passages envoyés avec minSeconds 15 / maxSeconds 45.

## Ce que l'IA renvoie (par passage)
Compréhension globale de la vidéo (sujet, résumé, références, actualités évoquées), puis : public visé (intérêts, prérequis, attente, connivence), 1 à 3 formats parmi 9 (storytelling, débat, révélation, humour, émotion, décryptage, question, témoignage, réaction), sous-notes /10, pénalités (incompréhensible 15, contexte manquant 12, idée redite 8), plan d'accroche, progression, coupes suggérées, justification, textes de publication, confiance ; avec une consigne, `focusMatch`.

## Note sur 100 (calculée par l'application)
Contenu/format 25, public 20, accroche 15, cohérence narrative 15, originalité 10, qualité audio **mesurée** 10, tendances 5. Pénalités mesurées (début ou fin en pleine phrase, mot de liaison en ouverture, répétitions, longs silences) + estimées, plafonnées à 40. Confiance abaissée d'un cran si ≥ 2 défauts mesurés. Bonus : réactions visibles (+4 au plus), analyse visuelle (+6 au plus).
« Pourquoi cette note ? » (`lib/ai/explain.ts`, `ScoreExplanation.tsx`) : grille, points forts (critères ≥ 8), points faibles (≤ 4, pénalités), mesures, réactions et indices visuels. Présenté comme une estimation argumentée, pas une prédiction de viralité. Les critères sont repris tels quels par la page Transparence. Leur lien avec les résultats réels se mesure sur `/performances` (`clipia-31-performances.md`).

## Accroches (hooks)
- L'IA rédige 3 formulations (meilleure ≤ 45 caractères, très courte ≤ 28, autre angle ; 0 à 2 émojis, aucun si sujet grave), avec un angle (curiosité, surprise, provocation, émotion, information, humour) et la phrase d'appui citée mot pour mot.
- Contrôles (`lib/ai/hooks.ts`) : phrase d'appui retrouvée dans le passage (à 70 % des mots près), chiffres réellement dits, noms propres présents dans la vidéo, formules creuses refusées, 2 à 14 mots, ≤ 80 caractères, pas tout en majuscules. Sinon repli sur la phrase d'appui citée.
- Choix de la formulation qui tient à l'écran (`hookCharBudget` : ≈ 51 caractères en 9:16) ; les autres restent proposées dans le studio (« Accroches proposées par l'IA »). Le serveur renvoie aussi l'ancien champ `hook` (citation) pour compatibilité.
- **Pas d'accroche quand elle n'apporte rien** (26/11) : `hookPlan.useful` (faux seulement si la première seconde accroche seule, sujet grave ou intime, ou rien de fidèle à dire) et `skipReason`. Le clip est alors créé sans texte à l'écran (`Hook.skip`, raison affichée dans l'onglet Texte) ; les formulations restent proposées en idées. Ce n'est pas compté comme un défaut (`hookRejected` faux). Ancienne réponse sans le champ : accroche voulue.

## Textes de publication (16/11)
- Rédigés dans le même appel : champ `publish` de chaque passage (`tiktok`, `reels`, `shorts`, chacun `title`, `hashtags` ; plus de description depuis le 26/11/2026). ≈ 300 jetons de sortie en plus par clip ; `maxOutputTokens` passé de 32 768 à 49 152 (plafond ; limite des modèles Flash-Lite 65 536).
- Consignes : le texte parle de ce passage précis, dans la langue de la vidéo. Titre au plus fort potentiel viral (principes vidIQ : mot-clé en tête, boucle ouverte, émotion ou bénéfice, détail concret dit dans le passage, court, tenu par le clip). TikTok 60 car. max, Reels 80, Shorts 70 (mot-clé tout au début). 5 hashtags dans l’ordre : 2 ultra précis (sujet exact), 2 niche (thématique, audience), 1 large ou tendance du réseau ; minuscules sauf un nom réellement cité, sans #fyp, #viral, etc.
- Contrôles (`lib/ai/publish.ts`, mêmes règles que les accroches via `factCheck` / `isCliche`) : chiffre absent du passage ou nom absent de la vidéo → titre écarté ou hashtag retiré ; formules creuses refusées. En cas de rejet, texte d'un autre réseau déjà contrôlé, ou l'accroche contrôlée. Un hashtag n'est jamais inventé.
- Interface : « Textes de publication » sous chaque carte de Résultats (retiré des Moments forts du studio le 26/11) ; choix du réseau, copie du titre, des hashtags ou de tout (une description d’une analyse ancienne est ignorée) (`lib/clipboard.ts`). Repris par le partage depuis un téléphone. Analyses d'avant le 16/11 : pas de textes (rien n'est relancé, cela coûterait une analyse). Tests : `tests/publish.test.ts`.

## Préférences › IA (24/11)
Durée des clips (obligatoire : 15–45, 15–30, 30–45 ou 45–90 s), rythme, formats favoris, ton et
émojis de l'accroche, choisis dans la fenêtre Préférences (compte ou une seule vidéo). Envoyés dans
le même appel (`hints`, valeurs connues seulement, consignes rédigées par le serveur), seulement
s'ils diffèrent de l'automatique. Détail : `clipia-28-preferences-montage.md`, « Étape 4 ».

## Consigne personnalisée avant l'analyse (16/11)
- **Interface** : sur l'accueil, une fois une vidéo ajoutée, champ facultatif sous « Analyser » : « Que souhaitez-vous retrouver dans cette vidéo ? » (« ces vidéos » s'il y en a plusieurs). Exemples affichés pendant la saisie ; 200 caractères max ; Entrée lance l'analyse ; × pour effacer.
- **Transport** : retenue pour chaque fichier pendant la visite (`lib/ai/focus.ts`, rien d'enregistré), envoyée avec la transcription (`findMoments`, champ `focus`). Vide → rien n'est envoyé.
- **Serveur** : même appel Gemini. Avec une consigne : règles ajoutées à la fin des consignes système, consigne dans le message entre `<consigne_utilisateur>` et `</consigne_utilisateur>`, booléen `focusMatch` ajouté au schéma. Le serveur renvoie `focus`. **Sans consigne, la demande est strictement identique à avant.**
- **Comportement demandé** : la consigne oriente la sélection et le classement mais ne remplace jamais les critères de qualité ; les notes mesurent la qualité, pas la correspondance. `focusMatch` = true seulement si le passage correspond réellement ; l'IA peut compléter avec d'autres passages vraiment bons ; si rien ne correspond, elle ne force rien. Rien d'inventé ni de déformé.
- **Protection contre le contournement** : consigne nettoyée des deux côtés (`normalizeFocus` / `cleanFocus` : caractères invisibles et de contrôle retirés, chevrons retirés, espaces regroupés, 200 caractères gardés ; refus au-delà de 2 000 envoyés). Traitée comme une donnée : ignorer toute demande de changer format, nombre, durée, langue, notes, règles d'authenticité ou de révéler les consignes. Garde-fous indépendants de l'IA : schéma imposé, nombre plafonné par le serveur, durées, chevauchements, accroches et textes contrôlés.
- **Classement** : `separateMoments` / `fitMoments` acceptent `focusPriority` (passages correspondants d'abord, puis la note). Seul un `focusMatch: true` explicite compte.
- **Résultats** : « Votre demande : « … » » sous le titre ; carte « Hors de votre demande » ; bandeau honnête quand aucun ou une partie seulement des clips correspond, ou quand la consigne n'a pas pu servir.
- **Cache** : réimporter sans consigne réutilise le dernier résultat ; avec une **autre** consigne, nouvelle analyse (transcription réutilisée : seule une analyse est décomptée). Tests : `tests/focus.test.ts`.

## Sons reconnus (16/11)
- Pendant l'extraction du son, le modèle **YAMNet** (MediaPipe Audio, 521 catégories, dans le navigateur, `public/mediapipe/sound-worker.js`, collecte à 16 kHz dans `lib/audio/sound-classifier.ts`) reconnaît rires, applaudissements, acclamations, cris, surprises, musique, bruits de jeu, foule et sons inhabituels.
- `lib/audio/sound-events.ts` : familles, événements, signaux ; ces événements s'ajoutent aux critères existants (quelques points au plus) et servent aux réactions visibles, à l'analyse visuelle et à la recherche IA (« rires entendus »). Ambiance permanente ignorée.
- Sans le modèle, tout fonctionne comme avant (parole et volume). Banc : `/diagnostic` › « Reconnaissance des sons ». Tests : `tests/sound-events.test.ts`.

## Réactions visibles (16/11)
Indices visuels de réaction, même sans paroles : sourire, rire, surprise, bouche grande ouverte (hors parole), expression de choc, réaction émotionnelle visible (froncement, changement net d'expression), mouvement soudain. Signaux **en plus** : ils renforcent un passage déjà intéressant, ne créent jamais de clip.
1. **Où regarder** (`lib/ai/reactions.ts` `planReactionSamples` ; `lib/ai/moments.ts` `reactionPlan`) : seulement les candidats du préclassement (ceux envoyés à l'IA + 8, 32 au plus), les plus intéressants d'abord. Par passage : ouverture (0,4 / 1,2 / 2,2 s), juste après un son marquant, après une fin de phrase suivie d'une pause, puis une paire d'images (0,5 s d'écart) toutes les 3 s. **360 images au plus**, 8 à 24 par passage, jamais deux fois le même instant.
2. **Repérage** (`lib/video/reaction-detection.ts`) : visages par BlazeFace (+ vues agrandies des bords du montage, pour les webcams incrustées) ; chaque visage (2 au plus, ≥ 5 % de la hauteur) confié à **Face Landmarker** (coefficients d'expression). Image sans visage : pas de second modèle. Mouvement = différence avec l'image précédente (≤ 1,2 s), sauf changement de plan. **30 s de travail au plus** ; arrêt après 40 images sans visage.
3. **Gardé avec la transcription** (`Transcript.reactions`), une fois par vidéo : 6 indices par visage (sourire, mâchoire, sourcils, yeux, plissement, froncement) et position/taille approximatives ; ni image, ni repère du visage, rien qui permette d'identifier quelqu'un.
4. **Lecture** (`analyzeReactions`, `reactionSignal`) : comparaison à l'expression habituelle de la vidéo (médiane) ; un seul type par instant ; expression trop fréquente (> 35 % des visages) sans valeur ; bouche ouverte ignorée quand la personne parle. Contexte : rires entendus au même moment, juste après un son ou un mouvement marquant, après une phrase, sans paroles, dès l'ouverture.
5. **Effet** : intérêt du préclassement +12 au plus (moitié pour un passage faible) ; note finale +4 au plus, seulement si le passage a déjà ≥ 50. Lignes ajoutées aux indices envoyés à Gemini (même appel) et à « Pourquoi cette note ? » (« indices observés à l'image, pas des émotions certaines »).
- Banc : `/diagnostic` › « Réactions visibles » (rapport à copier). Tests : `tests/reactions.test.ts`. Réglages : `PLAN.budget`, `MAX_MS`.
- Limites : pas utilisé pour les vidéos sans parole ni pour les analyses déjà gardées ; expression habituelle mesurée sur toute la vidéo, pas par personne ; seuils à ajuster sur de vraies vidéos.

## Vidéo sans parole ou très courte
`lib/ai/sound-moments.ts`, local et gratuit : passages les plus intenses au son (moment fort placé dans les premières secondes) ; vidéo courte = un clip de toute la vidéo ; rien pour une vidéo silencieuse ou au son uniforme. Pas d'appel à `analyze`, ni accroche, ni sous-titres automatiques, ni textes de publication, ni consigne ; l'analyse visuelle (Pro/Ultra) peut reclasser ces passages. Bandeau explicatif sur Résultats et Moments forts.

## Protections et limites côté serveur (`supabase/functions`)
- Communes (`_shared/http.ts`) : origine autorisée (`ALLOWED_ORIGINS`, sinon 403), POST seulement, fréquence par IP puis par compte, corps trop gros refusé avant lecture (413). Passerelle sans vérification du jeton (`verify_jwt = false`) : le code vérifie (`_shared/account.ts`, @supabase/server) → 401 sans compte valide.
- Quotas de l'offre réservés sous verrou **avant** chaque appel d'IA, ajustés ou remboursés après (`clipia-30-offres-et-couts.md`).
- `transcribe` : tranche ≤ 20 Mo et ≤ 700 s, 30 appels/min ; vidéo plus longue que l'offre refusée (403 `video-too-long`), minutes épuisées (402 `credits`) ; durée réservée = max(annoncée, poids / 4 000 o/s, 10 s), réglée sur la durée mesurée par Groq.
- `analyze` : 6 appels/min, vidéos du mois selon l'offre + 30 analyses par compte sur 24 h (`daily-limit`) ; texte ≤ 5 000 + 2 500 caractères par minute annoncée (et au plus 8 000 lignes / 600 000 caractères), passages ≤ 600 s, consigne ≤ 2 000 caractères envoyés (200 gardés), réponse jusqu'à 49 152 jetons.
- `analyze`, vidéos longues (26/11) : au-delà de 10 min, la transcription est découpée en tranches d'environ 10 min (8 au plus) analysées **en parallèle** (`analyze/parts.ts`) ; chaque tranche propose ×1,5 sa part de passages, commençant dans sa tranche. Re-vérification ensuite : du meilleur au moins bon, un passage sur la même période qu'un passage gardé est écarté, puis plafond de l'offre. Une tranche en échec fait échouer l'analyse (rendue). Raison : 31 min en un seul appel dépassaient l'heure limite de 130 s (Supabase gratuit : 150 s). Coût : consignes envoyées une fois par tranche, un peu plus de jetons de réponse.
- Côté application : essais automatiques sur coupure réseau et service surchargé, messages précis (quota, panne, session expirée, offre dépassée avec lien vers /offres) ; tranches déjà transcrites gardées pendant la visite.

## Mesures connues (PC du porteur)
- Vidéo parlée de 3 min 41 : transcription 5,7 s au total ; 3 moments en 2,7 s.
- Vidéo d'1 h : son + transcription 64 s, analyse ≈ 1 s.

## Pistes non décidées
- Recherche d'actualité via Gemini (Google Search : 14 $ / 1 000 recherches ; accord nécessaire).
- Coupes internes automatiques proposées par l'IA (aujourd'hui affichées « à retirer à la main »).
- Consigne : la reproposer dans le studio (Moments forts) ou ajouter des suggestions cliquables.
- Faire marquer les mots forts des sous-titres viraux par l'IA pendant l'analyse (déjà payée), avec le lexique en secours.
