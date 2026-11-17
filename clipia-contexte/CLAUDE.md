# Clips Studio (ClipIA) — Instructions pour Claude Code

Plateforme web de montage vidéo par IA : une vidéo longue → clips verticaux 9:16 (15–45 s) prêts
pour TikTok, Reels et Shorts. Objectif : coûts de développement et de fonctionnement minimaux.

## À lire avant de travailler
Le contexte complet du projet est dans `docs/contexte/` :
- `clipia-00-sommaire.md` — sommaire : où se trouve chaque information. **À lire en premier.**
- `clipia-01-etat-du-site.md` — ce qui existe vraiment dans le code (doc de référence).
- `clipia-02-decisions-et-methode.md` — décisions du porteur et façon de travailler.
- `clipia-03-a-faire.md` — actions en attente.
Les autres docs (10 à 41) détaillent chaque fonction : ne les lire que si la tâche les concerne.

## Règles importantes
- Le porteur est étudiant (BTS SIO), pas développeur web expérimenté : expliquer simplement chaque décision technique et chaque commande, avancer par petites étapes vérifiables, présenter l'étape suivante et attendre son accord.
- Répondre en français.
- Aucune dépense, souscription ou action irréversible sans accord explicite. Prévenir avant tout ce qui coûte ou demande une carte bancaire.
- Clés secrètes uniquement dans les secrets Supabase, jamais dans le code, GitHub ou le chat.
- Rien n'est figé (esthétique ou fonctionnel) sans validation du porteur.
- Avant de modifier des fichiers importants, copier les versions d'avant dans `archives/avant-<sujet>-<date>/`.
- Vérifier avant d'enregistrer : `npm test`, puis `bash scripts/sauvegarder.sh "titre"` (types, tests, construction, commit, envoi).

## Tenue des docs
Quand une fonctionnalité change, mettre à jour le doc de son thème dans `docs/contexte/`, ajouter
une ligne dans `clipia-04-historique.md` et, s'il reste des actions, dans `clipia-03-a-faire.md`.
