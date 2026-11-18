# Clips Studio (ClipIA) — B-Roll automatiques

Écrit le 17 novembre 2026 (soir). Demande du porteur : une option facultative, jamais activée par
défaut, qui illustre les clips avec de vraies vidéos libres de droits, sans vidéo générée par IA.
Destinée aux podcasts, interviews audio, narrations et commentaires sans montage face caméra.
**Offres Pro et Ultra** (décision du porteur du 17/11, après l'estimation du coût). **Pixabay
seulement** : Pexels ne délivre plus de clé API (constat du porteur, 17/11).

## Parcours
1. L'utilisateur active « B-Roll automatiques » avant d'importer (bouton **Préférences** à côté de
   « + Importer », onglet Contenu ; depuis le 18/11, plus d'interrupteur sous le cadre). Réglable aussi pour une seule vidéo. L'option reste ensuite activée pour les imports suivants.
2. Chaque clip créé à partir d'un moment (`useMomentClips`) reçoit `broll = { status: "pending" }`.
   Sans l'option, ou en Gratuit, rien n'est ajouté (les anciens clips ne sont jamais touchés).
3. `useAutoBroll` (cadre des pages de travail) envoie ensemble les textes des clips en attente
   (10 au plus par demande) à la fonction serveur `broll`, une seule fois par clip et par visite.
4. La fonction fait choisir par Gemini les passages à illustrer (3 au plus par clip, 1,5 à 6 s,
   jamais pendant l'accroche ni la dernière seconde, espacés, mots-clés en anglais), puis cherche
   chaque mot-clé dans Pixabay (cache partagé de 24 h) et renvoie des vidéos candidates.
5. Le navigateur choisit la meilleure vidéo de chaque passage (`lib/broll/plan.ts`) : verticale
   d'abord, puis assez grande pour remplir 1080 × 1920 une fois recadrée, puis assez longue, puis
   l'ordre de Pixabay ; jamais deux fois la même vidéo dans le projet. 7 autres propositions sont
   gardées pour le studio. Un passage sans vidéo convenable n'affiche rien.
6. Aperçu du studio (`CompositionStage`) : pendant un passage, la vidéo légère de Pixabay remplit
   l'image 9:16 (recadrage centré), muette, synchronisée avec la lecture ; accroche et sous-titres
   par-dessus ; pastille « B-Roll · Pixabay » qui mène à la page de la vidéo (crédit de l'auteur).

Échec (offre, réseau, clé absente, fonction pas à jour) : le clip passe en `failed` avec le message,
sans nouvel essai automatique ; le panneau B-Roll du studio l'affiche, avec « Réessayer ».

7. **Panneau B-Roll du studio** (`src/components/studio/BrollPanel.tsx`, sous « Montage intelligent ») :
   état (recherche en cours, échec et message, rien à illustrer), puis chaque passage : vignette (un
   clic place la lecture dessus), mots-clés, instant et durée, pourquoi, auteur (lien Pixabay) ;
   « Plus tôt / Plus tard » et « − / + » (pas de 0,5 s ; dans le clip, sans toucher les voisins,
   1 à 8 s, jamais plus long que la vidéo) ; « Changer » (autres vidéos, pastille 9:16 pour les
   verticales ; l'ancienne reste proposée) ; « × » (retirer). « Ajouter des B-Roll » pour un clip
   créé sans l'option, « Réessayer » après un échec, « Relancer la recherche » si rien n'a été trouvé.
   Règles : `removeBrollSlot`, `swapBrollMedia`, `adjustBrollSlot` (lib/broll/plan.ts, testées).

Premier essai du porteur (18/11) : aucun B-Roll, sans message. Cause : fonction `broll` déployée à
00 h 00, avant l'étape 2 (version qui attendait des mots-clés) ; le site lui envoyait déjà des clips
→ refus « Demande invalide », enregistré sur chaque clip mais pas encore affiché. Et la migration de
l'étape 1 avait nommé la colonne `queries` (`clips` depuis) : la migration la renomme désormais.

## Où est le code
- `src/components/home/BrollToggle.tsx` (accueil), `Settings.tsx` › `BrollSetting`, préférence `brollAuto`.
- `src/lib/offer.ts` › `brollAllowed` (Pro, Ultra, développeur) ; même règle dans la fonction.
- `src/lib/edit-plan.ts` : `Clip.broll` (`ClipBroll`, `BrollSlot`, `BrollMedia`).
- `src/lib/broll/search.ts` (appel et contrôles : instants dans le clip, adresses https de Pixabay
  seulement), `src/lib/broll/plan.ts` (règles pures), `src/state/useAutoBroll.ts`, `project.tsx` › `setBroll`.
- `supabase/functions/broll/index.ts` ; migration `20261117230000_broll.sql` (`broll_cache`,
  `broll_requests`). Secrets : `PIXABAY_API_KEY` (et `GEMINI_API_KEY`) ; modèle `GEMINI_BROLL_MODEL`
  (sinon `GEMINI_MODEL`).
- Tests : `tests/broll.test.ts` (offre, réglage, normalisation identique site / serveur, contrôles,
  choix sans répétition, passage montré).

Pourquoi un appel à part plutôt que dans l'analyse des moments forts (changement du plan initial) :
l'analyse est gardée dans le navigateur et n'est pas refaite quand on rouvre une vidéo ; activer les
B-Roll ensuite aurait coûté une analyse entière, et modifier ses consignes risquait de dégrader le
choix des clips. Coût équivalent (seul le texte des clips retenus est relu).

8. **Export** (étape 4, 18/11, `src/lib/broll/export.ts`, branché dans `lib/video/export-clip.ts`) :
   les vidéos des passages du clip sont téléchargées en HD au début de l'export (15 % de la
   progression), directement depuis Pixabay (GET simple ; fichier léger en secours), décodées par
   Mediabunny déjà recadrées en 9:16 (`CanvasSink`, « cover »), puis posées image par image pendant
   leurs passages, avant l'accroche et les sous-titres ; le son reste celui du clip. Vidéo impossible
   à télécharger ou à lire : passage exporté sans illustration, avertissement. Un clip avec des B-Roll
   passe toujours par le rendu image par image (`needsCompositing`). B-Roll encore en recherche au
   moment d'exporter : l'export les attend 60 s au plus (`project.tsx`, `BROLL_WAIT_MS`), sinon
   exporte sans eux avec un message. Aide : Studio › « B-Roll automatiques ».
   **Vérifié dans le navigateur le 18/11** (page d'essai temporaire, supprimée) : export 1080 × 1920
   de `demo.mp4` avec une vidéo Pixabay de 3 à 6 s : image d'origine avant et après, vidéo Pixabay
   pendant, accroche par-dessus ; vidéo introuvable → export complet avec l'avertissement.

## Limites connues
- Aperçu des clips sans montage automatique (recadrage simple, `PreviewStage`) : pas de B-Roll dans
  l'aperçu (ils sont bien dans l'export).
- Parcours complet (vraie recherche Gemini + Pixabay, panneau du studio) pas encore essayé par
  Claude, faute de compte Pro dans son navigateur de test ; coût réel à relever dans le journal de la
  fonction `broll` (« jetons … coût $ »).

## Pixabay (vérifié le 17/11 sur ses pages officielles)
- API gratuite ; 100 recherches par minute ; résultats gardés 24 h (table `broll_cache`) ; provenance
  indiquée là où les résultats s'affichent (pastille de l'aperçu, panneau du studio : auteur et lien) ; pas
  de téléchargement en masse (seules les vidéos retenues sont téléchargées, par l'utilisateur).
- Licence : usage gratuit et commercial, modification permise, crédit non obligatoire ; interdits :
  revendre ou distribuer tel quel, usage trompeur, marques reconnaissables pour vendre des produits.
- Lecture par le navigateur : autorisée sur un GET simple (`Access-Control-Allow-Origin: *`) ; le
  pré-vol OPTIONS est refusé (ne pas ajouter d'en-tête). Vérifié aussi : chargement depuis le site,
  dessin dans un canevas et lecture des pixels (nécessaire pour l'export).
- Pas de filtre « vertical » : surtout du paysage (fichier 4K préféré s'il pèse moins de 60 Mo,
  sinon Full HD, plus doux une fois recadré).

## Coût estimé (à mesurer : la fonction note les jetons et le coût dans son journal)
- Pixabay : 0 €. Téléchargement des vidéos : 0 € pour Clips Studio (fait par le navigateur).
- Choix des passages (Gemini 3.5 Flash-Lite, toutes offres) : ≈ 7 000 jetons lus et 1 500 écrits
  pour 10 clips, soit ≈ 0,006 $ par vidéo. Garde-fou : 100 clips par compte sur 24 h (≈ 0,06 $ par
  jour au pire, ≈ 1,8 $ par mois pour un compte qui en abuserait chaque jour).
