-- Phase 6 : offres Gratuit et Premium (sans paiement). À coller dans Supabase > SQL Editor, puis « Run ».
-- Le script peut être relancé sans danger. Les chiffres se changent ensuite directement dans la table « plans ».
--
-- 1 crédit = 1 minute de son transcrite par l'IA, remis à zéro le 1er de chaque mois (heure de Paris).
-- L'analyse des moments forts et l'export ne consomment pas de crédit.

-- ---------- 1. Les offres ----------
create table if not exists public.plans (
  id text primary key,
  name text not null,
  monthly_minutes integer not null check (monthly_minutes >= 0),
  max_video_minutes integer not null check (max_video_minutes > 0),
  moments_per_analysis integer not null check (moments_per_analysis between 1 and 10),
  auto_framing boolean not null default false
);

insert into public.plans (id, name, monthly_minutes, max_video_minutes, moments_per_analysis, auto_framing) values
  ('free', 'Gratuit', 60, 30, 1, false),
  ('premium', 'Premium', 600, 180, 3, true)
on conflict (id) do nothing;

-- Les offres sont publiques (page « Offres » visible sans compte) ; seul le tableau de bord peut les modifier.
alter table public.plans enable row level security;
drop policy if exists "Lire les offres" on public.plans;
create policy "Lire les offres" on public.plans for select to anon, authenticated using (true);
revoke all on public.plans from anon, authenticated;
grant select on public.plans to anon, authenticated;

-- Le plan d'un profil doit exister dans « plans ».
alter table public.profiles drop constraint if exists profiles_plan_check;
alter table public.profiles drop constraint if exists profiles_plan_fkey;
alter table public.profiles add constraint profiles_plan_fkey foreign key (plan) references public.plans (id);

-- ---------- 2. Début du mois en cours (heure de Paris) ----------
create or replace function public.debut_du_mois()
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select (date_trunc('month', now() at time zone 'Europe/Paris')) at time zone 'Europe/Paris';
$$;

-- ---------- 3. « Mon offre » : plan + consommation du mois, pour le compte connecté ----------
-- Fonction « security invoker » : elle lit avec les droits de la personne, donc les règles RLS s'appliquent.
create or replace function public.mon_offre()
returns table (
  plan text,
  plan_name text,
  monthly_minutes integer,
  used_seconds numeric,
  max_video_minutes integer,
  moments_per_analysis integer,
  auto_framing boolean,
  resets_at timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    p.id,
    p.name,
    p.monthly_minutes,
    coalesce((
      select sum(u.amount) from public.usage_events u
      where u.user_id = (select auth.uid()) and u.kind = 'transcribe' and u.created_at >= public.debut_du_mois()
    ), 0),
    p.max_video_minutes,
    p.moments_per_analysis,
    p.auto_framing,
    (public.debut_du_mois() at time zone 'Europe/Paris' + interval '1 month') at time zone 'Europe/Paris'
  from public.profiles pr
  join public.plans p on p.id = pr.plan
  where pr.id = (select auth.uid());
$$;

revoke all on function public.mon_offre() from public, anon;
grant execute on function public.mon_offre() to authenticated;
grant execute on function public.debut_du_mois() to authenticated, service_role;

-- ---------- 4. La même chose pour les fonctions serveur (clé secrète uniquement) ----------
create or replace function public.offre_de(uid uuid)
returns table (
  plan text,
  monthly_minutes integer,
  used_seconds numeric,
  max_video_minutes integer,
  moments_per_analysis integer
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
    p.moments_per_analysis
  from public.profiles pr
  join public.plans p on p.id = pr.plan
  where pr.id = uid;
$$;

revoke all on function public.offre_de(uuid) from public, anon, authenticated;
grant execute on function public.offre_de(uuid) to service_role;

-- Vérification : doit afficher les 2 offres.
select id, name, monthly_minutes, max_video_minutes, moments_per_analysis, auto_framing from public.plans order by monthly_minutes;
