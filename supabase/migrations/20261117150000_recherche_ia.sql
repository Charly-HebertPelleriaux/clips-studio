-- 17 novembre 2026 : recherche intelligente (« Recherche IA ») dans une vidéo déjà analysée.
-- À coller dans Supabase > SQL Editor, puis « Run ». Le script peut être relancé sans danger.
-- PRÉREQUIS : la migration du 15 novembre (20261115120000_offres_gratuit_pro_ultra.sql) déjà lancée.
-- Ensuite : redéployer les fonctions (bash scripts/deployer-fonctions.sh) : nouvelle fonction « search ».
--
-- Principe, comme pour les minutes et les analyses : tout est appliqué ICI ou dans la fonction
-- serveur, jamais seulement dans le navigateur.
--   Recherches IA du mois : réservées AVANT chaque appel à Gemini (reserver_recherche), sous verrou,
--                           puis remboursées si Gemini échoue (regler_consommation, déjà en place).
--   Garde-fou commun      : 100 recherches par compte sur 24 h glissantes (valeur passée par la fonction).
-- La recherche par mots-clés, faite dans le navigateur, reste gratuite et illimitée.

-- ---------- 0. Prérequis : la migration des offres du 15 novembre ----------
-- Sans elle (colonnes analyses_per_month, ai_enhance…), on s'arrête ici, sans rien modifier.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'plans' and column_name = 'analyses_per_month'
  ) then
    raise exception 'Lancez d''abord supabase/migrations/20261115120000_offres_gratuit_pro_ultra.sql (offres Gratuit, Pro et Ultra), puis relancez ce script.';
  end if;
end $$;

-- ---------- 1. Nouveau type de consommation : « search » ----------
-- La règle d'origine (kind in ('transcribe', 'analyze')) est remplacée, quel que soit son nom.
do $$
declare
  regle text;
begin
  for regle in
    select c.conname from pg_constraint c
    where c.conrelid = 'public.usage_events'::regclass and c.contype = 'c'
      and pg_get_constraintdef(c.oid) like '%kind%'
  loop
    execute format('alter table public.usage_events drop constraint %I', regle);
  end loop;
end $$;
alter table public.usage_events add constraint usage_events_kind_check
  check (kind in ('transcribe', 'analyze', 'search'));

-- ---------- 2. Recherches IA par mois, selon l'offre ----------
-- Coût estimé d'une recherche (Gemini 3.5 Flash-Lite, ≈ 320 jetons par minute de parole) :
-- ≈ 0,002 $ pour une vidéo de 20 min, ≈ 0,006 $ pour 1 h, ≈ 0,02 $ pour 3 h 30 (moins quand Google
-- réutilise la transcription déjà envoyée : relances sur la même vidéo, réduction non garantie).
alter table public.plans add column if not exists ai_searches_per_month integer not null default 20;
alter table public.plans drop constraint if exists plans_recherches_positives;
alter table public.plans add constraint plans_recherches_positives check (ai_searches_per_month >= 0);
update public.plans set ai_searches_per_month = 20 where id = 'free';
update public.plans set ai_searches_per_month = 150 where id = 'pro';
update public.plans set ai_searches_per_month = 300 where id = 'ultra';

-- ---------- 3. « Mon offre » (site) et « offre de » (fonctions serveur) ----------
-- Mêmes colonnes qu'au 15 novembre, plus les recherches du mois. Le type de résultat change :
-- on supprime puis recrée les deux fonctions.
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
  developer boolean,
  analyses_per_month integer,
  analyses_used bigint,
  ai_enhance boolean,
  hq_transcription boolean,
  deep_analysis boolean,
  ai_searches_per_month integer,
  ai_searches_used bigint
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
      where u.user_id = pr.id and u.kind = 'transcribe' and u.created_at >= public.debut_du_mois()
    ), 0),
    p.max_video_minutes,
    p.moments_per_analysis,
    p.auto_framing,
    (public.debut_du_mois() at time zone 'Europe/Paris' + interval '1 month') at time zone 'Europe/Paris',
    p.karaoke,
    pr.developer,
    p.analyses_per_month,
    (
      select count(*) from public.usage_events u
      where u.user_id = pr.id and u.kind = 'analyze' and u.created_at >= public.debut_du_mois()
    ),
    p.ai_enhance,
    p.hq_transcription,
    p.deep_analysis,
    p.ai_searches_per_month,
    (
      select count(*) from public.usage_events u
      where u.user_id = pr.id and u.kind = 'search' and u.created_at >= public.debut_du_mois()
    )
  from public.profiles pr
  join public.plans p on p.id = case when pr.developer then 'ultra' else pr.plan end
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
  developer boolean,
  analyses_per_month integer,
  analyses_used bigint,
  ai_enhance boolean,
  hq_transcription boolean,
  deep_analysis boolean,
  ai_searches_per_month integer,
  ai_searches_used bigint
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
    pr.developer,
    p.analyses_per_month,
    (
      select count(*) from public.usage_events u
      where u.user_id = uid and u.kind = 'analyze' and u.created_at >= public.debut_du_mois()
    ),
    p.ai_enhance,
    p.hq_transcription,
    p.deep_analysis,
    p.ai_searches_per_month,
    (
      select count(*) from public.usage_events u
      where u.user_id = uid and u.kind = 'search' and u.created_at >= public.debut_du_mois()
    )
  from public.profiles pr
  join public.plans p on p.id = case when pr.developer then 'ultra' else pr.plan end
  where pr.id = uid;
$$;
revoke all on function public.offre_de(uuid) from public, anon, authenticated;
grant execute on function public.offre_de(uuid) to service_role;

-- ---------- 4. Réservation d'une recherche : vérifiée et décomptée d'un seul geste ----------
-- Refus « searches » au plafond du mois, « daily-limit » au garde-fou sur 24 h.
create or replace function public.reserver_recherche(uid uuid, par_jour integer)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  quota integer;
  mois bigint;
  jour bigint;
  evt bigint;
begin
  perform 1 from public.profiles where id = uid for update;
  if not found then
    raise exception 'profil-introuvable';
  end if;
  select p.ai_searches_per_month into quota
  from public.plans p where p.id = public.offre_effective(uid);
  select count(*) into mois from public.usage_events
  where user_id = uid and kind = 'search' and created_at >= public.debut_du_mois();
  if mois >= coalesce(quota, 0) then
    raise exception 'searches';
  end if;
  select count(*) into jour from public.usage_events
  where user_id = uid and kind = 'search' and created_at >= now() - interval '24 hours';
  if jour >= par_jour then
    raise exception 'daily-limit';
  end if;
  insert into public.usage_events (user_id, kind, amount) values (uid, 'search', 1) returning id into evt;
  return evt;
end;
$$;
revoke all on function public.reserver_recherche(uuid, integer) from public, anon, authenticated;
grant execute on function public.reserver_recherche(uuid, integer) to service_role;

-- ---------- Vérification ----------
-- Doit afficher les 3 offres avec leurs recherches IA du mois (20, 150, 300).
select id, name, ai_searches_per_month from public.plans order by sort_order;
