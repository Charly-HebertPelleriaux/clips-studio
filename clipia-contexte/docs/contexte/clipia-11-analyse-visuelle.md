# Clips Studio (ClipIA) — Analyse visuelle des moments forts (Pro, Ultra)

Ajoutée le 17 novembre 2026 (enregistrée dans Git le 17/11 ; migration et déploiement : voir
`clipia-03-a-faire.md`). Complète `clipia-10-analyse-ia.md`.

## Principe
L'analyse visuelle **enrichit** le moteur actuel, elle ne le remplace pas. La vidéo complète reste sur l'ordinateur.
1. Le moteur habituel (transcription, mesures, sons, réactions) choisit les passages candidats (`candidatePayload`, les mêmes que ceux envoyés à `analyze`).
2. Les meilleurs seulement : 12 au plus (Pro) ou 24 (Ultra), 8 au moins s'il y en a assez.
3. 4 images par passage en temps normal (`pickFrameTimes` ; le serveur en accepte 6 au plus) : juste après les sons marquants (acclamations, cris, bruits de jeu…), l'ouverture, la réaction visible la plus forte, un changement de plan, puis réparties. Jamais deux images à moins de 1,5 s ; image presque identique à la précédente non envoyée.
4. Images extraites dans le navigateur (`lib/video/visual-frames.ts`) : 640 px au plus grand côté, JPEG ≤ 90 Ko (qualité 0,7 puis plus basse), 25 s de travail au plus.
5. Fonction serveur **`vision`** (Gemini) : images + texte dit dans le passage (450 caractères au plus) + indices mesurés. Jamais la vidéo, le son ni le nom du fichier ; rien n'est gardé côté serveur.
6. Réponse contrôlée (`parseVisualResults`) : par passage, résumé, événements (action, changement de scène, réaction, objet, texte, sport, jeu, public ; importance 1–3), textes à l'écran (2 au plus, recopiés), instant clé, cohérence parole/image (match, complement, contradiction, unrelated, unknown), intérêt visuel /10, lien avec le récit /10, images inexploitables. Instants pris dans les images réellement envoyées.
7. Réinjection :
   - indices visuels ajoutés aux candidats envoyés à `analyze` (champ `visual`, 400 caractères ; règles supplémentaires dans les consignes **seulement** quand il y en a ; sans eux, demande identique à avant) ;
   - note : `visualBonus`, +6 au plus. Anti-spectacle : intérêt compté seulement jusqu'à « lien avec le récit + 1 » ; contradiction ou sans rapport → 0 ; sous-note narrative < 5 → 40 % ; passage < 45 → 0, < 55 → moitié ; action clé que la parole ne dit pas → +1,5 ; images inexploitables → −3 ;
   - bornes : action clé juste après la fin (ou juste avant le début) incluse si la durée le permet (`includeKeyEvent`) ;
   - vidéo sans parole : 2 × plus de passages choisis au son examinés, reclassés (`rankWithVisual`, −10 si rien à voir), titre = instant clé.
8. « Pourquoi cette note ? » : ce qui est vu, l'instant clé, le texte à l'écran, les points ajoutés.

## Coût et budget
- Images en basse résolution Gemini (`MEDIA_RESOLUTION_LOW` : 280 jetons par image sur Gemini 3, au lieu de 1 120 ; secret `VISION_MEDIA_RESOLUTION`).
- Modèle : Gemini 3.5 Flash-Lite (0,30 $ / 2,50 $ par M jetons) pour Pro et Ultra (`GEMINI_VISION_MODEL`, `GEMINI_VISION_DEEP_MODEL` ; Flash coûte 5 × plus, à n'activer que si le banc le justifie).
- Budget par analyse, estimé AVANT l'appel (client et serveur) : 0,012 $ (Pro), 0,025 $ (Ultra), secrets `VISION_BUDGET_PRO_USD` / `VISION_BUDGET_ULTRA_USD`. Au-delà : moins d'images (2 au moins) puis moins de passages, les moins bien classés d'abord ; numéros d'images ramenés à ceux envoyés.
- Estimation : ≈ 0,01 $ (Pro, 12 × 4 images) et ≈ 0,02 $ (Ultra, 24 × 4). La moitié environ vient de la réponse (texte produit).
- Coût RÉEL mesuré à chaque appel (jetons image / texte / réponse de `usageMetadata`) : renvoyé à l'application et noté dans `usage_events.details`. Requêtes : `supabase/couts-vision.sql`.
- Quotas (à valider) et effet sur les marges : `clipia-30-offres-et-couts.md`. Réservation sous verrou `reserver_vision` (type `vision`), garde-fou 30 / 24 h, remboursée si Gemini échoue.
- Pas d'appel redondant : piste gardée dans le navigateur (`<vidéo>|visual`, 120 jours) ; passages déjà vus réutilisés sans envoi (nouvelle consigne, réouverture) ; une seule analyse visuelle par analyse.

## Confidentialité et accord
- Accord explicite : préférence `visualAnalysis` (`ask` / `on` / `off`, défaut `ask`). Tant qu'elle n'est pas `on`, aucune image n'est envoyée.
- Question posée une fois sur l'accueil, sous le champ de consigne, aux comptes Pro/Ultra (« Analyse approfondie… Activer / Non merci / En savoir plus ») ; depuis le 26/11, nommée « Analyse approfondie » et réglée dans le menu « Réflexion » du cadre de saisie (plus dans Préférences › Contenu) ; en Ultra, Réflexion Auto ou Supérieur, les images passent par Gemini Flash (même budget) ; article d'aide `/aide#analyse-visuelle`.
- Personnes jamais identifiées (consignes : actions et expressions neutres, aucun nom tiré d'un visage).
- **Point à régler avant l'ouverture** : sur l'offre GRATUITE de l'API Gemini, Google peut utiliser les contenus envoyés ; pas sur l'offre payante (de toute façon obligatoire dans l'EEE).

## Mode dégradé
Toute erreur (images illisibles, réseau, quota, refus, réponse vide, délai de 90 s) → analyse habituelle, état `visual: "failed"` ou `"quota"` gardé avec les moments, ligne discrète sur Résultats. Fonction `vision` pas déployée ou base pas migrée → idem.

## Validation (avant / après)
- Banc dans `/diagnostic` › « Analyse visuelle : avant / après » (`VisualLab.tsx`, calculs `lib/ai/visual-bench.ts`) : sur une vidéo déjà analysée, A = moteur habituel, puis analyse visuelle, B = avec elle. Clips réunis, mélangés, notés 1–5 **à l'aveugle** ; puis note moyenne, précision@k (notes 4–5), nDCG@k, clips communs, coût (vision + analyses) et temps (extraction, appel). Synthèse par catégorie (podcast, gaming, live, interview, éducatif), tableau copiable.
- Un essai = 2 analyses + 1 analyse visuelle ; garde-fou 30 analyses / 24 h → 2 vidéos par catégorie et par jour.
- **Aucune mesure réelle encore** (compte développeur, migration, déploiement, puis 2 à 3 vidéos par catégorie).

## Fichiers
- Nouveaux : `src/lib/ai/visual.ts`, `visual-analysis.ts`, `visual-bench.ts`, `src/lib/video/visual-frames.ts`, `src/app/diagnostic/VisualLab.tsx`, `supabase/functions/vision/index.ts`, `supabase/migrations/20261117180000_analyse_visuelle.sql`, `supabase/couts-vision.sql`, `tests/visual.test.ts` (11 tests).
- Modifiés : `lib/ai/moments.ts`, `lib/ai/explain.ts`, `lib/offer.ts`, `lib/preferences.ts`, `state/transcript.tsx`, `i18n/fr.ts`, `en.ts`, `results/ResultsBoard.tsx`, `parametres/Settings.tsx`, `offres/Offers.tsx`, `composer/Composer.tsx`, `content/help.ts`, `diagnostic/Diagnostic.tsx`, `functions/_shared/account.ts`, `functions/analyze/index.ts`, `supabase/config.toml`, `supabase/verifier-rls.sql` (tests 20 et 21).
- Vérifié dans l'espace de Claude : 483 tests OK (+ les 2 échecs connus de `transcribe.test.ts`, réseau) ; fonction `vision` essayée avec un Gemini simulé (validation, budget, renumérotation, quota 402, Gratuit 403, coût noté).
