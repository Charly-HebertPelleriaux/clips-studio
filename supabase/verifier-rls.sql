-- Vérification des règles d'accès (étape 5.3). À coller dans Supabase > SQL Editor, puis « Run ».
-- Ne modifie rien : chaque tentative d'écriture est annulée, qu'elle réussisse ou non (la base
-- revient à l'état d'avant). Résultat : un tableau « OK / PROBLÈME ».
drop table if exists pg_temp.resultat;
create temp table resultat (ordre int, test text, attendu text, obtenu text);
grant all on resultat to authenticated, anon;

do $$
declare
  proprietaire uuid := (select user_id from public.projects order by updated_at desc limit 1);
  inconnu uuid := gen_random_uuid();
  n int;
begin
  if proprietaire is null then
    insert into resultat values (0, 'Aucun projet en base : ouvrez d''abord l''application connecté', '-', '-');
    return;
  end if;

  -- 1) Un autre compte (inconnu) ne voit rien et ne peut rien écrire chez le propriétaire.
  perform set_config('request.jwt.claims', json_build_object('sub', inconnu, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.projects;
  insert into resultat values (1, 'Projets visibles par un autre compte', '0', n::text);
  select count(*) into n from public.profiles;
  insert into resultat values (2, 'Profils visibles par un autre compte', '0', n::text);
  -- Chaque tentative est faite dans un bloc toujours annulé (« annuler:n ») : rien n'est modifié,
  -- même si la règle d'accès était défaillante. n = nombre de lignes touchées.
  begin
    insert into public.projects (user_id, id, name, size, duration) values (proprietaire, 'pirate', 'x', 0, 0);
    raise exception 'annuler:1';
  exception when others then
    insert into resultat values (3, 'Créer un projet chez quelqu''un d''autre', 'refusé',
      case when sqlerrm = 'annuler:1' then 'ACCEPTÉ' else 'refusé' end);
  end;
  begin
    update public.projects set name = 'pirate' where user_id = proprietaire;
    get diagnostics n = row_count;
    raise exception 'annuler:%', n;
  exception when others then
    insert into resultat values (4, 'Modifier un projet d''un autre compte', '0',
      case when sqlerrm like 'annuler:%' then substr(sqlerrm, 9) else '0' end);
  end;
  begin
    delete from public.projects where user_id = proprietaire;
    get diagnostics n = row_count;
    raise exception 'annuler:%', n;
  exception when others then
    insert into resultat values (5, 'Supprimer un projet d''un autre compte', '0',
      case when sqlerrm like 'annuler:%' then substr(sqlerrm, 9) else '0' end);
  end;
  -- Performances des clips (17 nov.) : invisibles et non modifiables par un autre compte.
  select count(*) into n from public.clip_performances;
  insert into resultat values (15, 'Performances visibles par un autre compte', '0', n::text);
  begin
    insert into public.clip_performances (user_id, project_id, clip_id, platform, published_on, views)
      values (proprietaire, 'pirate', 'pirate', 'tiktok', current_date, 1);
    raise exception 'annuler:1';
  exception when others then
    insert into resultat values (16, 'Créer une performance chez quelqu''un d''autre', 'refusé',
      case when sqlerrm = 'annuler:1' then 'ACCEPTÉ' else 'refusé' end);
  end;
  begin
    update public.clip_performances set views = 0 where user_id = proprietaire;
    get diagnostics n = row_count;
    raise exception 'annuler:%', n;
  exception when others then
    insert into resultat values (17, 'Modifier les performances d''un autre compte', '0',
      case when sqlerrm like 'annuler:%' then substr(sqlerrm, 9) else '0' end);
  end;
  -- Profil (17 nov., soir) : la photo et les statistiques d'un autre compte restent invisibles.
  select count(*) into n from storage.objects where bucket_id = 'avatars';
  insert into resultat values (22, 'Photos de profil visibles par un autre compte', '0', n::text);
  insert into resultat values (23, 'Statistiques d''un autre compte (analyses vues)', '0',
    coalesce(public.mes_statistiques() ->> 'analyses', '0'));
  execute 'reset role';

  -- 2) Le propriétaire voit ses projets, mais ne peut ni changer son plan ni écrire sa consommation.
  perform set_config('request.jwt.claims', json_build_object('sub', proprietaire, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.projects;
  insert into resultat values (6, 'Projets visibles par leur propriétaire', 'plus de 0', n::text);
  -- « refusé » : erreur de droits, ou aucune ligne modifiée (règle RLS).
  begin
    update public.profiles set plan = 'ultra' where id = proprietaire;
    get diagnostics n = row_count;
    raise exception 'annuler:%', n;
  exception when others then
    insert into resultat values (7, 'Se passer soi-même en Ultra', 'refusé',
      case when sqlerrm like 'annuler:%' and sqlerrm <> 'annuler:0' then 'ACCEPTÉ' else 'refusé' end);
  end;
  begin
    insert into public.usage_events (user_id, kind, amount) values (proprietaire, 'analyze', 0);
    raise exception 'annuler:1';
  exception when others then
    insert into resultat values (8, 'Écrire soi-même sa consommation d''IA', 'refusé',
      case when sqlerrm = 'annuler:1' then 'ACCEPTÉ' else 'refusé' end);
  end;
  begin
    update public.profiles set developer = true where id = proprietaire;
    get diagnostics n = row_count;
    raise exception 'annuler:%', n;
  exception when others then
    insert into resultat values (10, 'S''attribuer soi-même l''accès développeur', 'refusé',
      case when sqlerrm like 'annuler:%' and sqlerrm <> 'annuler:0' then 'ACCEPTÉ' else 'refusé' end);
  end;
  begin
    update public.plans set monthly_minutes = 999999 where id = 'free';
    get diagnostics n = row_count;
    raise exception 'annuler:%', n;
  exception when others then
    insert into resultat values (11, 'Modifier les offres depuis le site', 'refusé',
      case when sqlerrm like 'annuler:%' and sqlerrm <> 'annuler:0' then 'ACCEPTÉ' else 'refusé' end);
  end;
  -- Offres Gratuit / Pro / Ultra (15 nov.) : réserver ou effacer sa consommation depuis le site.
  begin
    perform public.regler_consommation(0, proprietaire, null);
    raise exception 'annuler:1';
  exception when others then
    insert into resultat values (12, 'Effacer sa consommation d''IA depuis le site', 'refusé',
      case when sqlerrm = 'annuler:1' then 'ACCEPTÉ' else 'refusé' end);
  end;
  begin
    perform public.reserver_transcription(proprietaire, 1);
    raise exception 'annuler:1';
  exception when others then
    insert into resultat values (13, 'Appeler soi-même la réservation de minutes', 'refusé',
      case when sqlerrm = 'annuler:1' then 'ACCEPTÉ' else 'refusé' end);
  end;
  -- Recherche IA (17 nov.) : réserver soi-même une recherche depuis le site.
  begin
    perform public.reserver_recherche(proprietaire, 1000);
    raise exception 'annuler:1';
  exception when others then
    insert into resultat values (19, 'Appeler soi-même la réservation de recherches IA', 'refusé',
      case when sqlerrm = 'annuler:1' then 'ACCEPTÉ' else 'refusé' end);
  end;
  -- Analyse visuelle (17 nov.) : réserver soi-même une analyse visuelle, ou écrire le détail du coût.
  begin
    perform public.reserver_vision(proprietaire, 1000);
    raise exception 'annuler:1';
  exception when others then
    insert into resultat values (20, 'Appeler soi-même la réservation d''analyses visuelles', 'refusé',
      case when sqlerrm = 'annuler:1' then 'ACCEPTÉ' else 'refusé' end);
  end;
  begin
    update public.usage_events set details = '{"costUsd": 0}'::jsonb where user_id = proprietaire;
    get diagnostics n = row_count;
    raise exception 'annuler:%', n;
  exception when others then
    insert into resultat values (21, 'Modifier le détail de sa consommation depuis le site', 'refusé',
      case when sqlerrm like 'annuler:%' and sqlerrm <> 'annuler:0' then 'ACCEPTÉ' else 'refusé' end);
  end;
  -- Profil (17 nov., soir) : la table reste en lecture seule (tout passe par modifier_profil, qui vérifie).
  begin
    update public.profiles set bio = 'pirate', username = 'pirate' where id = proprietaire;
    get diagnostics n = row_count;
    raise exception 'annuler:%', n;
  exception when others then
    insert into resultat values (24, 'Modifier son profil sans passer par les contrôles', 'refusé',
      case when sqlerrm like 'annuler:%' and sqlerrm <> 'annuler:0' then 'ACCEPTÉ' else 'refusé' end);
  end;
  begin
    perform public.modifier_profil('admin', null, null, null);
    raise exception 'annuler:1';
  exception when others then
    insert into resultat values (25, 'Prendre un pseudo réservé', 'refusé',
      case when sqlerrm = 'annuler:1' then 'ACCEPTÉ' else 'refusé' end);
  end;
  begin
    perform public.supprimer_mon_compte('pas-mon-adresse@exemple.fr');
    raise exception 'annuler:1';
  exception when others then
    insert into resultat values (26, 'Supprimer son compte sans confirmer son adresse', 'refusé',
      case when sqlerrm = 'annuler:1' then 'ACCEPTÉ' else 'refusé' end);
  end;
  begin
    perform public.offre_de(inconnu);
    raise exception 'annuler:1';
  exception when others then
    insert into resultat values (14, 'Lire l''offre d''un autre compte', 'refusé',
      case when sqlerrm = 'annuler:1' then 'ACCEPTÉ' else 'refusé' end);
  end;
  execute 'reset role';

  -- 3) Un visiteur sans compte n'a accès à rien.
  execute 'set local role anon';
  begin
    select count(*) into n from public.projects;
    insert into resultat values (9, 'Lire les projets sans compte', 'refusé', 'ACCEPTÉ (' || n || ')');
  exception when others then
    insert into resultat values (9, 'Lire les projets sans compte', 'refusé', 'refusé');
  end;
  begin
    select count(*) into n from public.clip_performances;
    insert into resultat values (18, 'Lire les performances sans compte', 'refusé', 'ACCEPTÉ (' || n || ')');
  exception when others then
    insert into resultat values (18, 'Lire les performances sans compte', 'refusé', 'refusé');
  end;
  begin
    perform public.mes_statistiques();
    insert into resultat values (27, 'Lire des statistiques sans compte', 'refusé', 'ACCEPTÉ');
  exception when others then
    insert into resultat values (27, 'Lire des statistiques sans compte', 'refusé', 'refusé');
  end;
  execute 'reset role';
end $$;

select test, attendu, obtenu,
  case
    when attendu = 'plus de 0' and obtenu ~ '^[0-9]+$' and obtenu::int > 0 then 'OK'
    when attendu = obtenu then 'OK'
    else 'PROBLÈME'
  end as verdict
from resultat order by ordre;
