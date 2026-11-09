-- Vérification des règles d'accès (étape 5.3). À coller dans Supabase > SQL Editor, puis « Run ».
-- Ne modifie rien : chaque tentative interdite est annulée. Résultat : un tableau « OK / PROBLÈME ».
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
  begin
    insert into public.projects (user_id, id, name, size, duration) values (proprietaire, 'pirate', 'x', 0, 0);
    insert into resultat values (3, 'Créer un projet chez quelqu''un d''autre', 'refusé', 'ACCEPTÉ');
  exception when others then
    insert into resultat values (3, 'Créer un projet chez quelqu''un d''autre', 'refusé', 'refusé');
  end;
  update public.projects set name = 'pirate' where user_id = proprietaire;
  get diagnostics n = row_count;
  insert into resultat values (4, 'Modifier un projet d''un autre compte', '0', n::text);
  delete from public.projects where user_id = proprietaire;
  get diagnostics n = row_count;
  insert into resultat values (5, 'Supprimer un projet d''un autre compte', '0', n::text);
  execute 'reset role';

  -- 2) Le propriétaire voit ses projets, mais ne peut ni changer son plan ni écrire sa consommation.
  perform set_config('request.jwt.claims', json_build_object('sub', proprietaire, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.projects;
  insert into resultat values (6, 'Projets visibles par leur propriétaire', 'plus de 0', n::text);
  begin
    update public.profiles set plan = 'premium' where id = proprietaire;
    insert into resultat values (7, 'Se passer soi-même en Premium', 'refusé', 'ACCEPTÉ');
  exception when others then
    insert into resultat values (7, 'Se passer soi-même en Premium', 'refusé', 'refusé');
  end;
  begin
    insert into public.usage_events (user_id, kind, amount) values (proprietaire, 'analyze', 0);
    insert into resultat values (8, 'Écrire soi-même sa consommation d''IA', 'refusé', 'ACCEPTÉ');
  exception when others then
    insert into resultat values (8, 'Écrire soi-même sa consommation d''IA', 'refusé', 'refusé');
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
  execute 'reset role';
end $$;

select test, attendu, obtenu,
  case
    when attendu = 'plus de 0' and obtenu ~ '^[0-9]+$' and obtenu::int > 0 then 'OK'
    when attendu = obtenu then 'OK'
    else 'PROBLÈME'
  end as verdict
from resultat order by ordre;
