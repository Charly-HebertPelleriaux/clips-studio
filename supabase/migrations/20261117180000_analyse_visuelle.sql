-- 17 novembre 2026 : analyse visuelle des moments forts (offres Pro et Ultra).
-- À coller dans Supabase > SQL Editor, puis « Run ». Le script peut être relancé sans danger.
-- PRÉREQUIS : les migrations du 15 novembre (offres) et du 17 novembre (recherche IA) déjà lancées.
-- Ensuite : redéployer les fonctions (bash scripts/deployer-fonctions.sh) : nouvelle fonction « vision ».
--
-- Principe, comme pour les minutes, les analyses et les recherches : tout est appliqué ICI ou dans
-- la fonction serveur, jamais seulement dans le navigateur.
--   Analyses visuelles du mois : réservées AVANT chaque appel à Gemini (reserver_vision), sous verrou,
--                                puis remboursées si Gemini échoue (regler_consommation, déjà en place).
--   Garde-fou commun           : 30 analyses visuelles par compte sur 24 h glissantes.
--   Coût réel                  : jetons image / texte / réponse et coût en dollars notés sur la ligne
--                                de consommation (colonne details), jamais d'image ni de texte.

-- ---------- 0. Prérequis : migrations du 15 et du 17 novembre ----------
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'plans' and column_name = 'ai_searches_per_month'
  ) then
    raise exception 'Lancez d''abord supabase/migrations/20261115120000_offres_gratuit_pro_ultra.sql puis 20261117150000_recherche_ia.sql, puis relancez ce script.';
  end if;
end $$;

-- ---------- 1. Nouveau type de consommation : « vision », et détail mesuré ----------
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
  check (kind in ('transcribe', 'analyze', 'search', 'vision'));
-- Détail d'une analyse visuelle (modèle, images, jetons, coût réel, budget). Écrit par la fonction
-- serveur seulement (les règles RLS existantes ne permettent pas au site d'écrire dans cette table).
alter table public.usage_events add column if not exists details jsonb;

-- ---------- 2. Analyses visuelles par mois, selon l'offre ----------
-- Coût visé par analyse (Gemini 3.5 Flash-Lite, images en basse résolution, 280 jetons chacune) :
-- ≈ 0,005 à 0,012 $ (Pro, 12 passages × 4 images au plus), ≈ 0,01 à 0,025 $ (Ultra, 24 × 4).
-- Budget plafonné par la fonction (VISION_BUDGET_PRO_USD / VISION_BUDGET_ULTRA_USD).
alter table public.plans add column if not exists visual_analyses_per_month integer not null default 0;
alter table public.plans drop constraint if exists plans_visuel_positif;
alter table public.plans add constraint plans_visuel_positif check (visual_analyses_per_month >= 0);
update public.plans set visual_analyses_per_month = 0 where id = 'free';
update public.plans set visual_analyses_per_month = 60 where id = 'pro';
update public.plans set visual_analyses_per_month = 120 where id = 'ultra';

-- ---------- 3. « Mon offre » (site) et « offre de » (fonctions serveur) ----------
-- Mêmes colonnes qu'au 17 novembre (recherche IA), plus les analyses visuelles du mois.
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
  ai_searches_used bigint,
  visual_analyses_per_month integer,
  visual_analyses_used bigint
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
    ),
    p.visual_analyses_per_month,
    (
      select count(*) from public.usage_events u
      where u.user_id = pr.id and u.kind = 'vision' and u.created_at >= public.debut_du_mois()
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
  ai_searches_used bigint,
  visual_analyses_per_month integer,
  visual_analyses_used bigint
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
    ),
    p.visual_analyses_per_month,
    (
      select count(*) from public.usage_events u
      where u.user_id = uid and u.kind = 'vision' and u.created_at >= public.debut_du_mois()
    )
  from public.profiles pr
  join public.plans p on p.id = case when pr.developer then 'ultra' else pr.plan end
  where pr.id = uid;
$$;
revoke all on function public.offre_de(uuid) from public, anon, authenticated;
grant execute on function public.offre_de(uuid) to service_role;

-- ---------- 4. Réservation d'une analyse visuelle : vérifiée et décomptée d'un seul geste ----------
-- Refus « visual » au plafond du mois (0 pour l'offre Gratuite), « daily-limit » au garde-fou sur 24 h.
create or replace function public.reserver_vision(uid uuid, par_jour integer)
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
  select p.visual_analyses_per_month into quota
  from public.plans p where p.id = public.offre_effective(uid);
  select count(*) into mois from public.usage_events
  where user_id = uid and kind = 'vision' and created_at >= public.debut_du_mois();
  if mois >= coalesce(quota, 0) then
    raise exception 'visual';
  end if;
  select count(*) into jour from public.usage_events
  where user_id = uid and kind = 'vision' and created_at >= now() - interval '24 hours';
  if jour >= par_jour then
    raise exception 'daily-limit';
  end if;
  insert into public.usage_events (user_id, kind, amount) values (uid, 'vision', 1) returning id into evt;
  return evt;
end;
$$;
revoke all on function public.reserver_vision(uuid, integer) from public, anon, authenticated;
grant execute on function public.reserver_vision(uuid, integer) to service_role;

-- ---------- Vérification ----------
-- Doit afficher les 3 offres avec leurs analyses visuelles du mois (0, 60, 120).
select id, name, visual_analyses_per_month from public.plans order by sort_order;
