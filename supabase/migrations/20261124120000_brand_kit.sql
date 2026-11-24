-- 24 novembre 2026 : Brand Kit (étape 5a) — identités visuelles gardées dans le compte.
-- À coller dans Supabase > SQL Editor, puis « Run ». Le script peut être relancé sans danger.
-- Aucun prérequis, aucune fonction serveur à redéployer.
--
-- Une ligne par identité (nom, logo, couleurs, place du logo), lue et écrite par le site,
-- uniquement par son propriétaire (RLS). Le logo est une petite image (512 px au plus, PNG ou WebP)
-- rangée avec l'identité : pas d'espace de stockage à créer.
-- Garde-fous : 400 Ko au plus par identité, 10 identités au plus par compte.
-- Quel Brand Kit utiliser : préférence de montage « brandKit » (table editing_preferences, ou
-- réglage propre à une vidéo, table projects).

create table if not exists public.brand_kits (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 400000),
  updated_at timestamptz not null default now()
);
create index if not exists brand_kits_user_id_idx on public.brand_kits (user_id);
alter table public.brand_kits enable row level security;

drop policy if exists "Brand Kit : lire les siens" on public.brand_kits;
create policy "Brand Kit : lire les siens" on public.brand_kits
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Brand Kit : créer les siens" on public.brand_kits;
create policy "Brand Kit : créer les siens" on public.brand_kits
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "Brand Kit : modifier les siens" on public.brand_kits;
create policy "Brand Kit : modifier les siens" on public.brand_kits
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "Brand Kit : supprimer les siens" on public.brand_kits;
create policy "Brand Kit : supprimer les siens" on public.brand_kits
  for delete to authenticated using ((select auth.uid()) = user_id);

-- 10 identités au plus par compte (le site l'empêche aussi ; ceci protège la base).
create or replace function public.brand_kits_limit() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  -- (une identité déjà enregistrée qu'on modifie par « upsert » passe aussi par ici : on ne la compte pas)
  if (select count(*) from public.brand_kits where user_id = new.user_id and id <> new.id) >= 10 then
    raise exception 'Brand Kit : 10 identités au plus par compte';
  end if;
  return new;
end;
$$;
drop trigger if exists brand_kits_limit on public.brand_kits;
create trigger brand_kits_limit before insert on public.brand_kits
  for each row execute function public.brand_kits_limit();

-- Vérification : la table existe, RLS activé, 4 règles.
select c.relrowsecurity as rls_active,
  (select count(*) from pg_policies where schemaname = 'public' and tablename = 'brand_kits') as regles
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname = 'brand_kits';
