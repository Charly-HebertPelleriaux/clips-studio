# Clips Studio (ClipIA) — Offres Gratuit, Pro et Ultra : quotas, coûts, contrôles

Écrit le 15 novembre 2026, complété le 17/11 (recherche IA, analyse visuelle). **Seul doc qui fait
foi pour les chiffres des offres.** Prix et quotas = recommandations de Claude, à valider par le
porteur ; aucun paiement réel (offre activée à la main en base). Migrations et déploiement : voir
`clipia-03-a-faire.md`.

## Les trois offres (table `plans`, appliquées par le serveur ; valeurs de secours dans `lib/offer.ts`)
| | Gratuit | Pro (remplace Premium) | Ultra |
| --- | --- | --- | --- |
| Prix TTC | 0 € | 12 €/mois ou 120 €/an | 29 €/mois ou 290 €/an |
| Minutes d'IA / mois (1 min = 1 min de son transcrite, remise à zéro le 1er, heure de Paris) | 210 (3 h 30) | 600 (10 h) | 2 400 (40 h) |
| Vidéos analysées / mois | 15 | 60 | 120 |
| Durée max d'une vidéo | 20 min | 1 h 30 | 3 h |
| Clips par vidéo | jusqu'à 3 | jusqu'à 10 | jusqu'à 10 |
| Recherches IA / mois (17/11) | 20 | 150 | 300 |
| Analyses visuelles / mois (17/11) | 0 | 60 | 120 |
| B-Roll automatiques (17/11, soir) | non | oui | oui |
| Transcription | Whisper Large v3 Turbo | Turbo | **Whisper Large v3 (haute précision)** |
| Analyse des moments forts | Gemini 3.5 Flash-Lite | Flash-Lite | **Gemini 3.5 Flash, réflexion « low » (approfondie)** |
| Amélioration de la qualité | Netteté HD | Netteté HD + IA | Netteté HD + IA |
| Sous-titres karaoké / viraux, montage intelligent, silences, prises ratées, volume, accroches, textes de publication, consigne, recherche par mots-clés, export 1080p sans filigrane, SRT, historique, performances, profil | oui | oui | oui |

- Garde-fous communs : 30 analyses / 24 h ; recherche IA 100 / 24 h et 10 / min ; analyse visuelle 30 / 24 h. Compte développeur = droits Ultra.
- Durées maximales décidées par le porteur le 15/11 au soir (20 min / 3 h / 3 h 30), ramenées le 26/11 à 20 min / 1 h 30 / 3 h (migration `20261126090000_duree_max_pro_ultra.sql`). Les 210 min du Gratuit avaient été choisies pour permettre une vidéo de 3 h 30 : à revoir si le porteur le souhaite (60 à 120 min suffisent pour 3 à 6 vidéos de 20 min).
- Page `/offres` : 3 cartes, mensuel/annuel, « Recommandé » sur Pro, « La plus complète » sur Ultra, durée max et point fort de chaque carte, tableau comparatif (dont « Recherches IA par mois »). N'affiche « Chiffres à jour indisponibles » que si la base ne répond pas. Jauges : menu du compte et Paramètres › Compte (minutes, vidéos, recherches IA). « Mettre à niveau » masqué en Ultra.

## Les fonctions coûteuses (coût pour Clips Studio)
Montage, cadrage, visages, réactions, sons, silences, volume, export et super-résolution IA tournent sur l'ordinateur de l'utilisateur : 0 € serveur. Seuls le son (Groq) et le texte ou les images (Gemini) coûtent à l'usage.
1. **Analyse approfondie** (Gemini 3.5 Flash, 1,50 $ / 9 $ par M jetons) : ≈ 0,06 $ (10 min) à 0,18 $ (3 h) par vidéo, 0,12 $ pour 1 h (≈ 5 × l'analyse standard). → Ultra, bouton « Réflexion » en Auto ou Supérieur (Standard : Flash-Lite, même en Ultra).
2. **Transcription haute précision** (Whisper Large v3, 0,111 $/h) : 2,8 × la standard ; 4,44 $ pour 40 h. → Ultra.
3. Transcription standard (Whisper Turbo, 0,04 $/h, minimum 10 s par envoi) : base de tout. Toutes offres.
4. Détection des moments forts + accroches + notes + textes de publication (Gemini 3.5 Flash-Lite, 0,30 $ / 2,50 $ par M jetons) : 0,008 à 0,04 $ par vidéo, surtout la sortie (≈ 600 jetons par clip, + ≈ 300 pour les textes de publication). Toutes offres.
5. **Analyse visuelle** (Flash-Lite, images à 280 jetons) : ≈ 0,01 $ (Pro) / 0,02 $ (Ultra) par analyse, budget plafonné à 0,012 / 0,025 $. Pire cas : ≈ 0,7 $/mois (Pro), ≈ 2,4 $/mois (Ultra). Depuis le 26/11 (« Analyse approfondie » dans le menu « Réflexion ») : en Ultra, Auto ou Supérieur, les images passent par Gemini Flash, même budget plafonné (donc moins d'images vues). Détail : `clipia-11-analyse-visuelle.md`.
6. **Recherche IA** (Flash-Lite, texte seul) : ≈ 0,002 $ (20 min), 0,006 $ (1 h), 0,017 $ (3 h) par recherche sans cache. Pire cas : ≈ 0,04 $ (Gratuit), ≈ 1,3 $ (Pro, vidéos de 1 h 30), ≈ 5 $ (Ultra, 3 h) par mois. Détail : `clipia-12-recherche.md`.
7. **B-Roll automatiques** (Pro, Ultra) : banque Pixabay gratuite, vidéos téléchargées par le navigateur de l'utilisateur (0 € de bande passante) ; seul coût : le choix des passages par Gemini Flash-Lite sur le texte des clips retenus, ≈ 0,006 $ par vidéo (estimé, à mesurer) ; garde-fou de 100 clips par compte sur 24 h (≈ 1,8 $ par mois au pire pour un compte abusif). Détail : `clipia-27-broll.md`.
8. Comptes, historique, e-mails, modèle IA servi (Supabase, Resend) : quasi nul par utilisateur, mais frais fixes ≈ 45 $/mois dès le passage en payant (Supabase Pro 25 $, Resend 20 $).
Écartées (bien plus chères, non mises en place) : super-résolution ou rendu sur serveur (0,4 à 3,7 $ par minute de clip chez les prestataires), recherche d'actualité par Google Search dans Gemini (14 $ / 1 000 recherches, jusqu'à des dizaines par appel), envoi de la vidéo complète à une IA (seules quelques images choisies sont envoyées).

## Hypothèses du calcul (script `modele_couts.py` dans la conversation du 15/11)
320 jetons par minute de parole, 4 000 jetons fixes (consignes + schéma), 600 jetons par clip en sortie (650 en approfondi), réflexion 400 jetons (Lite) / 3 000 (Flash « low »), 1 $ = 0,87 €, TVA 20 %, prestataire de paiement 5 % + 0,50 $ (Paddle / Lemon Squeezy), cotisations micro-entreprise 23,2 % (BNC, à confirmer). **Aucune mesure réelle des jetons** : à vérifier dans Google AI Studio et avec `supabase/couts-vision.sql` (coût réel de chaque analyse visuelle) ; `analyze` renvoie aussi son coût.

## Coûts et marges par abonné et par mois (vidéos de 1 h ; calculés le 15/11, avant la baisse des durées max, sans recherche IA ni analyse visuelle)
- Coût IA ($) à 10 / 50 / 100 % du quota et pire cas : Gratuit 0,02 / 0,10 / 0,19 / 0,27 ; Pro 0,06 / 0,32 / 0,64 / 0,91 ; Ultra 0,94 / 4,68 / 9,36 / 13,32.
- Recette nette (après TVA et frais de paiement) : Pro 8,96 € (mensuel) / 7,80 € (annuel) ; Ultra 22,28 € / 18,89 €.
- Marge Pro : 8,9 € → 8,2 € (pire), soit 91-99 %. Marge Ultra mensuel : 21,5 € (10 %) / 18,2 € (50 %) / 14,1 € (100 %) / 10,7 € (pire) ; annuel : 18,1 / 14,8 / 10,8 / 7,3 €. Après cotisations, pire cas Ultra annuel : ≈ 2,9 €.
- **Effet des ajouts du 17/11 (à arbitrer)** : avec l'analyse visuelle au pire cas, la marge Ultra annuelle au pire cas après cotisations tomberait vers ≈ 0,8 € (pistes : budget Ultra plus bas, ou 60 analyses visuelles) ; la recherche IA au pire cas (≈ 6 $/mois en Ultra, ≈ 2,6 $ en Pro) n'a pas encore été intégrée au calcul des marges.
- Parc de 10 000 comptes (90 % Gratuit dont 40 % actifs, 7 % Pro, 3 % Ultra, 30 % en annuel) : ≈ 12 400 €/mois de recette nette, ≈ 1 600 € d'IA (dont ≈ 220 € pour les gratuits), marge ≈ 10 700 € (≈ 7 900 € après cotisations). Scénario prudent (2 % de payants, gratuits très actifs) : 2 290 € de recette, 1 080 € d'IA, marge ≈ 1 170 €.
- Frais fixes couverts dès ≈ 5 abonnés Pro.
- Variantes comparées pour Ultra : 1 800 / 2 400 / 3 000 min × 120 / 150 / 200 vidéos × 29 / 34 € ; retenu 2 400 min, 120 vidéos, 29 € (positif dans tous les cas ; 200 vidéos rendait le pire cas annuel quasi nul).

## Contrôles côté serveur (aucun contournement par le navigateur)
- Migration `20261115120000_offres_gratuit_pro_ultra.sql` : colonnes `price_month_cents`, `price_year_cents`, `analyses_per_month`, `ai_enhance`, `hq_transcription`, `deep_analysis`, `sort_order` ; offres free/pro/ultra (durées max 20 / 180 / 210 min) ; comptes Premium → Pro, offre premium supprimée ; `mon_offre` / `offre_de` renvoient les nouveaux champs et `analyses_used`. Puis `ai_searches_per_month` (migration recherche IA) et `visual_analyses_per_month` (migration analyse visuelle).
- **Réservations sous verrou AVANT l'appel à l'IA** : `reserver_transcription` (minutes, tolérance 60 s pour le chevauchement des tranches), `reserver_analyse` (vidéos du mois + 30 / 24 h), `reserver_recherche`, `reserver_vision` ; `regler_consommation` ajuste à la durée réelle mesurée par Groq ou rembourse si l'IA échoue. Corrige deux failles d'avant le 15/11 : demandes simultanées qui passaient toutes avant d'être comptées ; analyses Gemini non limitées par l'offre.
- `transcribe` : durée de vidéo vérifiée selon l'offre (« Vidéo trop longue pour l'offre … »), durée réservée = max(annoncée, poids / 4 000 o/s, 10 s), tranche > 700 s refusée, modèle choisi par l'offre (`GROQ_MODEL`, `GROQ_HQ_MODEL`).
- `analyze` : même contrôle de durée, texte ≤ 5 000 + 2 500 caractères par minute annoncée, clips plafonnés, modèle choisi par l'offre (`GEMINI_DEEP_MODEL` = gemini-3.5-flash, `GEMINI_DEEP_THINKING` = low ; secours sur l'analyse standard, champ `mode` dans la réponse).
- Amélioration IA : modèle (4,9 Mo) servi par Supabase Storage, dossier privé `modeles`, règle `droit_amelioration_ia()` (Pro, Ultra, développeur) ; retiré du site publié par `nettoyer-build.mjs`.
- Sous-titres karaoké et viraux ouverts à toutes les offres : calculés dans le navigateur, impossibles à réserver côté serveur et sans coût → pas de restriction affichée qui ne serait pas réellement appliquée (revient sur la décision du 10/11, à valider).
- Site : `lib/offer.ts` (KNOWN_PLANS, planFromRow, `analysisBlocker` vérifié AVANT la transcription, `searchBlocker`, `aiEnhanceAllowed`, `visualTier`), tests `tests/offer.test.ts`.

## Programme créateur (24/11)
Réduction 5 % pendant 12 mois et commission 15 % du HT encaissé pendant 12 mois, sur Pro et Ultra (réglables dans `/admin`). Coût pour un Ultra mensuel apporté : ≈ 4,50 € de marge en moins par mois pendant 12 mois (13,60 → 9,11 € avec TVA, usage typique). Le pire cas Ultra (déjà négatif) baisse encore de ≈ 3,7 €/mois. Frais Stripe pris en compte : 1,5 % + 0,25 € par paiement, Billing 0,7 %, Connect ≈ 2 € par mois de versement + 0,25 % + 0,10 €. Détail : `clipia-34-programme-createur.md`.

## Risques
Hypothèses de jetons non mesurées ; hausses de prix (Flash-Lite est passé de 0,25 à 0,30 $) ; limites de Groq plus basses pour Large v3 ; comptes gratuits multiples et comptes supprimés puis recréés (≤ 0,25 € chacun par mois ; prévoir un captcha) ; Gemini payant obligatoire avant l'ouverture (EEE) ; statut juridique, TVA et cotisations à faire valider ; résiduel : durée de son sous-déclarée rattrapée seulement après coup (demandes simultanées), modèle IA public sur GitHub récupérable par un utilisateur très technique (sans coût serveur).
