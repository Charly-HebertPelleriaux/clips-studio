# Clips Studio (ClipIA) — Analyse concurrentielle face à OpusClip

Écrit le 16 novembre 2026 ; suivi des options mis à jour le 17/11. Doc complet (tableau, options,
matrice impact × effort, sources) : https://claude.ai/artifact/ENsoMdKravWR4sVq7tc64c
Propositions de Claude ; seules les options marquées « fait » ont été demandées et réalisées.

## Constat du 16/11 (14 fonctionnalités examinées)
- À niveau ou mieux : note /100 expliquée, sous-titres (karaoké, viral), silences et hésitations (pauses raccourcies, respirations gardées).
- En partie : analyse multimodale et compréhension visuelle/sonore (son + texte, l'image ne servait qu'au cadrage), recadrage (pas d'orateur actif, 9:16 seul).
- Absents le 16/11 : émotions/actions, recherche par consigne, montage conversationnel, B-roll, débruitage, publication, suivi des performances, titres/hashtags.
- OpusClip : ClipAnything (image + son + sentiment, prompts), Virality Score 0-99 (Hook, Flow, Value, Trend), AI Producer (agent par chat, vidéos face caméra ≤ 5 min), ReframeAnything, publication vers 7 réseaux, gratuit avec filigrane et export limité à 3 jours ; Starter 15 $/mois, Pro 29 $/mois.

## Différenciation proposée
Vidéo qui reste sur l'ordinateur ; gratuit sans filigrane ; transparence (note et choix du montage expliqués, page Transparence) ; naturel du rythme ; niche lives/jeu francophones.

## Les 16 options et leur état (17/11)
| N° | Option | Lot | État |
| --- | --- | --- | --- |
| 1 | Textes de publication dans l'appel Gemini existant | 1 | **Fait** 16/11 (`clipia-10-analyse-ia.md`) |
| 2 | Consigne avant l'analyse | 1 | **Fait** 16/11 |
| 3 | Recherche dans la transcription | 1 | **Fait** 16/11 (`clipia-12-recherche.md`) |
| 4 | Export .srt | 1 | **Fait** 16/11 (`clipia-20-studio-montage-export.md`) |
| 5 | Son normalisé | 1 | **Fait** 16/11 (volume harmonisé, `clipia-22-son-silences-volume.md`) |
| 6 | Partage depuis le téléphone (Web Share) | 1 | **Fait** 16/11 (`clipia-25-partage-telephone.md`) |
| 7 | Journal du montage | 2 | Non fait (en partie couvert par « Pourquoi cette note ? » et la page Transparence) |
| 8 | Événements sonores (YAMNet) | 2 | **Fait** 16/11 (sons reconnus) |
| 9 | Réactions visuelles (Face Landmarker) | 2 | **Fait** 16/11 |
| 10 | Prises ratées | 3 | **Fait** 17/11 (pour toutes les offres) |
| 11 | Suivi des performances saisi à la main | 2 | **Fait** 17/11 (`clipia-31-performances.md`) |
| 12 | Débruitage local | 3 | Livré 17/11, **pas intégré** (`clipia-23-ameliorer-la-voix.md`) |
| 13 | Recherche après analyse (Gemini) | 3 | **Fait** 17/11 (recherche IA, toutes offres avec quota) |
| 14 | Images des candidats envoyées à Gemini | 3 | **Fait** 17/11 (analyse visuelle, Pro et Ultra) |
| 15 | Commandes en phrases sur `edit-plan.ts` | plus tard | Non fait |
| 16 | Orateur actif ; B-roll tiré de la même vidéo ou Pexels | plus tard | Non fait |

À ne pas copier : B-roll vidéo IA, agent complet, planificateur serveur (TikTok et YouTube : privé tant que l'appli n'est pas auditée), « score de viralité » vendu comme prédiction, doublage, filigrane.

## Décisions ouvertes
Formats 1:1/16:9 ; publication limitée au partage mobile ou audit YouTube/TikTok plus tard ; communication sur la niche streamers francophones ; option 7 (journal du montage) et options 15-16 à reprendre ou non.
