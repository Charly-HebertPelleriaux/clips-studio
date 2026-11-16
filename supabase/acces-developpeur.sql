-- Accès développeur (droits de l'offre Ultra pour les tests) : à coller dans Supabase > SQL Editor, APRÈS la migration
-- 20261110070000_clips_karaoke_developpeur.sql. Remplacez l'adresse ci-dessous par celle de
-- VOTRE compte (celle qui reçoit le lien de connexion), uniquement dans l'éditeur :
-- ne l'enregistrez pas dans ce fichier (il part sur GitHub).

-- 1. Niveau actuel du compte (avant) :
select u.email, p.plan, p.developer from public.profiles p join auth.users u on u.id = p.id
where u.email = 'votre.adresse@exemple.fr';

-- 2. Activer l'accès développeur (le plan enregistré ne change pas) :
update public.profiles set developer = true
where id = (select id from auth.users where email = 'votre.adresse@exemple.fr');

-- 3. Vérification (après) : developer = true.
select u.email, p.plan, p.developer from public.profiles p join auth.users u on u.id = p.id
where u.email = 'votre.adresse@exemple.fr';

-- Pour retirer l'accès plus tard : même requête avec « developer = false ».
