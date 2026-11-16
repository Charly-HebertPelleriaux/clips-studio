-- 15 novembre 2026 : trois offres, Gratuit, Pro (remplace Premium) et Ultra.
-- À coller dans Supabase > SQL Editor, puis « Run ». Le script peut être relancé sans danger.
-- Ensuite : redéployer les fonctions (bash scripts/deployer-fonctions.sh), puis déposer le modèle
-- d'amélioration IA dans le dossier « modeles » de Storage (voir la partie 6).
--
-- Principe : toute différence entre les offres est appliquée ICI ou dans les fonctions serveur,
-- jamais seulement dans le navigateur.
--   Minutes d'IA       : réservées AVANT chaque appel à Groq (reserver_transcription), ajustées après.
--   Vidéos analysées   : réservées AVANT chaque appel à Gemini (reserver_analyse), remboursées si échec.
--   Clips par vidéo    : plafonnés par la fonction analyze.
--   Transcription haute précision et analyse approfondie : le modèle est choisi par le serveur selon l'offre.
--   Amélioration IA de la qualité : le modèle (poids du réseau) n'est servi qu'aux offres qui l'incluent.

-- ---------- 1. Nouvelles colonnes des offres ----------
alter table public.plans add column if not exists sort_order integer not null default 0;
alter table public.plans add column if not exists price_month_cents integer not null default 0;
alter table public.plans add column if not exists price_year_cents integer not null default 0;
alter table public.plans add column if not exists analyses_per_month integer not null default 15;
alter table public.plans add column if not exists ai_enhance boolean not null default false;
alter table public.plans add column if not exists hq_transcription boolean not null default false;
alter table public.plans add column if not exists deep_analysis boolean not null default false;
alter table public.plans add column if not exists karaoke boolean not null default false;

alter table public.plans drop constraint if exists plans_prix_positifs;
alter table public.plans add constraint plans_prix_positifs check (price_month_cents >= 0 and price_year_cents >= 0);
alter table public.plans drop constraint if exists plans_analyses_positives;
alter table public.plans add constraint plans_analyses_positives check (analyses_per_month >= 1);

-- ---------- 2. Les trois offres ----------
-- Durée maximale d'une vidéo : 20 min (Gratuit), 3 h (Pro), 3 h 30 (Ultra).
-- Sous-titres animés (karaoké, viral) : toutes les offres (calculés sur l'ordinateur, sans coût serveur).
-- Le cadrage automatique (auto_framing) n'est plus proposé : remplacé par le montage intelligent, ouvert à tous.
insert into public.plans (
  id, name, sort_order, price_month_cents, price_year_cents, monthly_minutes, max_video_minutes,
  moments_per_analysis, analyses_per_month, auto_framing, karaoke, ai_enhance, hq_transcription, deep_analysis
) values
  ('free',  'Gratuit', 0,    0,     0,  210,  20,  3,  15, false, true, false, false, false),
  ('pro',   'Pro',     1, 1200, 12000,  600, 180, 10,  60, false, true, true,  false, false),
  ('ultra', 'Ultra',   2, 2900, 29000, 2400, 210, 10, 120, false, true, true,  true,  true)
on conflict (id) do update set
  name = excluded.name,
  sort_order = excluded.sort_order,
  price_month_cents = excluded.price_month_cents,
  price_year_cents = excluded.price_year_cents,
  monthly_minutes = excluded.monthly_minutes,
  max_video_minutes = excluded.max_video_minutes,
  moments_per_analysis = excluded.moments_per_analysis,
  analyses_per_month = excluded.analyses_per_month,
  auto_framing = excluded.auto_framing,
  karaoke = excluded.karaoke,
  ai_enhance = excluded.ai_enhance,
  hq_transcription = excluded.hq_transcription,
  deep_analysis = excluded.deep_analysis;

-- Premium devient Pro : les comptes Premium passent sur Pro, puis l'offre Premium disparaît.
update public.profiles set plan = 'pro' where plan = 'premium';
delete from public.plans where id = 'premium';

-- ---------- 3. Offre effective d'un compte ----------
-- Compte développeur : droits de l'offre Ultra pour les tests (le plan enregistré ne change pas).
create or replace function public.offre_effective(uid uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when pr.developer then 'ultra' else pr.plan end from public.profiles pr where pr.id = uid;
$$;
revoke all on function public.offre_effective(uuid) from public, anon, authenticated;
grant execute on function public.offre_effective(uuid) to service_role;

-- ---------- 4. « Mon offre » (site) et « offre de » (fonctions serveur) ----------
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
  developer boolean,
  analyses_per_month integer,
  analyses_used bigint,
  ai_enhance boolean,
  hq_transcription boolean,
  deep_analysis boolean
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
    p.deep_analysis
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
  deep_analysis boolean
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
    p.deep_analysis
  from public.profiles pr
  join public.plans p on p.id = case when pr.developer then 'ultra' else pr.plan end
  where pr.id = uid;
$$;
revoke all on function public.offre_de(uuid) from public, anon, authenticated;
grant execute on function public.offre_de(uuid) to service_role;

-- ---------- 5. Réservations : le quota est vérifié et décompté d'un seul geste ----------
-- Avant : la consommation était notée APRÈS l'appel à l'IA. Plusieurs demandes envoyées en même
-- temps passaient donc toutes la vérification avant d'être comptées (dépassement du quota possible).
-- Désormais, chaque demande réserve sa part sous verrou (une demande à la fois par compte),
-- puis la fonction serveur ajuste la réservation à la consommation réelle, ou l'annule si l'IA échoue.

-- Tolérance de 60 s sur les minutes : chevauchement de 2 s entre deux tranches de son et arrondis
-- (une vidéo à la durée maximale tient ainsi dans le reste du quota).
create or replace function public.reserver_transcription(uid uuid, secondes numeric)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  quota numeric;
  utilise numeric;
  evt bigint;
begin
  if secondes is null or secondes <= 0 or secondes > 3600 then
    raise exception 'secondes-invalides';
  end if;
  perform 1 from public.profiles where id = uid for update;
  if not found then
    raise exception 'profil-introuvable';
  end if;
  select p.monthly_minutes * 60 into quota
  from public.plans p where p.id = public.offre_effective(uid);
  select coalesce(sum(amount), 0) into utilise from public.usage_events
  where user_id = uid and kind = 'transcribe' and created_at >= public.debut_du_mois();
  if utilise >= quota or utilise + secondes > quota + 60 then
    raise exception 'credits';
  end if;
  insert into public.usage_events (user_id, kind, amount) values (uid, 'transcribe', secondes) returning id into evt;
  return evt;
end;
$$;
revoke all on function public.reserver_transcription(uuid, numeric) from public, anon, authenticated;
grant execute on function public.reserver_transcription(uuid, numeric) to service_role;

-- Vidéos analysées : plafond du mois (offre) et garde-fou sur 24 h glissantes (par_jour).
create or replace function public.reserver_analyse(uid uuid, par_jour integer)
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
  select p.analyses_per_month into quota
  from public.plans p where p.id = public.offre_effective(uid);
  select count(*) into mois from public.usage_events
  where user_id = uid and kind = 'analyze' and created_at >= public.debut_du_mois();
  if mois >= quota then
    raise exception 'analyses';
  end if;
  select count(*) into jour from public.usage_events
  where user_id = uid and kind = 'analyze' and created_at >= now() - interval '24 hours';
  if jour >= par_jour then
    raise exception 'daily-limit';
  end if;
  insert into public.usage_events (user_id, kind, amount) values (uid, 'analyze', 1) returning id into evt;
  return evt;
end;
$$;
revoke all on function public.reserver_analyse(uuid, integer) from public, anon, authenticated;
grant execute on function public.reserver_analyse(uuid, integer) to service_role;

-- Ajuste une réservation à la consommation réelle (secondes transcrites), ou l'annule (null).
create or replace function public.regler_consommation(evt bigint, uid uuid, montant numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if montant is null then
    delete from public.usage_events where id = evt and user_id = uid;
  else
    update public.usage_events set amount = greatest(montant, 0) where id = evt and user_id = uid;
  end if;
end;
$$;
revoke all on function public.regler_consommation(bigint, uuid, numeric) from public, anon, authenticated;
grant execute on function public.regler_consommation(bigint, uuid, numeric) to service_role;

-- ---------- 6. Modèle d'amélioration IA : servi seulement aux offres qui l'incluent ----------
-- Dossier privé « modeles » de Supabase Storage. Après ce script : Storage > modeles > Upload file,
-- et déposer public/models/realesr-general-x4v3.f16.bin (4,9 Mo). Le site ne publie plus ce fichier.
insert into storage.buckets (id, name, public)
values ('modeles', 'modeles', false)
on conflict (id) do update set public = false;

create or replace function public.droit_amelioration_ia()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select p.ai_enhance from public.plans p where p.id = public.offre_effective((select auth.uid()))
  ), false);
$$;
revoke all on function public.droit_amelioration_ia() from public, anon;
grant execute on function public.droit_amelioration_ia() to authenticated;

drop policy if exists "Modèle d'amélioration IA : offres qui l'incluent" on storage.objects;
create policy "Modèle d'amélioration IA : offres qui l'incluent" on storage.objects
  for select to authenticated
  using (bucket_id = 'modeles' and public.droit_amelioration_ia());

-- ---------- Vérification ----------
-- Doit afficher 3 offres (free, pro, ultra) et aucun compte resté sur « premium ».
select id, name, price_month_cents, monthly_minutes, max_video_minutes, moments_per_analysis,
       analyses_per_month, karaoke, ai_enhance, hq_transcription, deep_analysis
from public.plans order by sort_order;
select plan, count(*) as comptes from public.profiles group by plan order by plan;
