# Clips Studio (ClipIA) — B-Roll automatiques

Écrit le 17 novembre 2026 (soir). Demande du porteur : une option facultative, jamais activée par
défaut, qui illustre les clips avec de vraies vidéos libres de droits (Pexels, Pixabay), sans vidéo
générée par IA. Destinée aux podcasts, interviews audio, narrations et commentaires sans montage
face caméra. **Offres Pro et Ultra** (décision du porteur du 17/11, après l'estimation du coût).

## Ce qui est fait (étape 1 sur 4)
- **Option** « B-Roll automatiques » sous le cadre de saisie de l'accueil (`src/components/home/BrollToggle.tsx`),
  centrée, discrète, avec « RECOMMANDATION : idéal pour les vidéos sans montage face caméra. »
  Désactivée par défaut ; grisée avec un lien « Pro et Ultra » vers `/offres` sans compte ou en
  Gratuit. Même réglage dans Paramètres › Montage › Analyse. Préférence `brollAuto` (navigateur).
  Une fois activée par l'utilisateur, elle le reste pour les imports suivants (comme les autres réglages).
- **Règle d'offre** : `brollAllowed` (`src/lib/offer.ts`) = Pro, Ultra ou compte développeur ; la
  fonction serveur applique la même règle (refus 403, code `broll-plan`).
- **Fonction serveur `broll`** (`supabase/functions/broll/index.ts`) : reçoit au plus 30 mots-clés
  en anglais, interroge Pexels (vidéos verticales, Full HD au moins) puis Pixabay en complément
  (s'il manque des candidats ou si Pexels est saturé), renvoie au plus 8 vidéos par mot-clé : page,
  auteur, durée, vignette, fichier d'aperçu léger, fichier HD (le plus léger qui remplit 1080 × 1920
  une fois recadré). Aucun appel à une IA. Clés `PEXELS_API_KEY`, `PIXABAY_API_KEY` (secrets).
- **Migration** `20261117230000_broll.sql` : `broll_cache` (résultats gardés 24 h, partagés entre
  comptes, sans lien avec un compte) et `broll_requests` (nombre de mots-clés par compte, pour le
  garde-fou de 400 sur 24 h). RLS activé, aucune règle d'accès pour le site.
- **Côté site** : `src/lib/broll/search.ts` (appel, contrôle des adresses renvoyées : https de
  Pexels, Vimeo ou Pixabay seulement). Tests : `tests/broll.test.ts` (dont normalisation des
  mots-clés identique dans le site et la fonction).

## Étapes suivantes (non faites)
2. **Choix automatique** : la fonction `analyze` propose, pour chaque clip, au plus 3 passages à
   illustrer avec des mots-clés en anglais, dans le même appel à Gemini (option activée seulement),
   avec la consigne de ne rien proposer quand l'image n'apporte rien. Le navigateur choisit la
   meilleure vidéo (verticale ou assez grande, assez longue, jamais deux fois la même dans une
   vidéo). B-Roll visible dans l'aperçu (fichier léger).
3. **Studio** : panneau B-Roll : supprimer, remplacer, voir les alternatives, durée et emplacement.
4. **Export** : fichier HD téléchargé au moment de l'export, dessiné en plein cadre 9:16 sous
   l'accroche et les sous-titres ; aide, Transparence, coûts mesurés.

## Banques vidéo (vérifié le 17/11 sur leurs pages officielles)
| | Pexels | Pixabay |
| --- | --- | --- |
| Prix de l'API | gratuit | gratuit |
| Limites | 200 recherches / heure, 20 000 / mois (illimité gratuit sur demande, avec démonstration) | 100 recherches / minute |
| Obligations | lien visible vers Pexels là où les résultats s'affichent ; ne pas copier le service Pexels | résultats gardés 24 h ; provenance indiquée là où les résultats s'affichent ; pas de téléchargement en masse |
| Licence | usage gratuit et commercial, modification permise, crédit non obligatoire ; interdits : revendre tel quel, personnes montrées de façon dégradante, faux soutien d'une marque | même esprit ; interdits : revendre ou distribuer tel quel, usage trompeur, marques reconnaissables pour vendre des produits |
| Lecture par le navigateur (CORS) | oui (`Access-Control-Allow-Origin: *`) | oui sur un GET simple (le pré-vol OPTIONS est refusé : ne pas ajouter d'en-tête) |
| Vidéos verticales | filtre `orientation=portrait` | pas de filtre (surtout du paysage : recadrage 9:16, fichier 4K préféré) |

Les limites de Pexels valent pour tout le site (une seule clé) : d'où le cache partagé de 24 h, le
garde-fou par compte et Pixabay en relais. **Avant l'ouverture au public : demander à Pexels
l'accès illimité.**

## Coût estimé (à mesurer à l'étape 2)
- Recherche dans les banques : 0 €. Téléchargement des vidéos : 0 € pour Clips Studio (fait par le
  navigateur de l'utilisateur, directement depuis les banques). Fonction serveur : un appel par vidéo.
- Choix des passages : quelques lignes de plus dans la réponse de l'analyse existante (≈ 1 500 jetons
  pour 10 clips) : ≈ 0,004 $ par vidéo (Flash-Lite, Pro), ≈ 0,013 $ (Flash, Ultra).
