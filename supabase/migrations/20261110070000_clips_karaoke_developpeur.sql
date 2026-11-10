-- 10 novembre 2026 : nombre de clips adapté à la vidéo, karaoké réservé à Premium, accès développeur.
-- À coller dans Supabase > SQL Editor, puis « Run ». Le script peut être relancé sans danger.

-- ---------- 1. Nombre de clips par analyse : un PLAFOND (plus un nombre imposé) ----------
-- L'application demande un nombre adapté à la durée de la vidéo (3 à 10) ; l'IA en propose moins
-- s'il n'y a pas assez de bons passages ; l'offre plafonne.
update public.plans set moments_per_analysis = 3 where id = 'free';
update public.plans set moments_per_analysis = 10 where id = 'premium';

-- ---------- 2. Sous-titres karaoké : fonctionnalité de l'offre Premium ----------
alter table public.plans add column if not exists karaoke boolean not null default false;
update public.plans set karaoke = (id = 'premium');

-- ---------- 3. Accès développeur ----------
-- Un compte « développeur » reçoit tous les droits Premium pour les tests, sans abonnement.
-- Personne ne peut se l'attribuer depuis le site : la table profiles n'accepte aucune
-- modification depuis le site (lecture seule, voir 20261109090000_comptes.sql). Il se pose
-- uniquement ici, dans le tableau de bord (voir supabase/acces-developpeur.sql).
alter table public.profiles add column if not exists developer boolean not null default false;

-- ---------- 4. « Mon offre » et « offre de » : droits effectifs ----------
-- Développeur : les chiffres et fonctionnalités de l'offre Premium (le plan enregistré ne change pas).
-- Le type de résultat change : on supprime puis recrée les deux fonctions.
drop function if exists public.mon_offre();
create function public.mon_offre()
returns table (
  plan text,
  plan_name text,
  monthly_minutes integer,
  used_seconds numeric,
  max_video_minutes integer,
  moments_per_analysis integer,
  auto_framing boolean,
  resets_at timestamptz,
  karaoke boolean,
  developer boolean
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    p.id,
    case when pr.developer then p.name || ' (développeur)' else p.name end,
    p.monthly_minutes,
    coalesce((
      select sum(u.amount) from public.usage_events u
      where u.user_id = (select auth.uid()) and u.kind = 'transcribe' and u.created_at >= public.debut_du_mois()
    ), 0),
    p.max_video_minutes,
    p.moments_per_analysis,
    p.auto_framing,
    (public.debut_du_mois() at time zone 'Europe/Paris' + interval '1 month') at time zone 'Europe/Paris',
    p.karaoke,
    pr.developer
  from public.profiles pr
  join public.plans p on p.id = case when pr.developer then 'premium' else pr.plan end
  where pr.id = (select auth.uid());
$$;
revoke all on function public.mon_offre() from public, anon;
grant execute on function public.mon_offre() to authenticated;

drop function if exists public.offre_de(uuid);
create function public.offre_de(uid uuid)
returns table (
  plan text,
  monthly_minutes integer,
  used_seconds numeric,
  max_video_minutes integer,
  moments_per_analysis integer,
  karaoke boolean,
  developer boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id,
    p.monthly_minutes,
    coalesce((
      select sum(u.amount) from public.usage_events u
      where u.user_id = uid and u.kind = 'transcribe' and u.created_at >= public.debut_du_mois()
    ), 0),
    p.max_video_minutes,
    p.moments_per_analysis,
    p.karaoke,
    pr.developer
  from public.profiles pr
  join public.plans p on p.id = case when pr.developer then 'premium' else pr.plan end
  where pr.id = uid;
$$;
revoke all on function public.offre_de(uuid) from public, anon, authenticated;
grant execute on function public.offre_de(uuid) to service_role;

-- Vérification : les 2 offres avec leur plafond de clips et le karaoké.
select id, name, moments_per_analysis, karaoke from public.plans order by monthly_minutes;
