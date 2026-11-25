# Clips Studio (ClipIA) — Pages Profil et Transparence

Écrit le 17 novembre 2026 (soir). Enregistré et envoyé sur GitHub à 18 h 12 ; migration et
déploiement : voir `clipia-03-a-faire.md`.

## Accès
Menu du compte (bas de la barre latérale) : **Profil** (comptes seulement) et **Transparence** (tous), icônes `IconUser` et `IconEye`. L'avatar et le nom du menu suivent le profil (photo, nom affiché ou @pseudo, couleur). Paramètres › Compte a une ligne « Profil et suppression du compte » vers `/profil#compte` (rien en double).

## Transparence (`/transparence`)
- Texte FR/EN dans `src/content/transparency.ts` (vérifié dans le code le 17/11) : l'essentiel (3 colonnes : reste sur l'ordinateur / part chez une IA / gardé sur le compte), trajet en 9 étapes avec l'endroit de chacune, rôle exact de l'IA (automatisé / décidé par un modèle / laissé à l'utilisateur), critères de la note **lus dans `lib/ai/editorial.ts`**, technologies réelles, données (compte, navigateur, IA, stockage, durées, droits, « ce qui reste à faire »), limites, offres et catégories de coûts (sans chiffres financiers).
- Conditions des services lues en novembre 2026 : Groq ne conserve pas par défaut, journaux possibles jusqu'à 30 j, pas d'entraînement ; Gemini payant = conservation limitée pour les abus ; **la page dit honnêtement que l'accès Gemini gratuit actuel peut permettre à Google d'utiliser les contenus**, d'où le passage au payant avant l'ouverture.
- Région d'hébergement Supabase non vérifiable depuis le code : « sera précisée dans la politique de confidentialité ».
- **À mettre à jour à chaque changement** de service, modèle, limite ou donnée gardée (rappel aussi dans le README du dossier).

## Profil (`/profil`)
- Identité : photo (recadrée 256 × 256 en WebP dans le navigateur, dossier privé Storage `avatars/<id>/avatar.webp`, 512 Ko max), pseudo (3-24, minuscules, chiffres, `.` `_`, réservés, unicité vérifiée en direct), nom affiché (40), biographie (160), couleur (7 teintes). Aperçu en direct, envoi à « Enregistrer », réinitialisation (pseudo gardé). L'id du compte ne change jamais.
- Statistiques **calculées par la base** (`mes_statistiques`, à partir de `usage_events`, écrit seulement par les fonctions serveur) : vidéos analysées, moments forts repérés, vidéo analysée (son transcrit), temps gagné (estimation affichée : durée analysée + 5 min par moment), première vidéo, jours d'activité, série record/en cours, record, mois le plus productif, rythme, plus longue vidéo, recherches IA. Seule exception présentée comme telle : clips exportés (historique du navigateur/compte, 100 projets).
- `analyze` note `details = { moments, video_seconds, focus, mode }` : les moments ne sont connus que pour les analyses faites après le redéploiement de la fonction.
- 10 distinctions attribuées par la base avec leur date : Premier clap (1 analyse), Habitué de la salle de montage (10), Chasseur de pépites (50 moments), Machine à clips (250), Marathonien (10 h), Directeur artistique (1 consigne), Explorateur (1 recherche IA), Sur la lancée (3 jours d'affilée), Régulier (7 jours), Fidèle au poste (30 jours). Aucune ne dépend de l'offre. Niveau = nombre de distinctions (Spectateur, Stagiaire, Assistant monteur, Monteur, Chef monteur, Réalisateur).
- Chronologie : création du compte, première analyse, distinctions (pas de « premier export » : l'export se fait dans le navigateur, le serveur n'en sait rien).
- Compte : e-mail, offre (gérée dans Paramètres), date de création, suppression définitive (adresse à retaper, vérifiée par la base ; photo retirée, puis `delete from auth.users` en cascade : profil, projets, consommation, performances ; données du navigateur effacées, déconnexion).

## Base (`supabase/migrations/20261117200000_profil.sql`)
Colonnes `profiles` (username unique, display_name, bio, accent, avatar_updated_at, profile_updated_at) + contraintes ; table toujours en lecture seule depuis le site. Fonctions : `pseudo_disponible`, `modifier_profil`, `reinitialiser_profil`, `noter_photo_profil` (vérifie le fichier), `mes_statistiques`, `supprimer_mon_compte`. Bucket `avatars` privé + 4 règles RLS (nom de fichier imposé). `verifier-rls.sql` : tests 22-27. Prérequis : migrations des offres, de la recherche IA et de l'analyse visuelle.

## Vérifications faites (espace de Claude)
Migrations rejouées sur PostgreSQL 16 avec un faux Supabase (2 fois : relançable) ; tests fonctionnels des fonctions ; `verifier-rls.sql` 27/27 OK. Types OK. Tests `profile` (8), `i18n`, `offer` : 22/22. Aperçu réel des deux pages (React + Tailwind, faux Supabase, Chrome) : bureau et téléphone, modification et enregistrement du profil, pseudo pris, confirmation de suppression, état vide.

## Risque noté
Supprimer puis recréer un compte remet les quotas du mois à zéro (comme une nouvelle adresse) : coût faible, prévoir un captcha avant l'ouverture.
