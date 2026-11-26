# Clips Studio (ClipIA) — Recherche dans la vidéo (mots-clés et IA)

Regroupe les anciens docs « Recherche dans la transcription » (16/11) et « Recherche IA » (17/11).
Les deux modes partagent le même panneau. Enregistré dans Git ; migration et déploiement de la
recherche IA : voir `clipia-03-a-faire.md`.

## Où et comment
- **Studio** : section « Rechercher dans la vidéo » sous la timeline. **Résultats** : bouton **Rechercher** dans l'en-tête, qui ouvre un tiroir à droite (la page reste sans défilement). Pas de nouvelle page.
- Bascule en haut du panneau : **Mots-clés · gratuit** / **Recherche IA**. Les deux modes restent montés (chacun garde sa recherche) ; le dernier mode choisi est retenu pendant la visite.
- **Actions sur un résultat** (communes) :
  - **Retrouver** : dans le clip ouvert du studio, la lecture se place sur le passage et démarre (un passage retiré reprend après la coupe) ; ailleurs, petit lecteur de la vidéo source ouvert dans la ligne (1 s avant → 1,5 s après).
  - **Ouvrir le clip N** : ouvre le clip qui contient le passage, placé dessus (aussi depuis les Résultats → studio).
  - **Créer un clip** (passage hors des clips) : 15 à 45 s depuis le début de la phrase (≤ 6 s avant), fin de mot, sans chevaucher les clips voisins ; désactivé s'il n'y a pas 15 s de place. Pas d'accroche (aucune IA) ; montage auto et silences calculés ensuite comme d'habitude.
- Place du résultat : heure de début (et de fin) en temps de la vidéo source ; s'il est dans un clip : « Clip N · à 0:12 » (temps du clip monté, coupes déduites) ou « retiré au montage » s'il tombe dans un silence, une hésitation ou une prise ratée retirés.
- Sans compte, sur les Résultats : la recherche par mots-clés marche, ouvrir/créer demande la connexion puis reprend l'action ; recherche IA : bouton « Se connecter pour la recherche IA » (un résultat déjà gardé reste consultable).

## Mode 1 — Mots-clés (gratuit, 16/11)
- Retrouver un mot, une expression ou une phrase. Chaque résultat : extrait avec le passage surligné. Clavier dans le champ : ↑ ↓ pour choisir, Entrée = Retrouver. 100 résultats affichés au plus (total indiqué).
- Seule source : la transcription déjà gardée dans IndexedDB (via `state/transcript.tsx`). Aucun appel Groq/Gemini ; marche hors ligne ; aucune transcription lancée (sinon message « pas encore de transcription »). La vidéo n'est jamais lue pour chercher ; le lecteur d'aperçu n'est créé qu'au clic (`preload="metadata"`).
- Tolérances : majuscules, accents, ligatures (œ, æ, ß…), apostrophes, tirets, ponctuation. Recherche au début d'un mot, fin libre (« chat » → « chats », « château », pas « achat »).
- Code : `src/lib/transcript-search.ts` (logique pure : `normalizeForSearch`, `buildSearchIndex`, `searchTranscript`, `hitExcerpt`, `locateHit`, `clipRangeForHit`), `src/components/studio/TranscriptSearch.tsx` (panneau commun et bascule), `lib/playback.ts` (`requestSeek`/`takeSeek`). Tests : `tests/transcript-search.test.ts` (12).

## Mode 2 — Recherche IA (17/11)
Retrouver un passage décrit en langage courant (« le moment où je parle du prix », « quand tout le monde rigole »).
- **Lancer** : bouton **Rechercher avec l'IA** ou Entrée ; rien n'est envoyé en tapant. 3 exemples cliquables qui remplissent le champ (sans envoyer).
- **Coût affiché avant** : « Utilise 1 recherche IA : il vous en reste N sur M ce mois-ci » + « chaque recherche envoyée compte, même sans résultat ; mots-clés gratuits ». Demande déjà faite : **Afficher le résultat déjà obtenu**, « aucune recherche décomptée ». Quota épuisé : message + lien Offres.
- **Résultats** (5 max, du plus pertinent au moins pertinent) : heures, place dans un clip, badge **Correspond** / **Idée proche**, badges de sons (Rires entendus…), texte réel de la transcription (3 lignes), explication courte « Selon l'IA : … ».
- **Qui parle** : si la demande vise une personne (« je », « l'invité », un prénom) et que la transcription ne le montre pas, avertissement unique « vérifiez en écoutant ».

### Garanties (pas d'invention)
- L'IA ne renvoie que des **numéros de lignes** ; instants, texte et clips viennent de la transcription. Numéro inexistant → écarté (contrôle serveur + navigateur). Passage ≤ 12 lignes, pas de chevauchement.
- Consignes : comprendre le sens (synonymes, reformulations, autre langue) ; liste vide si rien ne correspond ; jamais d'attribution de propos (pas de locuteurs : champ `speaker` none / transcript / unverified) ; rires seulement s'ils sont repérés par le son ou écrits dans la transcription.
- Rires, applaudissements, acclamations et cris repérés par la reconnaissance des sons (hors ambiance permanente) ajoutés comme lignes « (rires entendus) » : codes contrôlés par le serveur, jamais du texte libre.

### Coût
- Fonction serveur `search` : Gemini Flash-Lite (`GEMINI_SEARCH_MODEL`, sinon `GEMINI_MODEL`, défaut `gemini-3.5-flash-lite`) pour toutes les offres ; secours `GEMINI_FALLBACK_MODEL`. Réflexion : `GEMINI_SEARCH_THINKING` ou `GEMINI_THINKING`.
- Seul le texte est envoyé ; lignes compactes « numéro|seconde texte » ; texte borné par la durée (comme `analyze`) ; réponse ≤ 1 024 jetons (5 passages, explication ≤ 100 caractères).
- Ordre de la requête : consignes → transcription → demande. Relancer sur la même vidéo réutilise le même début : Google peut appliquer son cache implicite (jetons réutilisés ≈ 90 % moins cher, minimum ≈ 4 096 jetons sur Gemini 3.x ; **non garanti**). Jetons envoyés / réutilisés / produits écrits dans le journal de la fonction (`search … jetons … dont cache …`).
- Estimation (≈ 320 jetons/min de parole, 0,30 $/M en entrée) : ≈ 0,002 $ (20 min), ≈ 0,006 $ (1 h), ≈ 0,017 $ (3 h, durée max Ultra) par recherche sans cache. Quotas et pire cas par offre : `clipia-30-offres-et-couts.md`.
- Réservation sous verrou **avant** l'appel (`reserver_recherche`, type `search` dans `usage_events`), remboursée si Gemini échoue (`regler_consommation`). Garde-fous 100 / 24 h, 10 / min. Jauges : menu du compte, Paramètres › Compte, page Offres.
- Cache navigateur : clé `ai-search|v1|langue|vidéo|empreinte de la transcription|demande normalisée` ; gardé 60 jours ; au-delà de 600 entrées, part après les montages et avant les transcriptions. Une recherche lancée n'est jamais interrompue : son résultat est gardé même si l'utilisateur change de vidéo.

### Fichiers
- Nouveaux : `supabase/migrations/20261117150000_recherche_ia.sql` (commence par vérifier que la migration des offres du 15/11 est passée), `supabase/functions/search/index.ts`, `src/lib/ai/smart-search.ts`, `src/components/studio/SmartSearch.tsx`, `src/components/studio/SearchHitRow.tsx` (ligne de résultat commune), `tests/smart-search.test.ts` (7).
- Modifiés : `functions/_shared/account.ts` (`reserveSearch`, code `searches`), `supabase/config.toml`, `supabase/verifier-rls.sql` (test 19), `TranscriptSearch.tsx`, `lib/offer.ts` (`aiSearchesPerMonth`, `remainingSearches`, `searchBlocker`), `lib/storage/transcripts.ts`, `auth/CreditMeter.tsx`, `parametres/Settings.tsx`, `offres/Offers.tsx`, `i18n` (section `smartSearch`), `content/help.ts` (« Rechercher dans la vidéo », « Recherche IA »), `tests/offer.test.ts`, `tests/storage.test.ts`.
