# Clips Studio (ClipIA) — Suivi des performances réelles des clips

Ajouté le 17 novembre 2026 (enregistré dans Git ; migration : voir `clipia-03-a-faire.md`).

## But
Confronter la note /100 et ses critères aux résultats réels après publication, clip par clip, pour comprendre peu à peu ce qui marche auprès du public de chaque créateur. Aucune API payante, aucune connexion aux réseaux sociaux : saisie manuelle.

## Ce qui est enregistré (table `clip_performances`, Supabase)
- Une ligne par clip et par plateforme (TikTok, Reels, Shorts, Autre) : clé `user_id, project_id, clip_id, platform`.
- Date de publication (obligatoire), date du relevé, vues (obligatoires), j'aime, commentaires, partages, durée moyenne vue (s), rétention %, complétion %.
- « Photo » de la note au premier relevé du clip (figée ensuite) : note, sous-notes des 7 critères, grille utilisée, pénalités, bonus, format, angle d'accroche, titre du clip et du projet, durée exportée.
- Rien d'autre : pas de lien, pas de nom de compte, pas de texte libre.
- RLS : chacun ne voit/modifie que ses lignes ; rien pour les visiteurs. 3 000 relevés max par compte. Contrôles en base (pourcentages 0–100, relevé ≥ publication…).
- **Pas de suppression avec le projet** : l'historique ne garde que 100 projets (les plus anciens retirés automatiquement), l'apprentissage a besoin de durée. Suppression : avec le compte, ou une à une sur la page. *Choix à confirmer par le porteur.*
- Migration testée sur un PostgreSQL 16 local imitant Supabase (rejouable ; `verifier-rls.sql` : 4 tests ajoutés).

## Interface
- Page `/performances` : lien « Performances » sous « Nouveau projet », icône graphique au survol d'un projet exporté de l'historique (filtre ce projet), lien « Résultats publiés » sous chaque clip créé de la page Résultats (ouvre directement la saisie).
- Sections : Clips publiés (tableau, « par rapport à d'habitude » = clip / médiane du créateur, rang, comparaison de 2–3 clips côte à côte), À renseigner, Note initiale et résultats (nuage de points + verdict), Critères de la note, Pondérations personnalisées (étude).
- Aide : partie « Performances ». Textes FR/EN.

## Règles statistiques (`src/lib/performance-stats.ts`)
- Comparaisons sur une même plateforme, relevés d'au moins 3 jours (conseil : relever à J+7 pour tous les clips ; écart d'âge signalé).
- Corrélation de rangs (Spearman), intervalle à 95 %, p-value ; minimum 8 clips pour la note, 15 pour les critères ; « établi » seulement à partir de 20 clips et p < 0,05 et |ρ| ≥ 0,3 ; correction de Holm pour les 7 critères.
- Formulations : « évoluent dans le même sens », toujours suivies de « corrélation, pas preuve ».
- Simulation : sans vrai lien, ~5 % de faux signaux (attendu) et 0 % de proposition de pondérations.

## Pondérations personnalisées : étude seulement
- Démarre à 30 clips notés par la grille, issus d'au moins 3 vidéos.
- Seuls les critères au lien net bougent, ±30 % max, rétréci quand il y a peu de données (n/(n+50)), total ramené à 100.
- Proposé uniquement si, en validation croisée par vidéo (ajusté sans une vidéo, testé sur elle), le classement s'améliore d'au moins 0,05.
- **Jamais appliqué automatiquement.** Pour l'activer un jour : décision du porteur, puis brancher les poids du compte dans le calcul de la note (`lib/ai/editorial.ts`).

## Fichiers
Nouveaux : `supabase/migrations/20261117090000_performances.sql`, `src/lib/performance.ts`, `src/lib/performance-stats.ts`, `src/lib/cloud-performances.ts`, `src/state/usePerformances.ts`, `src/components/performance/*` (4), `src/app/performances/page.tsx`, `tests/performance.test.ts` (19 tests).
Modifiés : `src/i18n/fr.ts`, `en.ts`, `layout/Sidebar.tsx`, `results/ResultsBoard.tsx`, `ui/icons.tsx`, `content/help.ts`, `README.md`, `supabase/verifier-rls.sql`.

## Limites connues
- Note connue seulement si la vidéo a été analysée dans ce navigateur (moments gardés en IndexedDB) ; sinon relevé gardé sans note.
- Un compte = un créateur (pas de distinction entre plusieurs chaînes).
- Aspect de la page pas encore vérifié dans le navigateur.
