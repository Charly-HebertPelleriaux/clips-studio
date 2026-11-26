# Clips Studio (ClipIA) — État du site

Doc de référence : décrit ce qui existe vraiment dans le code. État au 17 novembre 2026 (soir),
vérifié dans le dossier `PROJET\clips-studio` (branche `main`, dernier commit « Pages Profil et
Transparence », envoyé sur GitHub). Détails de chaque fonction dans les docs 10 à 33 (voir
`clipia-00-sommaire.md`) ; décisions et méthode dans `clipia-02-decisions-et-methode.md`.

## En une phrase
Site web statique qui transforme une vidéo longue en clips verticaux de 15 à 45 s (accroche,
sous-titres, montage automatique, silences retirés), exportés en MP4 1080 × 1920 **dans le
navigateur**. Seuls le son (transcription), le texte (analyse, recherche IA) et, pour Pro/Ultra avec
accord, quelques images choisies (analyse visuelle) partent vers des services d'IA ; la vidéo ne
quitte jamais l'ordinateur.

## Nom et identité
- Nom affiché provisoire « Clips Studio », nom de code `clips-studio`, défini uniquement dans `src/config/product.ts`. « ClipIA » = nom du projet Claude, provisoire aussi.
- Thème sombre par défaut (clair et « système » dans Paramètres), orange de marque, couleurs en jetons dans `src/app/globals.css`. Depuis le 26/11 : graphite légèrement chaud (« banc de montage ») et titres en Bricolage Grotesque (texte courant en Plus Jakarta Sans).
- Interface en français et en anglais (`src/i18n/fr.ts` et `en.ts`, même forme imposée par TypeScript ; tous les textes passent par `t`).

## Pages
| Adresse | Rôle | Accès |
| --- | --- | --- |
| `/` | Accueil, sur le modèle des sites d'IA (refonte du 17/11, allégée le 25/11) : frise animée, titre sur deux lignes, lien « Reprendre » si un projet est ouvert, cadre de saisie permanent au centre (vidéos en pièces jointes, consigne, « + Importer », envoi), question sur l'analyse approfondie (Pro/Ultra, une fois), boutons « Réflexion » (Auto / Standard / Supérieur, et « Analyse approfondie ») et micro (saisie vocale) à gauche de l'envoi, bouton « Préférences » à côté de « + Importer » (fenêtre des préférences de montage, `clipia-28-preferences-montage.md`), 3 garanties (export 1080p, sans filigrane, vidéo gardée sur l'ordinateur). Plus de salutation personnalisée | tous |
| `/resultats` | « Clips détectés » : tous les clips sur un écran, aperçu fidèle à l'export ; par carte : Exporter / Télécharger · Partager · Modifier, « Pourquoi cette note ? », « Textes de publication », « Sous-titres .srt », « Résultats publiés » ; en haut : Tout exporter, Rechercher | tous (actions = compte) |
| `/studio` | « Monter » : un seul clip à la fois | compte (`AccountGate`) |
| `/performances` | Résultats réels des clips publiés (`clipia-31-performances.md`) | compte |
| `/profil` | Profil, statistiques, distinctions, suppression du compte (`clipia-32-profil-transparence.md`) | compte |
| `/offres` | Gratuit / Pro / Ultra, mensuel ou annuel, tableau comparatif (`clipia-30-offres-et-couts.md`) | tous |
| `/parametres` | Général, Montage, Compte, Offre et utilisation (comptes), Données et confidentialité (`#general`, `#montage`, `#compte`, `#offre`, `#donnees`), avec recherche | tous |
| `/aide` | Manuel FR/EN avec recherche et sommaire (`src/content/help.ts`) | tous |
| `/transparence` | Fonctionnement réel du service (`src/content/transparency.ts`) | tous |
| `/connexion` | Retour du lien e-mail | tous |
| `/diagnostic` | Outil de développement : encodeurs ; bancs du montage, des sons, des réactions, de la qualité, de l'analyse visuelle | non lié dans l'interface |
| `/clips` | Ancienne page, redirige vers `/resultats` | — |

En-tête des pages de travail : étapes **Résultats › Monter** (`src/config/navigation.ts`, verrous dans `src/lib/journey.ts`).

## Parcours
1. **Import (accueil)** : cadre de saisie permanent (`src/components/composer/Composer.tsx`) : vidéos ajoutées en haut (avec ×), consigne facultative toujours visible (`clipia-10-analyse-ia.md`), « + Importer » en bas à gauche (fichiers, dossier, depuis un drive : `clipia-33-import-drives.md`), flèche d'envoi en bas à droite (grise sans vidéo), précédée de « Réflexion » (modèle de l'analyse : Auto = le meilleur de l'offre, Standard = Flash-Lite, Supérieur = Flash, Ultra ; plus « Analyse approfondie » oui/non, Pro/Ultra, qui vaut accord pour l'envoi des images ; `src/lib/ai/level.ts`) et du micro (dictée du navigateur, Chrome/Edge/Safari, masqué ailleurs) (26/11). Entrée lance l'analyse (sans vidéo : message « Ajoutez d'abord une vidéo »), Maj+Entrée va à la ligne, « / » place le curseur dans le cadre. Glisser-déposer sur le cadre et Ctrl+V. 20 vidéos max par analyse. Pas d'import par lien YouTube (retiré le 13/11). Le cadre ne converse pas : il lance l'analyse habituelle.
2. **Analyser** : lecture locale de chaque fichier (durée, image, son) ; fichiers illisibles signalés. Une vidéo ouvre `/resultats`, y compris à la reprise d'un projet (26/11, avant : `/studio`).
3. **Résultats** : avec un compte, la détection IA démarre seule, une fois par vidéo, si aucun résultat n'est déjà gardé (transcription → signaux mesurés → analyse visuelle si activée → analyse Gemini). Chaque carte : aperçu (montage auto, accroche, sous-titres), note /100 et ses explications, actions (voir Pages). **Tout exporter (N)** : file d'attente, un à la fois, annulable. **Rechercher** : tiroir de recherche (`clipia-12-recherche.md`).
4. **Studio** : aperçu + timeline du clip seul (refonte « banc de montage » du 26/11 : règle, une piste par élément — accroche, sous-titres, B-Roll, plans, son —, zoom par − / + ou Ctrl + molette, liste des raccourcis avec « ? ») ; bouton « Rechercher » en haut à gauche (même tiroir que Résultats) ; panneau Moments forts en liste dépliable (changer de clip, Exporter / Sélectionner) ; à droite, cinq onglets ouverts par la piste cliquée ou les touches 1 à 5 : Réglages (montage intelligent), Son (silences et hésitations, volume, voix), Légende (sous-titres), Texte (accroche), B-Roll (Pro, Ultra) ; puis **Exportation** (Améliorer la qualité, Exporter le clip, Sous-titres .srt, Partager la vidéo si le navigateur sait partager un fichier).

## Règles d'accès (`lib/journey.ts`, `AccountGate`, fonctions serveur)
- **Sans compte** : importer, vérifier la vidéo, voir `/resultats` et les clips déjà détectés dans ce navigateur, recherche par mots-clés. Pas d'IA, pas de montage, pas d'export : chaque action ouvre la connexion, puis reprend.
- **Avec un compte** (gratuit) : détection IA, studio, export, historique sur le compte, recherche IA, performances, profil. Quotas selon l'offre (`clipia-30-offres-et-couts.md`).
- Connexion **uniquement par lien e-mail** (Supabase Auth, sans mot de passe). Session vérifiée auprès de Supabase (`auth.getUser`). « Se déconnecter » = ce navigateur ; « Se déconnecter partout » dans Paramètres.
- Compte **développeur** (`profiles.developer`, posé par `supabase/acces-developpeur.sql`) : droits Ultra.
- Limite connue : montage, sous-titres animés et export tournent dans le navigateur ; leur réservation aux comptes est imposée par l'application, pas par un serveur.

## Interface commune
- **Barre latérale** rétractable : Nouveau projet, Performances, historique groupé par date (Aujourd'hui, Hier, 7 j, 30 j, plus ancien), « Cette session », renommer (crayon ou F2), retirer, icône graphique au survol d'un projet exporté (→ ses performances). 100 projets gardés et affichés (plafond de la base) ; au-delà, les plus anciens sont retirés du compte.
- **Menu du compte** (bas de la barre ; avatar et nom suivent le profil) : Profil, Paramètres, Langue › (FR/EN), Aide, Transparence, Mettre à niveau (masqué en Ultra), Se déconnecter ; jauges « Minutes d'IA », vidéos et recherches IA. Invité : Voir les offres, Se connecter.
- **Reprise d'un projet** : le montage (clips, accroches, sous-titres, découpage corrigé, réglages) est restauré si la vidéo est disponible (ouverte, importée pendant la visite, vidéo de test, ou accès retenu par Chrome/Edge) ; sinon bandeau « Sélectionner la vidéo ».
- **Paramètres** (refonte du 17/11, `src/app/parametres/Settings.tsx`) : ordinateur = sommaire à gauche (titre, recherche, parties) et partie à droite ; téléphone = liste des parties puis partie choisie (bouton retour, retour du téléphone géré). La recherche parcourt tous les réglages, utilisables sur place. Général (thème, langue Automatique/FR/EN, réduire les animations, renforcer le contraste — tous deux grisés et activés si le système le demande —, notification de fin d'export) ; Montage, pour les nouveaux clips (silences et hésitations et leur intensité, harmoniser le volume, style des sous-titres Classique/Karaoké/Viral et couleur du karaoké, analyse visuelle oui/non) ; Compte (adresse, profil, se déconnecter / partout, « Supprimer le compte » qui mène à `/profil#compte`) ; Offre et utilisation, comptes seulement (offre, mise à niveau, jauges minutes / vidéos / recherches IA / analyses visuelles, date de remise à zéro, durée max et clips par vidéo) ; Données et confidentialité (nombre d'éléments gardés dans le navigateur et « Effacer », « Réinitialiser les préférences », lien Transparence). Tout est enregistré aussitôt dans le navigateur (`clips-studio:preferences`), pas sur le compte.
- **Clavier** : raccourcis et règles de focus dans `clipia-26-clavier-et-interactions.md`.
- Bandeau navigateur : si le navigateur ne sait pas encoder le H.264 en 1080p (Firefox aujourd'hui), export bloqué et conseil Chrome/Edge.

## Ce qui est gardé où
- **Navigateur** : préférences et historique local (localStorage) ; transcriptions (avec sons reconnus et réactions visibles), analyses, montages, recherches IA et pistes visuelles (IndexedDB `clips-studio`, chaque valeur datée) ; accès aux fichiers (File System Access, Chrome/Edge) ; les 3 derniers exports de la visite en mémoire. Jamais la vidéo.
- **Expiration du cache** (`lib/storage/transcripts.ts`, `pruneCache`, une fois par visite au repos) : montages d'une autre version du moteur, montages inutilisés 30 j, recherches IA 60 j, transcriptions/moments et pistes visuelles inutilisés 120 j, 600 entrées au plus (montages d'abord, puis recherches IA).
- **Supabase** (projet « clips-studio », plan gratuit, réf. pbjuluyvfwvjenupxlwx) : `profiles` (offre, développeur, pseudo, nom, bio, couleur ; lecture seule depuis le site), `projects` (noms, réglages, extraits ; ≤ 1 Mo chacun, 100 par compte), `usage_events` (consommation et détails, écrite seulement par les fonctions), `plans` (lecture publique), `clip_performances` (résultats saisis). Storage privé : `modeles` (modèle d'amélioration IA, Pro/Ultra), `avatars`. Règles RLS vérifiées par `supabase/verifier-rls.sql` (27 tests).
- **Fonctions serveur** (4) : `transcribe` (Groq), `analyze`, `search`, `vision` (Gemini). Clés uniquement dans les secrets Supabase (liste complète dans le README du dossier). Pré-vol CORS gardé 2 h, réponses `no-store`.

## Technique
- Next.js 16.4 (export statique `out/`), React 19.3, Tailwind 4, TypeScript. Mediabunny 1.55 (+ encodeur AAC de secours), MediaPipe tasks-vision et tasks-audio 1.2.2 (visages, expressions, sons ; fichiers copiés dans `public/mediapipe` avant `dev`/`build`, modèles versionnés), @supabase/supabase-js 2.118.
- Organisation du code : voir le README du dossier.
- `src/lib/edit-plan.ts` = contrat central : clips (bornes en secondes de la vidéo source, accroche, sous-titres, composition et structure plans/scènes, coupes, `enhance`, `level`), `CLIP_SECONDS` 15–45, `EXPORT_RESOLUTION` 1080p. Versions des moteurs : montage `MONTAGE_ENGINE` 18, silences `TIGHTEN_ENGINE` 3, volume `LEVEL_ENGINE` 1.
- Tests : `npm test` (≈ 490 tests au 17/11 ; 436 au dernier compte rendu complet du PC, le 16/11). `sauvegarder.sh` relance types, tests et construction avant chaque envoi : l'envoi du 17/11 à 18 h 12 est donc passé au vert. Dans l'espace de Claude, les 2 tests de `transcribe.test.ts` échouent toujours (pas d'accès réseau) : ce n'est pas un défaut du code.

## Hébergement de test
- https://clips-studio-e8a.pages.dev (Cloudflare Pages gratuit), reconstruit à chaque envoi sur `main` (`bash scripts/sauvegarder.sh "titre"`).
- Indexable depuis le 25/11/2026 (`public/robots.txt` ouvert ; écrans de travail en « noindex »), en-têtes de sécurité dans `_headers`. Seules les adresses de l'équipe reçoivent les liens (e-mail intégré de Supabase, 2 par heure).
- Origines autorisées des fonctions (`ALLOWED_ORIGINS`) : localhost:3000 et l'adresse Pages.

## Incohérences et points non vérifiés
- L'aide dit « Firefox et Safari ne savent pas encore produire ce format » : vrai pour Firefox, **jamais vérifié pour Safari** (Safari ≥ 16.4 a VideoEncoder). À trancher par un essai sur iPhone.
- Le code de l'ancien cadrage manuel/automatique (`FramingPanel.tsx`, `AutoFraming.tsx`, colonne `plans.auto_framing`, `autoFraming` dans `offer.ts`) est gardé exprès mais n'est plus affiché ni proposé.
- Plusieurs fonctions récentes n'ont jamais été essayées par le porteur dans le studio connecté : liste dans `clipia-03-a-faire.md`.

## Sécurité : risques connus, non corrigeables par le seul code
- Montage, sous-titres animés, amélioration et export contrôlés dans le navigateur (contournables, sans coût serveur).
- Durée de vidéo annoncée par le client : rattrapée après coup par la durée mesurée par Groq ; un dépassement reste possible sur des demandes simultanées.
- Limites de fréquence en mémoire de chaque instance (pas globales) ; l'origine du site peut être imitée (le vrai verrou est le compte).
- Comptes gratuits multiples, et suppression puis recréation d'un compte (quotas remis à zéro) : prévoir un captcha avant l'ouverture.
- Connexion en flux « implicit » (jetons dans l'adresse), choix assumé pour ouvrir le lien dans un autre navigateur. CSP stricte en ESSAI seulement (`Content-Security-Policy-Report-Only` dans `public/_headers`) : à rendre bloquante quand la console n'affiche plus d'écart.
- Accès Gemini **gratuit** actuel : Google peut utiliser les contenus envoyés ; passage au payant obligatoire avant l'ouverture (voir `clipia-41-ouverture-au-public.md`).
