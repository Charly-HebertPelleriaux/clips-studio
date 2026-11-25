# Clips Studio (ClipIA) — Historique du projet

Chronologie établie le 17 novembre 2026 à partir de l'historique Git du PC et des docs. Le détail
de chaque fonction est dans son doc (voir `clipia-00-sommaire.md`) ; l'ancien état de chaque fichier
est dans Git.

## 8 novembre — premières étapes
- Premier enregistrement : studio (import, découpe, recadrage, export MP4). Passage à Next.js 16 et React 19.3 (2 failles PostCSS corrigées).
- Parcours Importer, Monter, Exporter ; accueil épuré (un bouton), phrase d'accueil, cartes de fonctionnalités ; refonte visuelle (thème unique, composants partagés).
- Phase 3 : rendu image par image, accroche, cadrage animé, moteur de sous-titres, extraction audio.
- Phase 4.1-4.2 : serveur Supabase, transcription Groq, sous-titres automatiques.

## 9 novembre — IA et comptes
- Phase 4.3 : meilleurs moments (Gemini). 4.4 : cadrage automatique sur les visages (MediaPipe). 4.5 : mesures et robustesse.
- Phase 5.1-5.4 : connexion par e-mail, limites sans compte, historique sur le compte, IA réservée aux comptes.
- Accroche + karaoké, timeline à la souris, renommer les projets ; offres Gratuit / Premium (sans paiement) ; sous-titres et accroche au style TikTok ; export toujours en 1080p.
- Moteur éditorial des moments forts ; Résultats sur un écran (Exporter, Tout exporter).

## 10 novembre — montage automatique et mise en ligne de test
- Moteur de montage automatique 9:16 (compositions adaptatives, webcam), écran partagé fiabilisé.
- Accroches rédigées par l'IA (émojis, contrôle anti-invention). Refonte des animations.
- Durcissement des droits Supabase (audit de sécurité). Préparation de la mise en ligne de test (Cloudflare Pages, https://clips-studio-e8a.pages.dev).
- Doc « Ouverture au public » (démarches et coûts).

## 12 novembre — refonte du montage
- Un clip à la fois, clips de 15 à 45 s, Exporter / Modifier, sous-titres déplaçables, correction du texte.
- Suppression automatique des hésitations et silences. Montage intelligent : changements de scène, cadrage modifiable en un clic (remplace le cadrage automatique, masqué).
- Langues FR/EN, Paramètres, Aide.

## 13 novembre — YouTube abandonné, drives
- Étapes 6.2 à 6.4 (connexion de chaîne YouTube, sous-titres YouTube) faites puis **retirées** le soir même : impossible de récupérer le fichier vidéo (règles de YouTube).
- Nouveau bouton d'import ; import depuis Google Drive, Dropbox, MEGA ; OneDrive retiré (carte bancaire exigée par Azure).
- Silences et hésitations réécrits d'après le son (moteur 2).

## 14 novembre — audit technique, diviseur de scènes
- Audit : cache IndexedDB daté et nettoyé, studio moins redessiné pendant la lecture, calculs longs mieux découpés (`yieldToMain`), transcription envoyée tranche par tranche, moteurs chargés au premier usage (805 → 582 Ko de source au démarrage), historique envoyé par lots ; code mort retiré (`ClipsBoard`, `ClipPicker`, `HookHandle`, `HeroVisual`, `oauth-retour.html`, `onedrive.ts`) ; CSP en essai.
- **Incident Git** : depuis le 10/11, `git push` échouait (9 commits restés sur le PC, site en ligne bloqué au 10/11). Résolu le 14/11 vers 19 h 35 (rebase abandonné, fusion de `origin/main` avec la stratégie « ours », puis envoi).
- Diviseur de scènes à deux niveaux (moteurs 13-14), cadrage par plan et transitions annulées (moteur 15), nouveau panneau Montage intelligent, boutons simplifiés.

## 15 novembre — qualité, offres, sous-titres viraux
- Amélioration de la qualité (netteté HD, Real-ESRGAN sur WebGPU).
- Offres Gratuit / Pro / Ultra (remplacent Premium), réservations sous verrou côté serveur, modèle d'amélioration servi par Supabase Storage.
- Sous-titres viraux et couleur du karaoké ; karaoké et viral ouverts à toutes les offres.

## 16 novembre — lot « face à OpusClip »
- Analyse concurrentielle (16 options). Audit UX : clavier, focus, priorités.
- Textes de publication et consigne personnalisée (dans l'appel Gemini existant) ; recherche dans la transcription ; export des sous-titres en SRT.
- Volume harmonisé (activé par défaut). Partage depuis un téléphone.
- Sons reconnus (YAMNet) et réactions visibles (Face Landmarker).

## 25 novembre
- **Note selon les résultats** : onglet « Étude » sur Performances et option « Noter selon vos résultats » (Préférences › IA, désactivée par défaut). Activée, les analyses suivantes utilisent les poids des critères appris des clips publiés, seulement si l'étude a prouvé qu'ils classent mieux. Étude désormais sur toutes les plateformes ensemble (vues ramenées à la médiane de chaque plateforme). Types et 582 tests au vert ; affichage connecté non vérifié dans le navigateur.
- **Performances simplifiées** : page sur un seul écran (plateforme, « À remplir » à gauche, classement par vues à droite, une phrase sur la note). Retirés : choix de l'indicateur, nuage de points, critères de la note, comparaison, pondérations, avertissements. Seuls les clips exportés sont proposés (`exportedClipIds` gardé par projet). Saisie réduite aux vues et aux dates, le reste replié ; suppression déplacée dans la fenêtre. Aide FR/EN réécrite. Types et 581 tests au vert ; affichage connecté non vérifié dans le navigateur (compte nécessaire). Anciennes versions : `archives/avant-performances-simples-2026-11-25/`.
- **Audit de la surcharge textuelle** : environ 75 textes retirés ou raccourcis en français et en anglais (explications sous les réglages, introductions de page et de section, slogans des offres, sous-titres des cartes d'Aide, infobulles qui répétaient le bouton). Gardés : prix et conditions, avertissements, confidentialité (images envoyées à Gemini, vidéo locale), conséquences des actions, erreurs. Garanties de l'accueil réduites à « vidéo gardée sur l'ordinateur ». Trois écrans de connexion harmonisés (« … demande un compte » / « Connexion gratuite, sans mot de passe »). Contenus d'Aide et de Transparence inchangés. Types et 578 tests au vert ; accueil, Offres, Aide et Paramètres vérifiés dans le navigateur ; Studio et Résultats non vérifiés à l'écran (compte nécessaire).
- **Corrections de l'audit** : appels à Gemini réunis dans `supabase/functions/_shared/gemini.ts`, avec une heure limite (130 s après l'arrivée de la demande) : une analyse trop longue est rendue au lieu d'être perdue (Supabase coupe à 150 s) ; B-Roll réservés sous verrou avant Gemini (`reserver_broll`), plus de dépassement du garde-fou par demandes simultanées ; historique : 100 projets gardés et affichés (au lieu de 30, le 31e était effacé du compte), retrait des plus anciens avant l'envoi. Test ajouté (`tests/gemini.test.ts`). Migration et redéploiement à faire (`clipia-03-a-faire.md`).
- **Lisibilité (jetons de couleur et texte)** : contrastes WCAG AA rétablis (texte ≥ 4,5:1) : gris des légendes un peu plus clair en sombre et plus foncé en clair ; en thème clair, orange plus profond (#c93512) avec texte blanc dessus (l'orange vif n'y atteignait que 2,9:1 en texte). Tailles de texte ramenées de 14 à 8 (plus de demi-pixels, arrondis vers le haut). Vérifié dans le navigateur, thèmes sombre et clair.
- **Refonte de l'interface (sobriété)** : environ 250 textes raccourcis en français et en anglais (indications, introductions, erreurs, notes), 30 textes inutilisés retirés ; accueil refait (frise d'une vidéo dont trois passages s'allument, titre sur deux lignes, garanties factuelles : export 1080p, sans filigrane, vidéo gardée sur l'ordinateur) ; salutation personnalisée et historique de visites retirés (remplacés par un lien « Reprendre » quand un projet est ouvert) ; carte « invité » de la barre latérale réduite à un bouton ; badge « La plus complète » et deux notes de bas de page des Offres retirés ; étiquettes au-dessus des titres Aide et Transparence retirées. Types, 574 tests et construction au vert. Studio et Résultats avec clips : textes revus, affichage non vérifié (compte nécessaire). Anciennes versions : `archives/avant-refonte-2026-11-24/`.

## 24 novembre
- **Paiement Stripe et programme créateur** (`clipia-34-programme-createur.md`) : aucun paiement n'existait ; ajout de Stripe Checkout (Pro, Ultra), espace client, webhooks signés et idempotents, programme créateur (codes Ultra, −5 % / 15 % pendant 12 mois, attribution définitive, commissions et régularisations, versements Stripe Connect), administration `/admin`, conditions du programme, 16 tables fermées au site. Base vérifiée par 51 scénarios dans un Postgres local (PGlite), 15 tests ajoutés, interface vérifiée dans le navigateur avec des réponses simulées. Rien d'actif tant que la mise en place n'est pas faite (interrupteur `NEXT_PUBLIC_BILLING_ENABLED`).
- **Brand Kit, étape 5c** : cartons d'introduction et de conclusion générés à l'export (logo et texte sur la couleur principale, 1 / 1,5 / 2 s, désactivés par défaut, silence pendant les cartons) ; aperçus dans l'onglet Brand Kit. Export réel vérifié dans le navigateur (durées, silence, son aligné, avec et sans passages retirés).
- **Brand Kit, étape 5b** : 8 polices fournies avec le site (sous-titres, accroche, filigrane), couleur principale sur le bandeau de l'accroche et la pastille du karaoké (la couleur choisie pour un clip reste prioritaire), filigrane texte fixe en bas au centre ; aperçu de l'onglet dessiné comme l'export. Export réel vérifié dans le navigateur (Bebas Neue, couleurs, logo, filigrane).
- **Brand Kit, étape 5a** : onglet « Brand Kit » des Préférences ; identités (nom, logo, couleurs, place, taille et opacité du logo), gardées dans le navigateur et dans le compte (table `brand_kits`, migration à lancer) ; identité choisie pour toutes les vidéos ou une seule ; logo posé sur les clips (aperçu et export). Export réel avec logo vérifié dans le navigateur ; compte non essayé.
- **Préférences de montage, étape 4 : analyse IA** : onglet IA (durée des clips obligatoire jusqu'à 45–90 s, rythme, formats favoris, ton et émojis de l'accroche), envoyé dans le même appel Gemini (aucun coût en plus), bouton « Relancer avec mes préférences » sur Résultats. Fonction `analyze` modifiée : à redéployer. Analyse réelle non essayée (compte nécessaire).
- **Personne qui parle** (moteur 18) : bouches lues par MediaPipe quand plusieurs personnes sont à l'image, comparées pendant que la voix est entendue ; la personne qui parle passe devant (case du haut en Three), le plein écran la suit avec une coupe nette. Seuils mesurés sur les vraies vidéos d'essai (le premier seuil prévu n'aurait rien repéré). Podcast à plusieurs : vérifié par tests seulement.
- **Cadrage : huit styles** (moteur 17) : Square séparé de Fit dans les Préférences ; Screen Share (écran en haut, personne en bas) distinct du Gameplay (webcam en haut sur un tiers, au lieu de 42 %) ; personnes suivies d'une image à l'autre dans chaque plan (une détection ratée ne fait plus disparaître une personne) ; studio : les huit cadrages toujours affichés, grisés avec la raison quand ils sont impossibles (« 2 personnes repérées dans ce plan (il en faut 4) », « Aucune webcam repérée ») ; webcam rognée dans l'incrustation (ne déborde plus sur le jeu). Vérifié dans le navigateur (Préférences ; rendu des huit cadrages sur le live d'essai, page de diagnostic) ; plusieurs personnes : tests seulement (pas de vidéo d'essai réelle).

## 22 novembre
- **Préférences de montage, étape 3 : audio** : « Améliorer la voix » enfin intégré (fusion du paquet de `en-attente/`), préférence « Réduire les bruits parasites » ; export réel vérifié dans le navigateur (voix intacte, bruit baissé).

## 17 novembre — prises ratées, performances, IA, profil
- Prises ratées (moteur des silences 3). Suivi des performances réelles des clips.
- « Améliorer la voix » (débruitage) : livré sous forme de paquet, PC déconnecté ; enregistré tel quel dans Git à 12 h 17, **pas intégré** (voir `clipia-23-ameliorer-la-voix.md`).
- Recherche IA. **Incident** vers 13 h 55 : migration de la recherche IA refusée (« column p.analyses_per_month does not exist ») car la migration des offres du 15/11 n'avait jamais été lancée ; la migration du 17/11 vérifie désormais ce prérequis et s'arrête avec un message clair.
- Analyse visuelle des moments forts (Pro, Ultra). Pages Profil et Transparence (enregistré et envoyé à 18 h 12).
- **Préférences de montage, étape 2 : cadrage** (18/11) : styles Fill, Fit, Split, Three, Four, Screen Share, Gameplay ; nouvelles compositions à plusieurs personnes (moteur 16) ; styles exclus jamais choisis, style préféré favorisé ; onglet Cadrage illustré. Rendu vérifié dans le navigateur.
- **Préférences de montage, étape 1** (18/11) : bouton et fenêtre Préférences (Audio, Contenu), préférences de montage dans le compte (table `editing_preferences`), réglages propres à une vidéo, accroche affichée et durée, B-Roll déplacé de l'accueil vers la fenêtre, Paramètres › Montage devenu un lien. Vérifié dans le navigateur (sans compte).
- **B-Roll automatiques, étape 4** (18/11) : B-Roll dans l'export (vidéos HD téléchargées à l'export, posées image par image, avertissement si une vidéo manque, attente des B-Roll en cours), aide. Export vérifié dans le navigateur.
- **B-Roll automatiques, étape 3** (18/11) : panneau B-Roll du studio (état et erreurs, réessayer, retirer, changer de vidéo, déplacer, durée). Cause du premier essai sans B-Roll trouvée (fonction déployée avant l'étape 2, colonne mal nommée) ; migration corrigée.
- **B-Roll automatiques, étapes 1 et 2** (soir) : option sous le cadre de l'accueil et dans Paramètres (désactivée par défaut, Pro et Ultra) ; Pexels écarté (plus de clé API), Pixabay seul ; fonction serveur `broll` (Gemini choisit les passages sur le texte des clips, Pixabay fournit les vidéos, cache 24 h) au lieu d'un ajout à l'analyse (qui aurait coûté une analyse pour les vidéos déjà analysées) ; choix automatique de la vidéo et aperçu dans le studio. Étapes 3 (studio) et 4 (export) à faire.
- **Nouvelle page d'accueil** (soir, après les Paramètres) : sur le modèle des sites d'IA, un cadre de saisie permanent au centre (vidéos en pièces jointes, consigne, « + Importer », flèche d'envoi) ; les trois étapes du bas de page (Extraction, Montage, Exportation) sont retirées. Anciennes versions dans `archives/avant-accueil-2026-11-17/`.
- **Refonte de la page Paramètres** (soir, après le rangement) : cinq parties (Général, Montage, Compte, Offre et utilisation, Données et confidentialité), recherche, vue téléphone en liste, nouveau réglage « Renforcer le contraste », couleur du karaoké réglable pour les nouveaux clips, réinitialisation des préférences. Anciennes versions dans `archives/avant-parametres-2026-11-17/`.
- **Rangement complet** (soir) : README réécrit ; 17 dossiers `_avant-*` réunis dans une archive ; `Claude outputs` remplacé par `en-attente/` et `archives/` ; journaux dans `logs/` ; 6 scripts d'installation déjà passés retirés ; `test-parole.mp4.mp4` renommée ; docs du projet réorganisés (numérotés, sans doublon, une liste « À faire » unique).

## Choix essayés puis abandonnés
- Import YouTube (lien, chaîne, sous-titres) : 13/11.
- OneDrive : 13/11.
- Cadrage automatique sur visage comme fonction Premium : remplacé par le montage intelligent (12/11) ; code gardé, non affiché.
- Transitions glissées entre cadrages : annulées le 14/11 (`GLIDING = false`, code gardé).
- Rétroprojection dans l'amélioration de la qualité : testée puis abandonnée (enlevait de la netteté), 15/11.
- Boutons « Couper ici », « Recalculer le cadrage », « Transition » par plan : retirés le 14/11 (code gardé).
