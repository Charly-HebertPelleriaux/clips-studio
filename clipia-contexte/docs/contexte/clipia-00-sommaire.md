# Clips Studio (ClipIA) — Sommaire des docs

Mis à jour le 17 novembre 2026 (soir), après le rangement complet du dossier et des docs.
À lire en premier : ce doc dit où se trouve chaque information. Une information n'est écrite qu'à
un seul endroit ; les autres docs y renvoient.

## Où en est le projet (17/11, soir)
- Tout le code est enregistré dans Git **et envoyé sur GitHub** (dernier commit « Pages Profil et
  Transparence », 17/11, 18 h 12 ; `origin/main` à jour). Le site de test se reconstruit seul.
- « Améliorer la voix » est intégré depuis le 22/11 (`clipia-23-ameliorer-la-voix.md`) : plus aucun travail livré en attente.
- Actions du porteur en attente (migrations Supabase, déploiement des fonctions, essais) :
  `clipia-03-a-faire.md`.

## Les docs
**Vue d'ensemble**
- `clipia-01-etat-du-site.md` — ce qui existe vraiment : pages, parcours, accès, données, technique, hébergement, incohérences et risques connus. **Doc de référence.**
- `clipia-02-decisions-et-methode.md` — décisions du porteur, principes, façon de travailler avec Claude, fournisseurs, questions ouvertes.
- `clipia-03-a-faire.md` — liste unique des actions en attente (porteur), dans l'ordre.
- `clipia-04-historique.md` — chronologie du projet (8 → 17 nov.), incidents, choix abandonnés.

**Analyse (trouver les moments forts)**
- `clipia-10-analyse-ia.md` — transcription, préclassement, analyse Gemini, note /100, accroches, textes de publication, consigne personnalisée, sons reconnus, réactions visibles, vidéos sans parole, protections serveur.
- `clipia-11-analyse-visuelle.md` — images envoyées à Gemini (Pro, Ultra), coût, accord, banc avant/après.
- `clipia-12-recherche.md` — recherche par mots-clés (gratuite) et recherche IA.

**Montage et export**
- `clipia-20-studio-montage-export.md` — studio, montage intelligent (cadrage), accroche, sous-titres, export SRT, export MP4.
- `clipia-21-diviseur-scenes.md` — découpage en plans et scènes (moteurs 13-15), panneau Montage intelligent, mesures.
- `clipia-22-son-silences-volume.md` — silences et hésitations, prises ratées, volume harmonisé.
- `clipia-23-ameliorer-la-voix.md` — débruitage (intégré le 22/11, préférence « Réduire les bruits parasites »).
- `clipia-24-amelioration-qualite.md` — upscale (netteté HD, Real-ESRGAN sur WebGPU).
- `clipia-25-partage-telephone.md` — partage du clip depuis un téléphone (Web Share).
- `clipia-26-clavier-et-interactions.md` — architecture du clavier, focus, actions involontaires.
- `clipia-28-preferences-montage.md` — fenêtre Préférences de montage (compte, réglages par vidéo), étapes suivantes (cadrage, audio, analyse IA) et Brand Kit.
- `clipia-27-broll.md` — B-Roll automatiques (Pixabay ; Pro et Ultra) : option, choix des passages, aperçu, licences, étapes restantes.

**Comptes et offres**
- `clipia-30-offres-et-couts.md` — Gratuit / Pro / Ultra, tous les quotas, coûts et marges, contrôles serveur.
- `clipia-31-performances.md` — saisie des résultats publiés, statistiques, pondérations (étude).
- `clipia-32-profil-transparence.md` — pages Profil et Transparence.
- `clipia-33-import-drives.md` — Google Drive, Dropbox, MEGA.
- `clipia-34-programme-createur.md` — paiement Stripe (Pro, Ultra), programme créateur (codes, commissions, versements Stripe Connect), administration, viabilité et points juridiques.

**Stratégie**
- `clipia-40-concurrence-opusclip.md` — comparaison avec OpusClip et suivi des 16 options.
- `clipia-42-audit-supoclip.md` — audit du projet open source SupoClip (licence, comparaison, priorités, ce qui a été intégré le 29/11).
- `clipia-43-audit-concurrents.md` — audit de huit autres projets open source (AutoClip, BridgeClip, Chopify, HotClip, OpenShorts, ShortsFlow, Clips Kitty…) : licences, comparaison, ce qui a été intégré le 1/12.
- `clipia-41-ouverture-au-public.md` — démarches et coûts avant l'ouverture (nom, statut, textes légaux…).

## Le dossier du PC (`C:\Users\charl\Desktop\PROJET\clips-studio`)
Organisation et commandes : `README.md` du dossier (code, installation, migrations, secrets).
Rangé le 17/11 : `en-attente/` (livré, pas intégré), `logs/` (comptes rendus des scripts),
`archives/` (points de restauration et anciennes livraisons, local seulement). Voir
`clipia-02-decisions-et-methode.md` › Façon de travailler.

## Règles de tenue de ces docs
- Une fonctionnalité nouvelle = une section dans le doc de son thème (ou un nouveau doc numéroté dans la bonne famille), puis une ligne dans `clipia-04-historique.md` et, s'il reste des actions, dans `clipia-03-a-faire.md`.
- Pas d'état « pas encore enregistré » dans les docs de fonctionnalité : l'état d'enregistrement et les actions restantes vont seulement dans `clipia-03-a-faire.md`.
- Chiffres des offres et quotas : seulement dans `clipia-30-offres-et-couts.md`.
- Docs rédigés en français.
