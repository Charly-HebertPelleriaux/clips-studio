-- 17 novembre 2026 (soir) : B-Roll automatiques (offres Pro et Ultra).
-- À coller dans Supabase > SQL Editor, puis « Run ». Le script peut être relancé sans danger.
-- Aucun prérequis. Ensuite : ranger la clé de Pixabay dans les secrets Supabase (PIXABAY_API_KEY),
-- puis redéployer les fonctions (bash scripts/deployer-fonctions.sh) : nouvelle fonction « broll ».
--
-- Principe : la fonction « broll » relit le texte déjà transcrit des clips retenus, fait choisir
-- par Gemini les passages à illustrer (avec des mots-clés), puis cherche des vidéos dans Pixabay par
-- son API officielle, avec la clé gardée côté serveur. Les vidéos elles-mêmes sont téléchargées par
-- le navigateur de l'utilisateur, directement depuis Pixabay : rien ne passe par Supabase.
--
-- 1. broll_cache : résultats de chaque recherche Pixabay gardés 24 h (exigé par Pixabay), partagés
--    entre tous les comptes (une même recherche ne coûte qu'un appel par jour). Contenu : mots-clés
--    en anglais (« city traffic night ») et liste de vidéos publiques. Aucun lien avec un compte.
-- 2. broll_requests : nombre de clips traités par compte, pour le garde-fou de 100 clips sur 24 h
--    (borne le coût de Gemini). Seulement un nombre et une date, effacés avec le compte.
-- Les deux tables ne sont lisibles et modifiables que par les fonctions serveur (RLS activé, aucune
-- règle d'accès pour le site).

create table if not exists public.broll_cache (
  key text primary key,               -- « pixabay|city traffic night »
  results jsonb not null,
  fetched_at timestamptz not null default now()
);
alter table public.broll_cache enable row level security;
create index if not exists broll_cache_fetched_at on public.broll_cache (fetched_at);

create table if not exists public.broll_requests (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  clips integer not null check (clips > 0 and clips <= 10),
  at timestamptz not null default now()
);
-- Table créée par la première version de ce script (17/11, avant 23 h 50) : colonne « queries »
-- (nombre de mots-clés). Elle devient « clips » (nombre de clips), avec la nouvelle limite.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'broll_requests' and column_name = 'queries'
  ) then
    delete from public.broll_requests;  -- anciens compteurs (en mots-clés) : sans valeur ici
    alter table public.broll_requests drop constraint if exists broll_requests_queries_check;
    alter table public.broll_requests rename column queries to clips;
  end if;
end $$;
alter table public.broll_requests drop constraint if exists broll_requests_clips_check;
alter table public.broll_requests add constraint broll_requests_clips_check check (clips > 0 and clips <= 10);
alter table public.broll_requests enable row level security;
create index if not exists broll_requests_user_at on public.broll_requests (user_id, at);

-- Vérification : les deux tables existent, RLS activé, et la colonne s'appelle bien « clips ».
select c.relname as table_creee, c.relrowsecurity as rls_active,
  exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'broll_requests' and column_name = 'clips'
  ) as colonne_clips
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname in ('broll_cache', 'broll_requests');
