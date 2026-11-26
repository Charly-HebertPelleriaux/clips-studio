# Clips Studio (ClipIA) — Décisions du porteur et façon de travailler

Mis à jour le 17 novembre 2026 (soir). Ce qui est décidé ou demandé par le porteur ; l'état réel du
code est dans `clipia-01-etat-du-site.md`. Les propositions de Claude encore à valider sont marquées
« à valider ».

## Principes
- **Coût minimal** : idéalement zéro investissement. Prévenir avant tout ce qui coûte ou demande une carte bancaire ; aucune dépense, souscription ou action irréversible sans accord explicite.
- **Pas de structure juridique** pour l'instant : crédits, quotas et offres payantes existent, mais aucun paiement réel ni facturation. Offres activées à la main en base.
- **Nom provisoire** (« Clips Studio » / ClipIA) : recherche INPI avant de choisir ; pas de domaine ni de dépense d'identité d'ici là.
- **Interface** : sobre, orientée rétention, sans distraction ni fonctionnalités en trop ; but = des clips rapides et prêts à publier. Rien n'est figé (esthétique ou fonctionnel) sans validation du porteur.
- Le porteur n'est pas développeur web expérimenté : expliquer simplement chaque décision technique et chaque commande, avancer par petites étapes vérifiables, présenter l'étape suivante et attendre son accord.

## Décisions produit en vigueur
- Pas de filigrane, y compris en gratuit. Exports toujours en 1080p, sans choix de résolution.
- Clips de 15 à 45 s, format 9:16 seul, un clip à la fois dans le studio (refonte du 12/11).
- Export dans le navigateur (pas de serveur de rendu ; le plan de montage JSON permettrait un rendu serveur FFmpeg plus tard).
- Langue de la vidéo toujours détectée automatiquement ; site en français et en anglais.
- Connexion par lien e-mail uniquement.
- Sans compte : analyse locale et consultation des résultats seulement ; ni IA, ni création, ni modification, ni export (décision du 9/11 au soir).
- **Offres** (15/11) : Gratuit, Pro (remplace Premium) et Ultra ; pas de réservation artificielle de fonctionnalités ; offres viables financièrement. Durée max d'une vidéo : 20 min / 1 h 30 / 3 h (décision du 26/11, avant : 3 h / 3 h 30). Prix, quotas et détails : `clipia-30-offres-et-couts.md` (prix et quotas = recommandations de Claude, à valider).
- **Préférences de montage** (18/11) : fenêtre Préférences à côté de l'import, seul endroit des réglages de montage (Paramètres › Montage = lien) ; préférences dans le compte, modifiables pour une vidéo ; musique de fond et effets sonores reportés (pas de source) ; Brand Kit après les préférences, avec cartons d'introduction et de conclusion générés. Détail : `clipia-28-preferences-montage.md`.
- **B-Roll automatiques** (17/11, soir) : option facultative, jamais activée par défaut, réservée à Pro et Ultra ; vraies vidéos libres de droits de **Pixabay seulement** (API officielle ; Pexels écarté, plus de clé API disponible), aucune vidéo générée par IA ; rien n'est ajouté quand l'image n'apporte rien. Détail : `clipia-27-broll.md`.
- **Analyse visuelle** (17/11) : réservée à Pro et Ultra ; elle enrichit le moteur sans le remplacer ; la vidéo complète reste sur l'ordinateur (quelques images choisies, avec information claire et accord de l'utilisateur) ; budget maximal par analyse.
- **Cœur du montage intelligent** (13/11) : 1) découper à chaque changement de scène ; 2) recalculer le cadrage. Depuis le 14/11 : un cadrage par **plan**, sans transition (changement net) ; l'accroche garde sa place du début à la fin du clip. Cadrage modifiable seulement dans le panneau « Montage intelligent », pas en double sur la timeline. Panneau épuré (« tout doit être compréhensible sans explication ») ; « Couper ici » et « Recalculer le cadrage » retirés à la demande du porteur.
- **YouTube abandonné** (13/11) : liens, connexion de chaîne et sous-titres retirés, car on ne peut pas récupérer le fichier vidéo (règles de YouTube). Le code des étapes 6.2 à 6.4 reste dans l'historique Git. Reste à nettoyer si souhaité : projet Google Cloud `clips-studio` (API YouTube ; le client OAuth sert maintenant à Google Drive).
- **Drives** (13/11) : Google Drive, Dropbox et MEGA ; OneDrive retiré (compte Azure avec carte bancaire exigé) ; vidéo de test retirée du menu « + ».
- **Volume harmonisé** activé par défaut (16/11, après mesures).

- **Paiement et programme créateur** (24/11, validé par le porteur) : Stripe (Billing + Connect) au lieu de Lemon Squeezy / Paddle ; réglages de départ du programme gardés : −5 % pendant 12 mois, 15 % de commission pendant 12 mois sur Pro et Ultra, 30 jours de sécurité, seuil de 50 €, commissions toutes taxes comprises, codes et versements automatiques (validation manuelle possible dans `/admin`). Paiement réel seulement après le statut juridique. Détail : `clipia-34-programme-createur.md`.

## Décisions anciennes remplacées (pour mémoire)
- Offres Gratuit / Premium (9-10/11 : Premium = cadrage automatique, plus de moments, karaoké) → remplacées par Gratuit / Pro / Ultra le 15/11. Le cadrage automatique n'existe plus (montage intelligent ouvert à tous depuis le 12/11).
- Karaoké réservé à Premium (10/11) → sous-titres karaoké et viraux ouverts à toutes les offres le 15/11 (calculés dans le navigateur, impossibles à réserver côté serveur, sans coût) — à valider par le porteur.

## Façon de travailler
- Code dans `C:\Users\charl\Desktop\PROJET\clips-studio` (Windows 11, Git Bash, Node, VS Code), dépôt GitHub privé `charlyhebertpelleriaux-crypto/clips-studio`, branche `main`.
- Claude lit les fichiers du PC et y écrit (outils de l'app Claude) ; il ne peut **ni supprimer, ni déplacer, ni lancer de commandes** sur le PC : il prépare un script (`bash …`) ou donne la commande au porteur. Après chaque copie, vérifier la taille du fichier sur le PC (une copie peut écrire une ancienne version sans erreur).
- **Avant de modifier des fichiers**, Claude copie les versions d'avant dans `archives/avant-<sujet>-<date>/` (ignoré par Git et TypeScript), et non plus dans des dossiers `_avant-*` à la racine (convention jusqu'au 17/11 ; les 17 dossiers ont été réunis dans `archives/points-de-restauration-2026-11-14-au-17.tar.gz`). Ces copies peuvent être supprimées une fois le travail enregistré.
- Un travail livré mais pas encore intégré au code va dans `en-attente/<sujet>/` avec un `LISEZMOI.md` (plus de dossier `Claude outputs` suivi par Git).
- Comptes rendus des scripts : `logs/` (ignoré par Git), plus jamais dans `PROJET\` ni à la racine.
- Commandes du porteur (Git Bash) : `npm run dev` (http://localhost:3000, testé dans le navigateur intégré de l'app Claude), `bash scripts/sauvegarder.sh "titre"` (types, tests, construction, commit, envoi → mise en ligne automatique), `bash scripts/deployer-fonctions.sh` (fonctions Supabase), `bash scripts/tester-protection.sh`. Scripts SQL à coller dans Supabase › SQL Editor.
- Préférer une ligne unique ou un script dans `scripts/`. npm bloque les scripts d'installation par défaut (autorisations dans `package.json` › `allowScripts`).
- Clés secrètes uniquement dans les secrets Supabase, jamais dans le site, GitHub ou le chat.
- Comptes gratuits déjà créés : Supabase, Groq, Google AI Studio, GitHub, Cloudflare (+ Google Cloud et Dropbox pour les drives). Ne pas demander de les recréer.
- Docs du projet Claude : règles de tenue dans `clipia-00-sommaire.md`.

## Fournisseurs et contraintes vérifiées
- **Supabase gratuit** : fonctions 150 s max, 2 s de calcul, 256 Mo ; projet mis en pause après une semaine sans activité ; Pro 25 $/mois si besoin. E-mail intégré réservé aux adresses de l'équipe, 2 par heure.
- **Groq** (transcription) : sans conservation des données par défaut (journaux possibles jusqu'à 30 j, pas d'entraînement) ; gratuit ≈ 20 requêtes/min, 2 000/jour, 2 h de son/heure, 8 h/jour, 25 Mo par envoi ; payant 0,04 $/h (Turbo), 0,111 $/h (Large v3).
- **Gemini** : une application proposée à des utilisateurs de l'EEE doit utiliser l'offre payante → passage en payant obligatoire avant l'ouverture. Sur l'offre gratuite, Google peut utiliser les contenus envoyés. Gratuit actuel ≈ 500 requêtes/jour. Tarifs : `clipia-30-offres-et-couts.md`.
- **Cloudflare Pages** gratuit : 25 Mo max par fichier.

## Environnement du PC (relevé le 8/11)
Intel Core Ultra 7 165U, 31,5 Go de mémoire, puce graphique Intel (Xe-LPG) ; Node 26 et npm 11 en local, Node 22.23.4 sur Cloudflare (`.node-version`).

## Questions ouvertes (à trancher par le porteur)
- Prix et quotas des offres, y compris recherches IA (20/150/300) et analyses visuelles (0/60/120) ; marge Ultra au pire cas avec l'analyse visuelle (`clipia-30-offres-et-couts.md`).
- Sous-titres karaoké et viraux pour toutes les offres (proposé le 15/11).
- Amélioration IA de la qualité réservée à Pro/Ultra (proposé le 15/11).
- « Améliorer la voix » : l'intégrer ? activée par défaut ? pour toutes les offres ? (`clipia-23-ameliorer-la-voix.md`).
- Performances : garder les relevés quand un projet est supprimé (choix actuel) ? brancher un jour les pondérations personnalisées ?
- Formats 1:1 / 16:9 ; publication directe (aujourd'hui partage mobile seulement) ; communication sur la niche streamers francophones (`clipia-40-concurrence-opusclip.md`).
- Consigne personnalisée : la reproposer dans le studio ou ajouter des suggestions cliquables ?
- Prochaines fonctionnalités.
