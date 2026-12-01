# Clips Studio (ClipIA) — Audit de SupoClip (projet concurrent open source)

Écrit le 29 novembre 2026. Dépôt examiné : `PROJET_CONCURRENT_OPENSOURCE/supoclip-main` (≈ 2 400 fichiers :
FastAPI + workers ARQ/Redis, Next.js, PostgreSQL, ffmpeg, Whisper local, modèles d'IA au choix).

## Licence : idées seulement, aucun code repris
SupoClip est sous « SupoClip Noncommercial Source License 1.1 » : tout usage commercial (dont un
service payant comme Clips Studio) demande l'accord écrit de Shiori LLC. Aucune ligne de son code n'a
donc été copiée. Les règles reprises ci-dessous sont des idées et des seuils, réécrits pour
l'architecture de Clips Studio (navigateur, TypeScript). Les sons et musiques de SupoClip sont sous
CC0 (licence à part) : réutilisables, mais non retenus.

## Ce que fait SupoClip (vérifié dans le code)
- **Serveur** : téléchargement YouTube (proxys, Apify), transcription (fournisseur ou Whisper local),
  analyse par fenêtres de 12 min qui se chevauchent de 2 min, puis reclassement par un second appel
  d'IA ; relecture des bords de chaque clip par l'IA (appels en plus) ; rendu ffmpeg sur serveur.
- **Bornes des clips** (`media/sentence_bounds.py`, `clip_openings.py`) : règles de monteur, par langue.
- **Revue qualité du 21/11** (`docs/clip-quality-review-2026-11-21.md`, 90 clips regardés seconde par
  seconde) : sous-titres figés pendant les pauses, clips qui finissent avant la chute, doublons entre
  clips, bandes noires des films gardées, flash du plan voisin aux bords.
- **Autres** : parcours « série », « sujet », « résumé », « bande-annonce » (plusieurs appels d'IA
  chacun) ; mise en page jeu et interview ; OCR (tesseract) pour éviter le texte de l'image ; musique
  de fond avec atténuation sous la voix ; jurons masqués ; publication TikTok/YouTube ; agent par chat ;
  historique des performances envoyé à l'IA.

## Comparaison et priorités
| Sujet | SupoClip | Clips Studio avant | Décision |
| --- | --- | --- | --- |
| Fin sur une question dont la réponse suit | réponse courte prise (≤ 7 s, ≤ 1,2 s après) | la question restait la fin | **Critique — intégré** |
| Fin sur une annonce (« Je vais vous dire un truc. ») | phrase retirée | gardée | **Critique — intégré** (suite prise si courte, sinon retirée) |
| Ouverture « Mais… », « Parce que… », réponse courte à une question | phrase d'avant prise si proche | pénalité seulement | **Élevée — intégré** |
| Passage en grande partie déjà montré par un meilleur | écarté (> 1/3 commun, ou > 1/2 au total) | raccourci, gardait sa note entière | **Élevée — intégré** |
| Clip trop court prolongé | jusqu'à une fin de phrase | jusqu'à la fin du mot en cours | **Élevée — intégré** |
| Clip trop long recoupé | jamais au milieu d'une phrase | dernière fin de phrase, même une question | **Intermédiaire — intégré** (pas sur une question) |
| Bandes noires incrustées (film, 4:3, téléphone) | mesurées, cadrage sur l'image utile | bandes noires à l'écran | **Élevée — intégré** (moteur de montage 20) |
| Sous-titres figés pendant les pauses | corrigé le 21/11 | déjà coupés aux pauses (0,7 s) et aux fins de phrase | Rien à faire |
| Analyse des vidéos longues par tranches | fenêtres qui se chevauchent + 2e appel | tranches en parallèle avec contexte, un seul tour | Déjà équivalent, moins coûteux |
| Flash du plan voisin aux bords (≤ 0,4 s) | image figée du bon plan | non traité | Intermédiaire — à faire (rendu : il faut garder une image d'avance) |
| Analyser seulement une partie de la vidéo | plage début–fin avant la transcription | non | **Élevée — intégré** (seules les minutes de la partie sont décomptées) |
| Relecture des bords par l'IA, reclassement | appels d'IA en plus | règles locales, 1 appel | Écarté (coût, principe d'un seul appel) |
| Série en parties, résumé, bande-annonce | plusieurs appels par vidéo | non | Faible pour l'instant (coût, interface) |
| Musique de fond, jurons masqués | oui | non | Faible (réglages en plus, poids du site) |
| OCR du texte de l'image | tesseract sur serveur | non | Faible (pas d'équivalent léger dans le navigateur) |
| Publication directe TikTok/YouTube | OAuth serveur | partage depuis le téléphone | Faible (validation des réseaux, coûts) |

## Ce qui a été intégré (29/11)
- Bornes : `tidyBounds` (`lib/ai/editorial.ts`) et `fitClipBounds` / `separateMoments` (`lib/journey.ts`).
  Détail dans `clipia-10-analyse-ia.md` › « Bornes : règles d'un monteur ».
- Bandes noires : `lib/montage/letterbox.ts`, appliqué par le moteur, le changement de cadrage à la
  main et le rendu (Fit, fond flou). Détail dans `clipia-20-studio-montage-export.md`.
- Partie de la vidéo à analyser : `clipia-10-analyse-ia.md` › « Partie de la vidéo à analyser ».
- Tests : `tests/editorial.test.ts`, `tests/journey.test.ts`, `tests/letterbox.test.ts`. Vérifié dans
  Chrome sur une vraie vidéo encodée avec bandes (2,39:1 dans 1280 × 720 : bandes mesurées à 0,6 % près,
  toujours à l'intérieur de l'image) et sur trois vidéos d'essai sans bandes (rien de repéré).
