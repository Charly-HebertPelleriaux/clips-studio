-- 18 novembre 2026 : préférences de montage gardées dans le compte.
-- À coller dans Supabase > SQL Editor, puis « Run ». Le script peut être relancé sans danger.
-- Aucun prérequis, aucune fonction serveur à redéployer.
--
-- Les préférences de montage (silences, volume, sous-titres, accroche, B-Roll, analyse visuelle)
-- étaient gardées dans le navigateur seulement : elles suivent maintenant le compte, d'un appareil à
-- l'autre et après une reconnexion. Une ligne par compte, lue et écrite par le site, uniquement par
-- son propriétaire (RLS). Les réglages propres à une vidéo restent, eux, avec le projet (table projects).
-- Contenu : de petites valeurs (« balanced », true, « #ff5a36 »…), jamais de texte libre.

create table if not exists public.editing_preferences (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 8000),
  updated_at timestamptz not null default now()
);
alter table public.editing_preferences enable row level security;

drop policy if exists "Préférences de montage : lire les siennes" on public.editing_preferences;
create policy "Préférences de montage : lire les siennes" on public.editing_preferences
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Préférences de montage : créer les siennes" on public.editing_preferences;
create policy "Préférences de montage : créer les siennes" on public.editing_preferences
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "Préférences de montage : modifier les siennes" on public.editing_preferences;
create policy "Préférences de montage : modifier les siennes" on public.editing_preferences
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Vérification : la table existe, RLS activé, 3 règles.
select c.relrowsecurity as rls_active,
  (select count(*) from pg_policies where schemaname = 'public' and tablename = 'editing_preferences') as regles
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname = 'editing_preferences';
