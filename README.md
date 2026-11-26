
# Clips Studio

Transformez vos longues vidéos en clips courts pour TikTok, Instagram Reels et YouTube Shorts, directement depuis votre navigateur.

Clips Studio analyse le contenu d'une vidéo pour identifier les moments les plus intéressants, puis permet de les modifier et de les exporter au format vertical.

> **État du projet :** version de test en développement. Les informations techniques ci-dessous reprennent l'état décrit dans le README du 17 novembre 2026. Elles restent à confronter au code source actuel.

## Sommaire

- [Présentation](#présentation)
- [Fonctionnalités](#fonctionnalités)
- [Fonctionnement](#fonctionnement)
- [Technologies](#technologies)
- [Architecture](#architecture)
- [Installation](#installation)
- [Configuration](#configuration)
- [Base de données et services](#base-de-données-et-services)
- [Données et confidentialité](#données-et-confidentialité)
- [Compatibilité](#compatibilité)
- [Déploiement](#déploiement)
- [Tests et commandes](#tests-et-commandes)
- [Limites et état du projet](#limites-et-état-du-projet)
- [Licence](#licence)

## Présentation

Clips Studio est une application web conçue pour simplifier la transformation de vidéos longues en formats courts adaptés aux plateformes sociales.

Son fonctionnement repose sur trois étapes :

1. **Analyser :** importer une vidéo et laisser le système examiner son contenu pour identifier les moments forts.
2. **Sélectionner :** consulter les extraits proposés, leur accroche, leur justification et leurs sous-titres.
3. **Modifier et exporter :** personnaliser chaque extrait dans un studio de montage avant de produire une vidéo finale.

L'application privilégie un traitement local de la vidéo. Les traitements nécessitant des services externes portent principalement sur le son, le texte transcrit et, lorsque l'utilisateur l'autorise, certaines images sélectionnées.

## Fonctionnalités

### Importation

Plusieurs méthodes permettent d'ajouter une vidéo :

- Importation de fichiers depuis l'appareil.
- Sélection de dossiers.
- Glisser-déposer et collage avec `Ctrl + V`.
- Importation depuis Google Drive, Dropbox et MEGA.
- Consigne facultative pour orienter l'analyse.

Les imports depuis les services cloud utilisent leurs sélecteurs officiels. Le téléchargement du fichier est effectué par le navigateur.

### Analyse intelligente

L'analyse combine transcription, traitement du langage et différents signaux mesurés localement.

Elle permet notamment de :

- Identifier les moments forts d'une vidéo.
- Attribuer une note sur 100 et expliquer cette évaluation.
- Générer des accroches et des sous-titres.
- Préparer des textes de publication.
- Détecter certains silences, hésitations et prises ratées.
- Rechercher des passages dans la transcription.
- Effectuer une analyse approfondie (images des passages retenus) sur les offres qui l'autorisent.
- Choisir le niveau de réflexion de l'IA (Auto, Standard, Supérieur) et dicter la consigne au micro.

### Montage et personnalisation

Chaque extrait peut être repris individuellement dans le Studio.

Les outils décrits dans le projet comprennent :

- Montage intelligent et organisation des plans.
- Détection des changements de scène.
- Ajustement du cadrage.
- Suppression des silences, hésitations et prises ratées.
- Harmonisation du volume sonore.
- Modification des accroches.
- Personnalisation et déplacement des sous-titres.
- Sous-titres classiques, karaoké et viraux.
- Amélioration de la qualité de l'image.

### Exportation

Les clips sont exportés directement dans le navigateur.

Le format de sortie décrit est le MP4 vertical :

- Ratio : 9:16.
- Résolution : 1080 × 1920.
- Durée : 15 à 45 secondes.

L'encodage utilise WebCodecs et les capacités du navigateur.

### Autres fonctionnalités

L'application comprend également :

- Un système de compte et de profil.
- Des statistiques sur les clips publiés, saisies manuellement.
- Des préférences de montage.
- Un système de quotas et d'offres.
- Une page de transparence.
- Une documentation d'aide en français et en anglais.
- Un outil de diagnostic destiné au développement.

## Fonctionnement

Le traitement est réparti entre le navigateur et les services serveur.

### 1. Importation et préparation

La vidéo est chargée dans le navigateur. Le système prépare les données nécessaires à son analyse, notamment l'extraction du son et la lecture des images.

La vidéo source n'est pas envoyée intégralement aux fonctions serveur selon l'architecture décrite.

### 2. Transcription

Le son est transmis à Groq Whisper afin d'obtenir une transcription exploitable.

Deux niveaux de transcription sont décrits :

- Standard.
- Haute précision pour l'offre Ultra.

### 3. Analyse éditoriale

Le texte transcrit est transmis à Gemini pour identifier les passages intéressants et préparer les éléments éditoriaux des clips.

L'analyse peut produire une note, une accroche, des sous-titres et des propositions de publication.

### 4. Analyse complémentaire

Des signaux supplémentaires sont mesurés directement dans le navigateur :

- Sons reconnus avec YAMNet.
- Réactions visibles avec Face Landmarker.
- Mesures de la parole et critères éditoriaux.

L'analyse approfondie (analyse visuelle) utilise Gemini et certaines images sélectionnées, avec l'accord de l'utilisateur lorsque son offre le permet (Pro, Ultra). Elle s'active dans le menu « Réflexion » du cadre de saisie.

### 5. Montage et exportation

Les propositions sont ensuite transformées en projets de montage exploitables dans le navigateur.

Le rendu final est réalisé localement, notamment avec Mediabunny et WebCodecs.

## Technologies

Les technologies identifiées dans la documentation actuelle sont les suivantes.

| Technologie | Utilisation |
|---|---|
| Next.js | Application web et génération statique |
| TypeScript | Développement et typage |
| Supabase | Base de données, authentification et fonctions serveur |
| Groq Whisper | Transcription audio |
| Google Gemini | Analyse éditoriale et visuelle |
| MediaPipe | Analyse locale des visages et réactions |
| YAMNet | Reconnaissance de sons |
| Mediabunny | Traitement et export vidéo |
| WebCodecs | Encodage vidéo dans le navigateur |
| IndexedDB | Stockage local des données de projet |
| WebGPU | Accélération de l'amélioration de la qualité |
| Cloudflare Pages | Hébergement de la version de test |

## Architecture

Le projet sépare l'interface, la logique métier, les traitements locaux et les fonctions serveur.

### Organisation générale

```text
clips-studio/
├── src/
│   ├── app/                 # Pages de l'application
│   ├── components/          # Composants de l'interface
│   ├── config/              # Configuration du produit
│   ├── content/             # Aide et transparence
│   ├── i18n/                # Traductions FR / EN
│   ├── state/               # États partagés
│   └── lib/
│       ├── ai/              # Analyse et intelligence artificielle
│       ├── audio/           # Traitement audio
│       ├── cloud/           # Imports depuis les services cloud
│       ├── enhance/         # Amélioration de la qualité
│       ├── montage/         # Logique de montage
│       ├── speech/          # Silences et hésitations
│       ├── storage/         # Stockage local
│       └── video/           # Lecture et export vidéo
├── supabase/
│   ├── migrations/          # Évolutions de la base
│   └── functions/           # Fonctions serveur
├── tests/                   # Tests automatisés
├── scripts/                 # Scripts de maintenance
├── bench/                   # Bancs de mesure
├── public/                  # Ressources statiques
├── docs/                    # Documentation complémentaire
├── .env.example             # Modèle de configuration
└── README.md
```

Cette arborescence est indicative et doit être vérifiée avec le dépôt actuel.

### Pages principales

| Route | Fonction |
|---|---|
| `/` | Accueil et importation |
| `/resultats` | Résultats de l'analyse |
| `/studio` | Modification d'un clip |
| `/performances` | Suivi des performances publiées |
| `/profil` | Profil et statistiques |
| `/offres` | Présentation des offres |
| `/parametres` | Préférences et gestion du compte |
| `/aide` | Documentation utilisateur |
| `/transparence` | Explication du fonctionnement |
| `/diagnostic` | Outils de développement |

## Installation

### Prérequis

- Node.js 22.23.4, selon le fichier `.node-version` documenté.
- npm.
- Git.
- Un compte Supabase.
- Des clés API Groq et Google Gemini pour les traitements IA.

Git Bash est utilisé dans les procédures de développement décrites.

### Récupération du projet

```bash
git clone URL_DU_REPOSITORY
cd clips-studio
```

### Installation des dépendances

```bash
npm install
```

### Configuration initiale

Copier le fichier d'exemple :

```bash
cp .env.example .env.local
```

Compléter les variables nécessaires à la connexion aux services utilisés.

Ne jamais publier de véritables clés secrètes dans le dépôt Git.

### Lancement local

```bash
npm run dev
```

L'application est ensuite accessible à l'adresse :

```text
http://localhost:3000
```

## Configuration

La configuration repose sur deux catégories de variables.

### Variables publiques

Elles sont utilisées par le navigateur pour accéder aux services autorisés.

Les variables documentées comprennent notamment :

| Variable | Utilisation |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Adresse du projet Supabase |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Clé publique Supabase |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | Authentification Google |
| `NEXT_PUBLIC_GOOGLE_API_KEY` | Google Picker |
| `NEXT_PUBLIC_GOOGLE_APP_ID` | Identifiant du projet Google |
| `NEXT_PUBLIC_DROPBOX_APP_KEY` | Connexion Dropbox |

Les variables Google et Dropbox sont facultatives si les imports correspondants ne sont pas configurés.

### Secrets serveur

Les clés suivantes doivent être configurées dans les secrets des Edge Functions Supabase, jamais dans le code client :

- `GROQ_API_KEY`
- `GEMINI_API_KEY`
- `PIXABAY_API_KEY` (pour les B-Roll)
- `ALLOWED_ORIGINS`
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_CONNECT_WEBHOOK_SECRET` (paiement et programme créateur ; clé de test `sk_test_…` tant que le service n'est pas ouvert)
- `STRIPE_AUTOMATIC_TAX`, `BILLING_LIVE_ENABLED`, `CREATOR_PAYOUTS_LIVE_ENABLED` (facultatifs : TVA automatique, et verrous de l'argent réel, à `true` seulement à l'ouverture)

Mise en place pas à pas : `clipia-contexte/docs/contexte/clipia-34-programme-createur.md` et `clipia-03-a-faire.md`.

D'autres paramètres permettent de choisir les modèles IA, les niveaux de réflexion, les budgets d'analyse visuelle et les paramètres de transcription.

Le détail des variables et leurs valeurs par défaut doit être vérifié dans le code des fonctions serveur avant toute nouvelle installation.

## Base de données et services

Supabase assure la gestion des comptes, des données persistantes, des quotas et des fonctions serveur.

### Migrations

Les migrations doivent être exécutées dans l'ordre :

1. `20261109090000_comptes.sql`
2. `20261109150000_offres.sql`
3. `20261110070000_clips_karaoke_developpeur.sql`
4. `20261110120000_durcissement.sql`
5. `20261115120000_offres_gratuit_pro_ultra.sql`
6. `20261117090000_performances.sql`
7. `20261117150000_recherche_ia.sql`
8. `20261117180000_analyse_visuelle.sql`
9. `20261117200000_profil.sql`
10. `20261117230000_broll.sql`
11. `20261118090000_preferences_montage.sql`
12. `20261124120000_brand_kit.sql`
13. `20261124180000_programme_createur.sql`
14. `20261125090000_broll_reservation.sql`
15. `20261126090000_duree_max_pro_ultra.sql`

Certaines migrations dépendent explicitement de migrations précédentes.

Après leur exécution, le script SQL suivant permet de contrôler les règles d'accès :

```text
supabase/verifier-rls.sql
```

Les fonctions serveur documentées comprennent :

- `transcribe` : transcription audio.
- `analyze` : analyse éditoriale.
- `search` : recherche dans le contenu.
- `vision` : analyse visuelle.
- `broll` : recherche et sélection de vidéos d'illustration.

Les fonctions partagent des mécanismes de gestion des comptes, de contrôle des origines et de quotas.

### Offres

Les offres décrites dans la dernière documentation sont les suivantes :

| Limite | Gratuit | Pro | Ultra |
|---|---:|---:|---:|
| Minutes IA / mois | 210 | 600 | 2 400 |
| Vidéos analysées / mois | 15 | 60 | 120 |
| Durée maximale | 20 min | 1 h 30 | 3 h |
| Clips par vidéo | 3 | 10 | 10 |
| Recherches IA / mois | 20 | 150 | 300 |
| Analyses approfondies / mois | 0 | 60 | 120 |

Les prix affichés dans la documentation sont de 0 €, 12 €/mois et 29 €/mois, respectivement.

**Ces prix ne correspondent pas à un système de paiement opérationnel.** La documentation fournie indique qu'aucun paiement réel n'est encore branché.

Les quotas sont contrôlés côté serveur. Des réservations sont effectuées avant les appels IA et peuvent être remboursées en cas d'échec.

## Données et confidentialité

Clips Studio privilégie le traitement local des vidéos.

Selon le fonctionnement documenté :

- La vidéo source reste sur l'appareil.
- Le son peut être transmis à Groq pour transcription.
- Le texte transcrit peut être transmis à Gemini pour analyse.
- Certaines images peuvent être transmises à Gemini pour l'analyse visuelle, avec l'accord de l'utilisateur concerné.
- Les montages et transcriptions sont conservés localement dans IndexedDB.

### Stockage local

Deux bases IndexedDB sont décrites :

| Stockage | Contenu |
|---|---|
| `clips-studio` | Transcriptions, moments forts, montages et recherches |
| `clips-studio-files` | Accès aux fichiers permettant de rouvrir certains projets |

Le `localStorage` conserve notamment les préférences et certains éléments d'interface.

Des mécanismes de nettoyage automatique sont prévus pour limiter l'accumulation de données.

La page Transparence de l'application constitue le point de référence à maintenir lors de toute modification des traitements, des modèles ou des données conservées.

## Compatibilité

L'export vidéo dépend des capacités du navigateur.

- Chrome et Edge récents sont recommandés.
- Firefox ne prend pas en charge l'encodage H.264 nécessaire au fonctionnement décrit.
- Safari reste à tester.
- L'amélioration de qualité par IA nécessite WebGPU.

Les compatibilités doivent être réévaluées à mesure que les navigateurs évoluent.

## Déploiement

La version de test est hébergée sur Cloudflare Pages.

Adresse actuelle documentée :

https://clips-studio-e8a.pages.dev

Le déploiement repose sur une construction statique de Next.js.

| Paramètre | Valeur |
|---|---|
| Commande | `npm run build` |
| Dossier de sortie | `out` |
| Version Node.js | 22.23.4 |
| Hébergement | Cloudflare Pages |
| Branche | `main` |

Les variables publiques nécessaires doivent également être configurées dans Cloudflare Pages.

Les fonctions serveur sont déployées séparément sur Supabase.

Le script documenté pour cette opération est :

```bash
bash scripts/deployer-fonctions.sh
```

La version actuellement décrite est une version de test et ne doit pas être considérée comme une mise en production commerciale.

## Tests et commandes

Les commandes documentées dans le projet sont les suivantes :

| Commande | Fonction |
|---|---|
| `npm test` | Exécute les tests automatisés |
| `npm run typecheck` | Vérifie les types TypeScript |
| `npm run build` | Construit l'application |
| `bash scripts/sauvegarder.sh "titre"` | Vérifications, construction, commit et envoi Git |
| `bash scripts/deployer-fonctions.sh` | Déploie les fonctions Supabase |
| `bash scripts/tester-protection.sh` | Vérifie les restrictions d'origine |
| `bash scripts/verif-environnement.sh` | Contrôle l'environnement local |

Les scripts de maintenance génèrent des comptes rendus dans `logs/`, dossier qui n'est pas versionné.

## Limites et état du projet

Plusieurs éléments doivent être pris en compte avant d'utiliser ou de déployer Clips Studio :

- Le système de paiement n'est pas encore opérationnel.
- Certaines intégrations cloud nécessitent une configuration externe.
- L'importation OneDrive a été retirée.
- Safari n'a pas encore été validé.
- L'encodage vidéo dépend des capacités du navigateur.
- Certaines fonctions avancées dépendent des quotas et des modèles IA externes.
- La version hébergée est une version de test.

Les fonctionnalités, quotas et limites peuvent évoluer. La documentation doit être actualisée à chaque modification importante du fonctionnement du service.

## Licence

La licence du projet reste à confirmer.

Aucune licence ne doit être présumée tant qu'un fichier `LICENSE` officiel n'a pas été ajouté au dépôt.
