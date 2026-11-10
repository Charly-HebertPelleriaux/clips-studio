-- 10 novembre 2026 : durcissement des droits (audit de sécurité).
-- À coller dans Supabase > SQL Editor, puis « Run ». Le script peut être relancé sans danger.
-- Il ne change aucune donnée et ne retire aucune fonctionnalité.

-- ---------- 1. Écriture : seulement ce qui est prévu ----------
-- Les règles RLS bloquent déjà ces écritures. On retire en plus les droits SQL eux-mêmes
-- (défense en profondeur) : si une règle était ajoutée par erreur plus tard, ces tables
-- resteraient en lecture seule depuis le site.
--   profiles     : plan et accès développeur posés uniquement depuis le tableau de bord ;
--   usage_events : consommation écrite uniquement par les fonctions serveur (clé secrète) ;
--   plans        : offres modifiées uniquement depuis le tableau de bord.
revoke insert, update, delete, truncate, references, trigger on public.profiles from anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on public.usage_events from anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on public.plans from anon, authenticated;
revoke truncate, references, trigger on public.projects from anon, authenticated;

-- ---------- 2. Fonctions internes : pas appelables depuis le site ----------
-- creer_profil (security definer) et limiter_projets ne servent qu'aux déclencheurs.
revoke all on function public.creer_profil() from public, anon, authenticated;
revoke all on function public.limiter_projets() from public, anon, authenticated;

-- ---------- 3. Limite de 100 projets : ne bloque plus la mise à jour d'un projet existant ----------
-- L'application enregistre avec « upsert » (insert … on conflict do update). Un déclencheur
-- « before insert » s'exécute aussi dans ce cas : au 100e projet, même la mise à jour d'un projet
-- déjà enregistré était refusée. On ne compte plus que les vrais nouveaux projets.
create or replace function public.limiter_projets()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.projects where user_id = new.user_id and id = new.id) then
    return new; -- projet existant : c'est une mise à jour
  end if;
  if (select count(*) from public.projects where user_id = new.user_id) >= 100 then
    raise exception 'Trop de projets enregistrés (100 au maximum).';
  end if;
  return new;
end;
$$;
revoke all on function public.limiter_projets() from public, anon, authenticated;

-- Vérification : aucune ligne attendue (aucun droit d'écriture restant sur les 3 tables protégées).
select table_name, grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name in ('profiles', 'usage_events', 'plans')
  and grantee in ('anon', 'authenticated')
  and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE');
