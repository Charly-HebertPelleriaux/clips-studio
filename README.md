# clips-studio (nom de code provisoire)

Transformer de longues vidéos en clips courts pour TikTok, Reels et Shorts, directement dans le navigateur.

- Nom affiché dans l'application : « Clips Studio », défini uniquement dans `src/config/product.ts`.
  Le nom définitif sera choisi après une recherche d'antériorité à l'INPI.
- Documentation détaillée (fonctionnement, décisions, coûts, tâches en attente) : docs du projet
  Claude « ClipIA », à commencer par `clipia-00-sommaire.md`. Ce README ne décrit que le code et son
  installation.

## Ce que fait le site (état au 17 novembre 2026)

Site statique (Next.js, dossier `out/`) qui transforme une vidéo longue en clips verticaux 9:16 de
15 à 45 s, exportés en MP4 1080 × 1920 **dans le navigateur**. La vidéo ne quitte jamais l'ordinateur :
seuls le son (transcription, Groq Whisper), le texte transcrit (analyse et recherche IA, Gemini) et,
avec l'accord de l'utilisateur Pro/Ultra, quelques images choisies (analyse visuelle, Gemini)
partent vers les fonctions serveur Supabase.

1. **Import** (accueil) : fichiers, dossier, glisser-déposer, Ctrl+V, ou drive (Google Drive, Dropbox,
   MEGA : `src/lib/cloud/`). Consigne facultative avant l'analyse (« Que souhaitez-vous retrouver… »).
2. **Résultats** (`/resultats`) : avec un compte, transcription puis détection des moments forts
   (note /100 expliquée, accroche, sous-titres, textes de publication, montage automatique, silences
   retirés). Exporter, partager (téléphone), modifier, sous-titres `.srt`, rechercher dans la vidéo.
3. **Studio** (`/studio`) : un clip à la fois — montage intelligent (plans, scènes, cadrage),
   silences, hésitations et prises ratées, volume harmonisé, accroche, sous-titres (classique,
   karaoké, viral), amélioration de la qualité, export.

Signaux mesurés dans le navigateur, sans coût : sons reconnus (YAMNet, `src/lib/audio/sound-events.ts`),
réactions visibles (Face Landmarker, `src/lib/ai/reactions.ts`), mesures de la parole
(`src/lib/ai/editorial.ts`). Bancs de mesure : page `/diagnostic`.

## Pages

| Adresse | Rôle | Accès |
| --- | --- | --- |
| `/` | Accueil et import | tous |
| `/resultats` | Clips détectés | tous (actions : compte) |
| `/studio` | Montage d'un clip | compte |
| `/performances` | Résultats réels des clips publiés, saisis à la main | compte |
| `/profil` | Profil, statistiques, distinctions, suppression du compte | compte |
| `/offres` | Gratuit, Pro, Ultra (aucun paiement réel) | tous |
| `/parametres` | Général, Montage, Compte, Offre et utilisation, Données et confidentialité (avec recherche) | tous |
| `/aide` | Manuel FR/EN (`src/content/help.ts`) | tous |
| `/transparence` | Fonctionnement réel du service (`src/content/transparency.ts`) | tous |
| `/connexion` | Retour du lien e-mail | tous |
| `/diagnostic` | Outil de développement : encodeurs, bancs (montage, sons, réactions, qualité, analyse visuelle) | non lié |
| `/clips` | Ancienne adresse, redirige vers `/resultats` | — |

## Offres (table `plans` de Supabase ; valeurs de secours dans `src/lib/offer.ts`)

| | Gratuit | Pro | Ultra |
| --- | --- | --- | --- |
| Prix affiché (aucun paiement branché) | 0 € | 12 €/mois, 120 €/an | 29 €/mois, 290 €/an |
| Minutes d'IA par mois | 210 | 600 | 2 400 |
| Vidéos analysées par mois | 15 | 60 | 120 |
| Durée max d'une vidéo | 20 min | 3 h | 3 h 30 |
| Clips par vidéo | 3 | 10 | 10 |
| Recherches IA par mois | 20 | 150 | 300 |
| Analyses visuelles par mois | 0 | 60 | 120 |
| Amélioration de la qualité | netteté HD | + IA | + IA |
| Transcription / analyse | standard | standard | haute précision / approfondie |

Garde-fous serveur : 30 analyses par compte sur 24 h ; réservations sous verrou avant chaque appel d'IA,
remboursées en cas d'échec. Compte développeur (`supabase/acces-developpeur.sql`) = droits Ultra.

## Lancer le projet (Git Bash)

```bash
cd ~/Desktop/PROJET/clips-studio
npm install      # une seule fois, ou après un changement de package.json
npm run dev      # puis ouvrir http://localhost:3000
```

Sur un nouveau PC : `npm install`, puis copier `.env.example` en `.env.local` et le remplir
(valeurs PUBLIQUES de Supabase et des drives). Les modèles MediaPipe et Real-ESRGAN sont versionnés
dans `public/` ; les vidéos de mesure (`public/samples/test-*`) ne le sont pas.

| Commande | Rôle |
| --- | --- |
| `npm test` | Tests de la logique (`tests/*.test.ts`, node:test lancé par tsx) |
| `npm run typecheck` | Vérifie les types TypeScript |
| `npm run build` | Construit le site statique dans `out/` (vidéos de mesure et modèle IA retirés ensuite) |
| `bash scripts/sauvegarder.sh "titre"` | Types + tests + construction, puis commit et envoi sur GitHub (→ mise en ligne) |
| `bash scripts/deployer-fonctions.sh` | Envoie les fonctions serveur (`supabase/functions`) sur Supabase |
| `bash scripts/tester-protection.sh` | Vérifie que les 4 fonctions refusent un site inconnu (403) |
| `bash scripts/verif-environnement.sh` | Relevé de l'environnement du PC (lecture seule) |

Chaque script écrit son compte rendu dans `logs/` (non envoyé sur GitHub).

## Organisation du dossier

```
src/                   code du site (détail ci-dessous)
tests/                 tests unitaires
supabase/
  migrations/          tables, règles RLS, offres : à coller dans Supabase › SQL Editor, dans l'ordre
  functions/           transcribe (Groq), analyze, search, vision (Gemini), broll (Gemini + Pixabay), _shared (comptes, CORS, limites)
  verifier-rls.sql     contrôle des règles d'accès (lecture seule, tout doit être « OK »)
  acces-developpeur.sql  donner les droits développeur à un compte
  couts-vision.sql     coût réel de l'analyse visuelle (lecture seule)
scripts/               scripts Git Bash et Node (voir le tableau ci-dessus)
bench/                 bancs d'essai hors site (ffmpeg, Python) : découpage en scènes (racine),
                       volume harmonisé (audio-level/), amélioration de la qualité (upscale/)
public/                fichiers servis tels quels : modèles MediaPipe et Real-ESRGAN, en-têtes,
                       robots.txt, samples/demo.mp4 (vidéo de test, gardée pour rouvrir d'anciens projets)
en-attente/            travail livré mais pas encore intégré (voir son LISEZMOI)
logs/                  comptes rendus des scripts (ignoré par Git)
archives/              archives locales : points de restauration, anciennes livraisons (ignoré par Git)
```

Avant de modifier des fichiers à la main ou avec Claude, la copie des versions d'avant va dans
`archives/avant-<sujet>-<date>/` (ignoré par Git et par TypeScript), à supprimer une fois le travail
enregistré par `sauvegarder.sh`.

## Organisation du code

```
src/
  app/                 pages (voir le tableau « Pages »)
  components/          interface : composer (import), results, studio, performance, profile,
                       transparency, layout, auth, home, ui
  config/              nom du produit, navigation
  content/             textes longs : aide, transparence (FR/EN)
  i18n/                textes de l'interface, français et anglais (même forme, imposée par TypeScript)
  state/               état partagé : projet, transcription, compte, préférences, profil, clavier, crochets
  lib/
    edit-plan.ts       contrat central : clips, bornes, accroche, sous-titres, composition, réglages
    journey.ts         parcours et règles d'accès ; offer.ts : offres, quotas et droits
    ai/                transcription, moments forts (editorial, moments, explain, hooks, publish),
                       consigne (focus), réactions visibles, analyse visuelle, recherche IA
    montage/           montage intelligent : plans, scènes, structure, cadrage, rendu
    speech/            silences, hésitations et prises ratées (d'après le son et le texte)
    audio/             volume harmonisé (BS.1770, limiteur, aperçu) ; sons reconnus (YAMNet)
    video/             lecture, extraction du son, export (Mediabunny / WebCodecs), dessins,
                       sous-titres viraux, visages et expressions, images pour l'analyse visuelle
    enhance/           amélioration de la qualité (WebGPU, Real-ESRGAN compact)
    storage/           cache du navigateur (IndexedDB) et accès aux fichiers
    cloud/             import depuis Google Drive, Dropbox et MEGA
    performance*.ts    résultats des clips publiés : comparaisons, statistiques, pondérations (étude)
    profile.ts         règles du profil ; cloud-*.ts : échanges avec Supabase
    srt.ts, share.ts, transcript-search.ts, shortcuts.ts, tighten.ts …
```

Conventions : tous les textes passent par `t` (`import { t } from "@/i18n"`) ; la page Transparence
(`src/content/transparency.ts`) est **à mettre à jour à chaque changement de service, de modèle, de
limite ou de donnée gardée** ; les critères de la note sont lus dans `src/lib/ai/editorial.ts`.

## Supabase

Projet « clips-studio » (plan gratuit). Migrations à lancer dans l'ordre, une seule fois chacune
(toutes relançables sans danger) :

1. `20261109090000_comptes.sql` — profils, projets, consommation (règles RLS)
2. `20261109150000_offres.sql` — table `plans` et crédits (offres d'origine Gratuit / Premium)
3. `20261110070000_clips_karaoke_developpeur.sql` — plafond de clips, droit karaoké, accès développeur
4. `20261110120000_durcissement.sql` — droits d'écriture retirés (défense en profondeur)
5. `20261115120000_offres_gratuit_pro_ultra.sql` — offres Gratuit / Pro / Ultra, réservations sous verrou, dossier `modeles`
6. `20261117090000_performances.sql` — table `clip_performances`
7. `20261117150000_recherche_ia.sql` — quotas de recherche IA (exige la n° 5)
8. `20261117180000_analyse_visuelle.sql` — quotas d'analyse visuelle
9. `20261117200000_profil.sql` — profil, statistiques, distinctions, suppression du compte, dossier `avatars` (exige 5 à 8)

Storage : dossiers privés `modeles` (migration 5 ; y déposer à la main
`public/models/realesr-general-x4v3.f16.bin`, réservé Pro/Ultra) et `avatars` (migration 9). Après chaque migration :
`supabase/verifier-rls.sql` → tout « OK ».

### Secrets des fonctions serveur

Edge Functions › Secrets (jamais dans le site, `.env.local`, GitHub ou une conversation) :

| Secret | Rôle (valeur par défaut) |
| --- | --- |
| `GROQ_API_KEY`, `GEMINI_API_KEY` | Clés des services d'IA (obligatoires) |
| `ALLOWED_ORIGINS` | Adresses autorisées : `http://localhost:3000,https://clips-studio-e8a.pages.dev` |
| `GROQ_MODEL`, `GROQ_HQ_MODEL` | Transcription (`whisper-large-v3-turbo`) et haute précision Ultra (`whisper-large-v3`) |
| `GEMINI_MODEL` | Analyse (`gemini-3.5-flash-lite`) ; sert aussi de défaut à la recherche et à la vision |
| `GEMINI_FALLBACK_MODEL` | Secours si saturé (`gemini-3.1-flash-lite` ; `none` pour s'en passer) |
| `GEMINI_THINKING` | Niveau de réflexion imposé (`minimal`, `low`, `medium`, `high`) ; sans lui, celui du modèle |
| `GEMINI_DEEP_MODEL`, `GEMINI_DEEP_THINKING` | Analyse approfondie Ultra (`gemini-3.5-flash`, `low`) |
| `GEMINI_SEARCH_MODEL`, `GEMINI_SEARCH_THINKING` | Recherche IA (défaut : `GEMINI_MODEL`, `GEMINI_THINKING`) |
| `GEMINI_VISION_MODEL`, `GEMINI_VISION_DEEP_MODEL`, `GEMINI_VISION_THINKING` | Analyse visuelle Pro / Ultra |
| `VISION_BUDGET_PRO_USD`, `VISION_BUDGET_ULTRA_USD` | Budget par analyse visuelle (0,012 et 0,025 $) |
| `VISION_MEDIA_RESOLUTION` | Résolution des images envoyées (`low`) |
| `PIXABAY_API_KEY` | Banque de vidéos des B-Roll automatiques (Pro, Ultra) ; sans elle, la fonction `broll` répond « pas encore configurée » |
| `GEMINI_BROLL_MODEL` | Choix des passages à illustrer (défaut : `GEMINI_MODEL`) |

## Données gardées dans le navigateur

- **IndexedDB `clips-studio`** : transcriptions, moments forts, montages, recherches IA, pistes
  visuelles (jamais la vidéo). Chaque valeur est datée ; une fois par visite, le site retire les
  montages d'une ancienne version du moteur, les montages inutilisés depuis 30 jours, les recherches
  IA après 60 jours, les transcriptions inutilisées depuis 120 jours, et les plus anciennes au-delà
  de 600 entrées. Paramètres › Compte permet de tout effacer.
- **IndexedDB `clips-studio-files`** : accès aux fichiers (Chrome, Edge) pour rouvrir un projet.
- **localStorage** : préférences, barre latérale, petit historique de visites (phrase d'accueil).

## Navigateurs

L'export utilise WebCodecs : Chrome et Edge récents recommandés. Firefox ne sait pas encoder le H.264
(export bloqué avec un message) ; Safari reste à tester. L'amélioration par IA demande WebGPU.

## Mise en ligne de test (Cloudflare Pages, gratuit)

Le site est statique : Cloudflare Pages le construit à chaque envoi sur GitHub (branche `main`),
adresse https://clips-studio-e8a.pages.dev.

| Réglage Cloudflare Pages | Valeur |
| --- | --- |
| Commande de construction | `npm run build` |
| Dossier de sortie | `out` |
| Version de Node | fichier `.node-version` (22.23.4) |
| Variables (valeurs PUBLIQUES de `.env.local`) | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, et celles des drives configurés |

Côté Supabase, la même adresse est ajoutée : Authentication › URL Configuration › Redirect URLs
(`https://<adresse>.pages.dev/**`) et le secret `ALLOWED_ORIGINS`.

Version de test, non indexée (`public/robots.txt` et `X-Robots-Tag` dans `public/_headers`) :
à retirer à l'ouverture au public, qui demande d'abord la structure juridique, Gemini payant,
un service d'envoi d'e-mails et les mentions légales.

## Import depuis un drive

Menu **+** › **Depuis un drive** : Google Drive, Dropbox et MEGA. Chaque service ouvre son sélecteur
officiel ; la vidéo est téléchargée **par le navigateur** (rien ne passe par nos serveurs), 4 Go maximum.
Sans identifiant, un service apparaît « À configurer » avec `npm run dev` et est masqué sur le site publié.
OneDrive a été retiré le 13 novembre (compte Azure avec carte bancaire exigé).

- **MEGA** : rien à configurer. Lien de fichier (`mega.nz/file/…#clé`) collé dans le champ ou sur
  l'accueil (Ctrl+V) ; déchiffré par le navigateur. Liens de dossier non pris en charge.
- **Google Drive** et **Dropbox** : identifiants gratuits, dans `.env.local` **et** dans les variables
  de Cloudflare Pages, puis redéployer.

### Google Drive (gratuit, sans carte bancaire)

Console Google Cloud, projet `clips-studio` (client OAuth existant : `NEXT_PUBLIC_GOOGLE_CLIENT_ID`).

1. API et services › Bibliothèque : activer **Google Picker API** et **Google Drive API**.
2. Identifiants › Créer des identifiants › **Clé API**. Restreindre la clé : sites web
   `http://localhost:3000/*`, `https://clips-studio-e8a.pages.dev/*` et `https://docs.google.com/*`
   (indispensable, sinon « API developer key is invalid ») ; API : Google Picker API.
   → `NEXT_PUBLIC_GOOGLE_API_KEY`.
3. IAM et administration › Paramètres : **Numéro du projet** → `NEXT_PUBLIC_GOOGLE_APP_ID`.
4. Client OAuth : origines JavaScript `http://localhost:3000` et `https://clips-studio-e8a.pages.dev`.
5. Écran de consentement OAuth › Accès aux données : `…/auth/drive.file` (fichiers choisis seulement).
   En mode Test, ajouter les adresses de l'équipe comme utilisateurs test.

### Dropbox (gratuit, sans carte bancaire)

1. https://www.dropbox.com/developers/apps › Create app › Scoped access › App folder.
2. Settings › **Chooser / Saver / Embedder domains** : `localhost` et `clips-studio-e8a.pages.dev`.
3. **App key** → `NEXT_PUBLIC_DROPBOX_APP_KEY` (jamais l'« App secret »).
