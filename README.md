# clips-studio (nom de code provisoire)

Transformer de longues vidéos en clips courts pour TikTok, Reels et Shorts, directement dans le navigateur.

Le nom affiché dans l'application vient d'un seul fichier : `src/config/product.ts`.
Le nom définitif sera choisi après une recherche d'antériorité à l'INPI.

## Ce que fait le site (état au 14 novembre 2026)

Site statique (Next.js, dossier `out/`) qui transforme une vidéo longue en clips verticaux 9:16 de
15 à 45 s, exportés en MP4 1080 × 1920 **dans le navigateur**. La vidéo ne quitte jamais l'ordinateur :
seuls le son (transcription, Groq Whisper) et le texte transcrit (analyse, Gemini) partent vers
les fonctions serveur Supabase.

1. **Import** (accueil) : fichiers, dossier, glisser-déposer, Ctrl+V, ou drive (Google Drive, Dropbox, MEGA).
2. **Résultats** (`/resultats`) : avec un compte, transcription puis détection des moments forts
   (note /100, accroche, sous-titres, montage automatique, silences retirés). Export d'un clip ou de tous.
3. **Studio** (`/studio`) : un clip à la fois — montage intelligent (scènes, plans, cadrage),
   silences et hésitations, volume harmonisé, accroche, sous-titres, export.

**Sons reconnus** (16 novembre 2026) : pendant l'extraction du son, un modèle YAMNet (MediaPipe,
dans le navigateur, à côté de la page) reconnaît rires, applaudissements, acclamations, cris,
surprises, musique, bruits de jeu, foule et sons inhabituels. Ces événements s'ajoutent aux critères
existants (quelques points au plus) : voir `src/lib/audio/sound-events.ts`. Installation unique :
`bash scripts/installer-sons.sh`. Sans ces fichiers, tout fonctionne comme avant (parole et volume).
Banc de mesure : page `/diagnostic`, section « Reconnaissance des sons ».

**Réactions visibles** (16 novembre 2026) : avant l'analyse par l'IA, sur les passages candidats
seulement (360 images au plus, 30 s au plus), le repérage des visages existant (BlazeFace) puis
MediaPipe Face Landmarker relèvent des indices d'expression : sourire, rire, surprise, bouche ouverte
sans paroles, expression de choc, réaction émotionnelle, mouvement soudain. Lus avec la transcription
et les sons, ils renforcent un passage déjà intéressant (12 points d'intérêt et 4 points de note au
plus) ; une réaction isolée ne crée jamais de clip. Indices visuels seulement : aucune émotion
affirmée, personne n'est identifié, ni image ni repère du visage gardés. Calculés une fois par
vidéo et gardés avec la transcription : voir `src/lib/ai/reactions.ts`. Installation unique :
`bash scripts/installer-reactions.sh`. Sans ce fichier, tout fonctionne comme avant.
Banc de mesure : page `/diagnostic`, section « Réactions visibles ».

**Performances réelles** (17 novembre 2026) : page `/performances` (barre latérale, icône au survol
d'un projet exporté, ou lien « Résultats publiés » sous un clip). L'utilisateur recopie, après
publication, les chiffres de chaque clip (vues, j'aime, commentaires, partages, durée moyenne vue,
rétention, complétion), par plateforme. Chaque relevé garde la note du clip et ses sous-notes au
moment de la saisie. La page compare un clip à la médiane du créateur, la note initiale et chacun
des critères aux résultats (corrélation de rangs, intervalle à 95 %, correction de Holm, seuils
minimaux de clips) et étudie des pondérations personnalisées sans jamais les appliquer. Aucune
interface payante ni connexion aux réseaux sociaux. Table `clip_performances` :
`supabase/migrations/20261117090000_performances.sql` (à coller une fois dans l'éditeur SQL).
Calculs : `src/lib/performance.ts` et `src/lib/performance-stats.ts`.

Sans compte : import et consultation des résultats déjà gardés dans ce navigateur seulement.
Offres Gratuit / Premium : table `plans` de Supabase (aucun paiement).

## Langues, paramètres et aide (12 novembre 2026)

- **Langue** : interface en français et en anglais. Tous les textes sont dans `src/i18n/fr.ts` et
  `src/i18n/en.ts` (même forme, imposée par TypeScript) ; on les lit avec `t` (`import { t } from "@/i18n"`).
  Choix : automatique (langue du navigateur), ou menu du profil › Langue, ou Paramètres.
- **Menu du profil** (bas de la barre latérale) : Profil, Paramètres, Langue, Aide, Transparence,
  Mettre à niveau le forfait, Se déconnecter (`src/components/layout/AccountMenu.tsx`).
- **Paramètres** (`/parametres`) : langue, apparence (sombre, clair, système), animations, réglages des
  nouveaux clips, notification de fin d'export, compte et déconnexion partout, données du navigateur.
- **Aide** (`/aide`) : manuel d'utilisation, texte dans `src/content/help.ts` (français et anglais).
- **Transparence** (`/transparence`, 17 novembre 2026) : fonctionnement réel du service (trajet d'une
  vidéo, rôle de l'IA, technologies, données, limites, offres et coûts). Texte dans
  `src/content/transparency.ts` : **à mettre à jour à chaque changement de service, de modèle, de
  limite ou de donnée gardée**. Les critères de la note sont lus dans `src/lib/ai/editorial.ts`.
- **Profil** (`/profil`, 17 novembre 2026, comptes seulement) : photo, pseudo, nom, biographie, couleur ;
  statistiques, distinctions et niveau calculés par la base (`mes_statistiques`, à partir de
  `usage_events`) ; chronologie ; suppression définitive du compte. Base :
  `supabase/migrations/20261117200000_profil.sql` ; site : `src/lib/profile.ts` (règles, tests),
  `src/lib/cloud-profile.ts`, `src/state/profile.ts`, `src/components/profile/`.

## Accueil : import des vidéos (13 novembre 2026)

- Au centre de l'accueil, une capsule : **+** (fichiers, dossier, depuis un drive) et le bouton
  principal **Importer une vidéo**, qui devient **Analyser** dès qu'une vidéo est ajoutée.
- Glisser-déposer sur la zone d'import, et coller un fichier (Ctrl+V), restent possibles.
- La partie YouTube (liens, connexion de chaîne, sous-titres) a été retirée : les règles de YouTube
  interdisent de récupérer le fichier d'une vidéo. Elle reste dans l'historique Git (étapes 6.2 à 6.4).

## Import depuis un drive (13 novembre 2026)

Menu **+** › **Depuis un drive** (sous-menu au survol ou au clic) : Google Drive, Dropbox et MEGA.
OneDrive a été retiré le 13 novembre (compte Azure avec carte bancaire exigé). Chaque service ouvre son
propre sélecteur officiel ; la vidéo choisie est téléchargée **par le navigateur** (rien ne passe par
nos serveurs, aucun coût d'hébergement) puis ajoutée comme un fichier de l'ordinateur. 4 Go maximum.
Code : `src/lib/cloud/`.

- **MEGA** : rien à configurer. On colle le lien d'un fichier (`mega.nz/file/…#clé`) dans le champ
  qui s'ouvre, ou directement sur l'accueil (Ctrl+V). Le navigateur déchiffre lui-même la vidéo avec
  la clé du lien. Liens de dossier non pris en charge.
- **Google Drive, Dropbox** : chacun demande un identifiant d'application, gratuit, à mettre
  dans `.env.local` (voir `.env.example`) **et** dans les variables de Cloudflare Pages, puis
  redéployer. Sans identifiant, le service apparaît « À configurer » avec `npm run dev`, et il est
  masqué sur le site publié.

### Google Drive (gratuit, sans carte bancaire)

Dans la console Google Cloud, projet `clips-studio` (le client OAuth existe déjà :
`NEXT_PUBLIC_GOOGLE_CLIENT_ID` est dans `.env.local`).

1. API et services › Bibliothèque : activer **Google Picker API** et **Google Drive API**.
2. Identifiants › Créer des identifiants › **Clé API**. Restreindre la clé : sites web
   `http://localhost:3000/*`, `https://clips-studio-e8a.pages.dev/*` et `https://docs.google.com/*`
   (indispensable : la fenêtre de Google vient de là, sinon « API developer key is invalid ») ;
   API : Google Picker API. → `NEXT_PUBLIC_GOOGLE_API_KEY`.
3. IAM et administration › Paramètres : **Numéro du projet** (des chiffres) → `NEXT_PUBLIC_GOOGLE_APP_ID`.
4. Client OAuth existant : origines JavaScript autorisées `http://localhost:3000` et
   `https://clips-studio-e8a.pages.dev`.
5. Écran de consentement OAuth › Accès aux données : ajouter `…/auth/drive.file` (accès aux seuls
   fichiers choisis, autorisation « non sensible »). En mode Test, ajouter les adresses de l'équipe
   comme utilisateurs test.

### Dropbox (gratuit, sans carte bancaire)

1. https://www.dropbox.com/developers/apps › Create app › Scoped access › App folder (aucun accès
   au compte n'est demandé : le sélecteur de Dropbox s'en passe).
2. Onglet Settings › **Chooser / Saver / Embedder domains** : `localhost` et
   `clips-studio-e8a.pages.dev`.
3. **App key** → `NEXT_PUBLIC_DROPBOX_APP_KEY` (jamais l'« App secret »).

## Lancer le projet (Git Bash)

```bash
cd ~/Desktop/PROJET/clips-studio
npm install      # une seule fois, ou après un changement de package.json
npm run dev      # puis ouvrir http://localhost:3000
```

Autres commandes :

| Commande | Rôle |
| --- | --- |
| `npm test` | Tests de la logique (montage, silences, IA, cache, parcours…) |
| `npm run typecheck` | Vérifie les types TypeScript |
| `npm run build` | Construit le site statique dans `out/` |
| `bash scripts/sauvegarder.sh "titre"` | Types + tests + construction, puis commit et envoi sur GitHub |
| `bash scripts/deployer-fonctions.sh` | Envoie les fonctions serveur (`supabase/functions`) sur Supabase |

## Organisation du code

```
src/
  app/                 pages : accueil, (app)/resultats, (app)/studio, offres, parametres, aide,
                       transparence, profil, performances, connexion (retour du lien e-mail),
                       diagnostic (outil de développement)
  components/          interface (composer = import, results, studio, layout, auth, ui)
  state/               état partagé : projet, transcription, compte, préférences, montage auto
  lib/
    edit-plan.ts       contrat central : clips, bornes, accroche, sous-titres, composition
    ai/                transcription, moments forts (préclassement mesuré + contrôle des réponses),
                       réactions visibles : reactions.ts (images à lire, indices, signaux)
    montage/           montage intelligent : plans, scènes, cadrage, rendu
    speech/            silences et hésitations (d'après le son et le texte)
    audio/             volume harmonisé : mesure BS.1770, gain, limiteur, aperçu (Web Audio) ;
                       sons reconnus : sound-events.ts (familles, événements, signaux),
                       sound-classifier.ts (collecte à 16 kHz, classeur public/mediapipe/sound-worker.js)
    video/             lecture, extraction du son, export (Mediabunny / WebCodecs), dessins,
                       repérage des visages et des expressions (face-detection.ts, reaction-detection.ts)
    performance*.ts    résultats des clips publiés : saisie, comparaisons, étude des pondérations
    storage/           cache du navigateur (IndexedDB) et accès aux fichiers
    cloud/             import depuis Google Drive, Dropbox et MEGA
  i18n/                textes français et anglais
supabase/
  functions/           transcribe (Groq), analyze (Gemini), _shared (comptes, CORS, limites)
  migrations/          tables, règles RLS, offres (à coller dans l'éditeur SQL de Supabase)
                       dont 20261117090000_performances.sql (résultats des clips publiés)
tests/                 tests unitaires (node:test, lancés par tsx)
bench/                 bancs d'essai hors site (ffmpeg) : découpage en scènes, volume harmonisé (audio-level)
public/samples/demo.mp4  vidéo de test, gardée pour rouvrir les anciens projets qui l'utilisaient
```

## Fonctions serveur : secrets Supabase

Edge Functions › Secrets (jamais dans le site ni dans `.env.local`) :

| Secret | Rôle |
| --- | --- |
| `GROQ_API_KEY`, `GEMINI_API_KEY` | Clés des services d'IA |
| `ALLOWED_ORIGINS` | Adresses autorisées à appeler les fonctions (`http://localhost:3000,https://<adresse>.pages.dev`) |
| `GEMINI_MODEL` | Facultatif : modèle d'analyse (par défaut `gemini-3.5-flash-lite`) |
| `GEMINI_FALLBACK_MODEL` | Facultatif : modèle de secours si le premier est saturé (par défaut `gemini-3.1-flash-lite`, `none` pour s'en passer) |
| `GEMINI_THINKING` | Facultatif : niveau de réflexion imposé (`minimal`, `low`, `medium`, `high`) ; sans lui, celui du modèle |

## Données gardées dans le navigateur

- **IndexedDB `clips-studio`** : transcriptions, moments forts et montages calculés (jamais la vidéo).
  Chaque valeur est datée ; une fois par visite, le site retire les montages d'une ancienne version du
  moteur, les montages inutilisés depuis 30 jours, les transcriptions inutilisées depuis 120 jours, et
  les plus anciennes au-delà de 600 entrées. Paramètres › Compte permet de tout effacer.
- **IndexedDB `clips-studio-files`** : accès aux fichiers (Chrome, Edge) pour rouvrir un projet.
- **localStorage** : préférences, barre latérale, petit historique de visites (phrase d'accueil).

## Navigateurs

L'export utilise WebCodecs : Chrome et Edge récents recommandés. Firefox et Safari restent à tester.

## Mise en ligne de test (Cloudflare Pages, gratuit)

Le site est statique : Cloudflare Pages le construit à chaque envoi sur GitHub (branche `main`).

| Réglage Cloudflare Pages | Valeur |
| --- | --- |
| Commande de construction | `npm run build` |
| Dossier de sortie | `out` |
| Version de Node | fichier `.node-version` (22.23.4, celle de Cloudflare par défaut) |
| Variables (valeurs PUBLIQUES de `.env.local`) | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, et celles des drives configurés (voir « Import depuis un drive ») |

Côté Supabase, la même adresse est ajoutée :
- Authentication › URL Configuration › Redirect URLs : `https://<adresse>.pages.dev/**` ;
- Edge Functions › Secrets : `ALLOWED_ORIGINS` = `http://localhost:3000,https://<adresse>.pages.dev`.

Version de test, non indexée (`public/robots.txt` et `X-Robots-Tag` dans `public/_headers`) :
à retirer à l'ouverture au public, qui demande d'abord la structure juridique, Gemini payant,
un service d'envoi d'e-mails et les mentions légales.
