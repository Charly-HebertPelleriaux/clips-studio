-- Phase 5.3 : tables des comptes de Clips Studio (nom provisoire).
-- À coller dans Supabase > SQL Editor, puis « Run ». Le script peut être relancé sans danger.
--
-- Règle d'or : chaque personne ne voit et ne modifie QUE ses propres lignes (Row Level Security).
-- Aucune vidéo n'est stockée : seulement les noms, les réglages et les extraits des projets.

-- ---------- 1. Profils : un par compte, créé automatiquement ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  plan text not null default 'free' check (plan in ('free', 'premium')),
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;

drop policy if exists "Lire son profil" on public.profiles;
create policy "Lire son profil" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
-- Pas de règle de modification : le plan ne se change que depuis le tableau de bord (à la main).

create or replace function public.creer_profil()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists creer_profil_apres_inscription on auth.users;
create trigger creer_profil_apres_inscription
  after insert on auth.users
  for each row execute function public.creer_profil();

-- Comptes déjà créés avant ce script (le vôtre) : profil ajouté maintenant.
insert into public.profiles (id) select id from auth.users on conflict (id) do nothing;

-- ---------- 2. Projets : l'historique, rattaché au compte ----------
create table if not exists public.projects (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 40),
  name text not null check (char_length(name) <= 300),
  size bigint not null check (size >= 0),
  duration double precision not null check (duration >= 0),
  -- Réglages et extraits (format, résolution, accroches, sous-titres…).
  data jsonb not null default '{}'::jsonb check (pg_column_size(data) <= 1000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
create index if not exists projects_recents on public.projects (user_id, updated_at desc);
alter table public.projects enable row level security;

drop policy if exists "Lire ses projets" on public.projects;
create policy "Lire ses projets" on public.projects
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Créer ses projets" on public.projects;
create policy "Créer ses projets" on public.projects
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "Modifier ses projets" on public.projects;
create policy "Modifier ses projets" on public.projects
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "Supprimer ses projets" on public.projects;
create policy "Supprimer ses projets" on public.projects
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Garde-fou : 100 projets au plus par compte.
create or replace function public.limiter_projets()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select count(*) from public.projects where user_id = new.user_id) >= 100 then
    raise exception 'Trop de projets enregistrés (100 au maximum).';
  end if;
  return new;
end;
$$;
drop trigger if exists limiter_projets on public.projects;
create trigger limiter_projets before insert on public.projects
  for each row execute function public.limiter_projets();

-- ---------- 3. Consommation de l'IA (remplie par les fonctions serveur, étape 5.4) ----------
create table if not exists public.usage_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('transcribe', 'analyze')),
  -- Secondes de son transcrites, ou 1 par analyse.
  amount numeric not null check (amount >= 0),
  created_at timestamptz not null default now()
);
create index if not exists usage_par_compte on public.usage_events (user_id, created_at desc);
alter table public.usage_events enable row level security;

drop policy if exists "Lire sa consommation" on public.usage_events;
create policy "Lire sa consommation" on public.usage_events
  for select to authenticated using ((select auth.uid()) = user_id);
-- Pas de règle d'écriture : seules les fonctions serveur (clé secrète) peuvent écrire.

-- ---------- 4. Droits d'accès : rien pour les visiteurs sans compte ----------
revoke all on public.profiles, public.projects, public.usage_events from anon;
grant select on public.profiles to authenticated;
grant select, insert, update, delete on public.projects to authenticated;
grant select on public.usage_events to authenticated;

-- Vérification : doit afficher 3 lignes, toutes avec rls_active = true.
select relname as table_name, relrowsecurity as rls_active
from pg_class
where relnamespace = 'public'::regnamespace and relname in ('profiles', 'projects', 'usage_events');
