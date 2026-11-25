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
- Version simplifiée (25 novembre 2026), sur un seul écran : choix de la plateforme en haut ; à gauche « À remplir » (seulement les clips **exportés** sans chiffres sur cette plateforme, bouton « Ajouter ») ; à droite le classement du plus vu au moins vu (rang, note, vues avec barre, « vs d'habitude » = vues / médiane du créateur) ; une phrase dessous dit si la note prédit les vues (verdict de `scoreAssociation`, sur les vues uniquement). Un clic sur un clip classé ouvre la saisie (modifier ou supprimer).
- Saisie : vues, date de publication, date du relevé ; les autres chiffres sont repliés (« Autres chiffres (facultatif) »).
- Retirés de l'affichage : choix de l'indicateur, nuage de points, critères de la note, comparaison de 2–3 clips, pondérations personnalisées, avertissement « corrélation ». Les calculs restent dans `lib/performance-stats.ts` (testés), non affichés. Anciennes versions : `archives/avant-performances-simples-2026-11-25/`.
- Clips exportés : chaque projet garde `exportedClipIds` (identifiants des clips exportés au moins une fois). Anciens projets sans cette liste : tous leurs clips si le nombre d'exports égale le nombre de clips, sinon aucun (le lien « Résultats publiés » sous un clip reste possible).
- Aide : partie « Performances ». Textes FR/EN.

## Règles statistiques (`src/lib/performance-stats.ts`)
- Comparaisons sur une même plateforme, relevés d'au moins 3 jours (conseil : relever à J+7 pour tous les clips ; écart d'âge signalé).
- Corrélation de rangs (Spearman), intervalle à 95 %, p-value ; minimum 8 clips pour la note, 15 pour les critères ; « établi » seulement à partir de 20 clips et p < 0,05 et |ρ| ≥ 0,3 ; correction de Holm pour les 7 critères.
- Formulations : « évoluent dans le même sens », toujours suivies de « corrélation, pas preuve ».
- Simulation : sans vrai lien, ~5 % de faux signaux (attendu) et 0 % de proposition de pondérations.

## Pondérations personnelles (onglet « Étude », option « Noter selon vos résultats »)
- Page Performances, onglet « Étude » (à côté de « Classement ») : état de l'étude, progression (clips x/30, vidéos x/3), tableau Standard / Vous quand un ajustement est retenu, et l'interrupteur de l'option.
- Option dans Préférences › IA › Moments forts (`learnFromResults`), **désactivée par défaut**, réglable aussi pour une seule vidéo. Activée : avant chaque analyse, le site lit les relevés du compte, refait l'étude et, si elle a retenu un ajustement, calcule la note avec ces poids (`finalScore`, `Editorial.weights`, explication de la note et photo du relevé à jour). Sinon, ou hors ligne : grille standard. Analyses déjà faites : inchangées.
- Étude sur toutes les plateformes à la fois (`studyAllPlatforms`) : vues de chaque clip divisées par la médiane de sa plateforme, moyennées si le clip est publié sur plusieurs plateformes (un clip compte une fois). Avant : une plateforme à la fois, donc le seuil était plus long à atteindre (ex. 25 clips TikTok + 25 Shorts : rien avant, ajustement possible maintenant).
- Démarre à 30 clips notés par la grille, issus d'au moins 3 vidéos, relevés d'au moins 3 jours.
- Seuls les critères au lien net bougent, ±30 % max, rétréci quand il y a peu de données (n/(n+50)), total ramené à 100.
- Retenu uniquement si, en validation croisée par vidéo (ajusté sans une vidéo, testé sur elle), le classement s'améliore d'au moins 0,05.
- La grille du site (`CRITERIA`) ne change jamais : les poids sont propres au compte et recalculés à chaque analyse.

## Fichiers
Nouveaux : `supabase/migrations/20261117090000_performances.sql`, `src/lib/performance.ts`, `src/lib/performance-stats.ts`, `src/lib/cloud-performances.ts`, `src/state/usePerformances.ts`, `src/components/performance/*` (4), `src/app/performances/page.tsx`, `tests/performance.test.ts` (19 tests).
Modifiés : `src/i18n/fr.ts`, `en.ts`, `layout/Sidebar.tsx`, `results/ResultsBoard.tsx`, `ui/icons.tsx`, `content/help.ts`, `README.md`, `supabase/verifier-rls.sql`.

## Limites connues
- Note connue seulement si la vidéo a été analysée dans ce navigateur (moments gardés en IndexedDB) ; sinon relevé gardé sans note.
- Un compte = un créateur (pas de distinction entre plusieurs chaînes).
- Aspect de la page pas encore vérifié dans le navigateur.
