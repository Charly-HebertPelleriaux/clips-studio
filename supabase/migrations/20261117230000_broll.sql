-- 17 novembre 2026 (soir) : B-Roll automatiques (offres Pro et Ultra).
-- À coller dans Supabase > SQL Editor, puis « Run ». Le script peut être relancé sans danger.
-- Aucun prérequis. Ensuite : ranger les clés des banques de vidéos dans les secrets Supabase
-- (PEXELS_API_KEY, PIXABAY_API_KEY), puis redéployer les fonctions (bash scripts/deployer-fonctions.sh) :
-- nouvelle fonction « broll ».
--
-- Principe : la fonction « broll » cherche des vidéos d'illustration dans Pexels et Pixabay, par
-- leurs API officielles, avec les clés gardées côté serveur. Les vidéos elles-mêmes sont
-- téléchargées par le navigateur de l'utilisateur, directement depuis ces banques : rien ne passe
-- par Supabase.
--
-- 1. broll_cache : résultats de chaque recherche gardés 24 h (exigé par Pixabay, et partagé entre
--    tous les comptes : une même recherche ne coûte qu'un appel par jour). Contenu : mots-clés en
--    anglais (« city traffic at night ») et liste de vidéos publiques. Aucun lien avec un compte.
-- 2. broll_requests : nombre de recherches demandées par compte, pour le garde-fou sur 24 h
--    (400 recherches) : sans lui, un seul compte pourrait épuiser le quota de Pexels (200 par heure
--    pour tout le site). Seulement un nombre et une date, effacés avec le compte.
-- Les deux tables ne sont lisibles et modifiables que par les fonctions serveur (RLS activé, aucune
-- règle d'accès pour le site).

create table if not exists public.broll_cache (
  key text primary key,               -- « pexels|city traffic at night »
  results jsonb not null,
  fetched_at timestamptz not null default now()
);
alter table public.broll_cache enable row level security;
create index if not exists broll_cache_fetched_at on public.broll_cache (fetched_at);

create table if not exists public.broll_requests (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  queries integer not null check (queries > 0 and queries <= 100),
  at timestamptz not null default now()
);
alter table public.broll_requests enable row level security;
create index if not exists broll_requests_user_at on public.broll_requests (user_id, at);

-- Vérification : les deux tables existent, RLS activé.
select c.relname as table_creee, c.relrowsecurity as rls_active
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname in ('broll_cache', 'broll_requests');
