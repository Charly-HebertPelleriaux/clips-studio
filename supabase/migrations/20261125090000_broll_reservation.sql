-- 25 novembre 2026 : garde-fou des B-Roll réservé sous verrou (comme les autres quotas).
-- À coller dans Supabase > SQL Editor, puis « Run ». Le script peut être relancé sans danger.
-- Prérequis : 20261117230000_broll.sql. Ensuite : redéployer la fonction « broll »
-- (bash scripts/deployer-fonctions.sh).
--
-- Avant : la fonction « broll » comptait les clips des dernières 24 h, puis n'enregistrait la demande
-- qu'à la fin. Dix demandes envoyées en même temps passaient donc toutes la vérification.
-- Désormais, la demande est vérifiée et enregistrée d'un seul geste, sous verrou (une à la fois par
-- compte), AVANT l'appel à Gemini ; la fonction la retire si elle échoue.

create or replace function public.reserver_broll(uid uuid, nb_clips integer, par_jour integer)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  jour bigint;
  evt bigint;
begin
  perform 1 from public.profiles where id = uid for update;
  if not found then
    raise exception 'profil-introuvable';
  end if;
  select coalesce(sum(clips), 0) into jour from public.broll_requests
  where user_id = uid and at >= now() - interval '24 hours';
  if jour + nb_clips > par_jour then
    raise exception 'daily-limit';
  end if;
  insert into public.broll_requests (user_id, clips) values (uid, nb_clips) returning id into evt;
  return evt;
end;
$$;
revoke all on function public.reserver_broll(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.reserver_broll(uuid, integer, integer) to service_role;

-- Vérification : une ligne, executable_par_le_site = false.
select p.proname as fonction, has_function_privilege('authenticated', p.oid, 'execute') as executable_par_le_site
from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'reserver_broll';
