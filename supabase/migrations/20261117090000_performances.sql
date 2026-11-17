-- 17 novembre 2026 : suivi des performances réelles des clips publiés.
-- À coller dans Supabase > SQL Editor, puis « Run ». Le script peut être relancé sans danger.
--
-- Ce que la table garde : pour chaque clip et chaque plateforme, les chiffres que l'utilisateur
-- recopie depuis TikTok, Instagram ou YouTube (vues, j'aime, durée moyenne vue…), sa date de
-- publication et une « photo » de la note du clip au moment de la saisie (note sur 100 et
-- sous-notes des critères). Rien d'autre : ni lien vers la publication, ni nom de compte, ni
-- texte libre. Aucune interface payante, aucune connexion aux réseaux sociaux.
--
-- Règle d'or, comme pour les projets : chaque personne ne voit et ne modifie QUE ses lignes (RLS).
--
-- Les performances ne sont PAS supprimées avec le projet : l'historique ne garde que les
-- 30 projets les plus récents (les plus anciens sont retirés du compte automatiquement), alors que
-- l'apprentissage a besoin de durée. Elles le sont avec le compte, ou une à une depuis la page
-- Performances.

create table if not exists public.clip_performances (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Projet et clip d'origine (mêmes identifiants que dans « projects » et dans ses extraits).
  project_id text not null check (char_length(project_id) between 1 and 40),
  clip_id text not null check (char_length(clip_id) between 1 and 60),
  platform text not null check (platform in ('tiktok', 'instagram', 'youtube', 'other')),
  published_on date not null check (published_on >= date '2005-01-01'),
  -- Date du relevé des chiffres (les vues augmentent avec le temps : l'âge du clip compte).
  measured_at timestamptz not null default now(),
  views bigint not null check (views between 0 and 100000000000),
  likes bigint check (likes between 0 and 100000000000),
  comments bigint check (comments between 0 and 100000000000),
  shares bigint check (shares between 0 and 100000000000),
  avg_watch_seconds real check (avg_watch_seconds between 0 and 36000),
  retention_pct real check (retention_pct between 0 and 100),
  completion_pct real check (completion_pct between 0 and 100),
  -- Note du clip au moment de la saisie (note, sous-notes, durée, titre du clip et du projet).
  snapshot jsonb not null default '{}'::jsonb check (pg_column_size(snapshot) <= 8000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, project_id, clip_id, platform),
  -- Un relevé ne peut pas précéder la publication (un jour de marge pour les fuseaux horaires).
  constraint releve_apres_publication check ((measured_at at time zone 'UTC')::date >= published_on - 1)
);
create index if not exists performances_par_compte on public.clip_performances (user_id, measured_at desc);
alter table public.clip_performances enable row level security;

drop policy if exists "Lire ses performances" on public.clip_performances;
create policy "Lire ses performances" on public.clip_performances
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Créer ses performances" on public.clip_performances;
create policy "Créer ses performances" on public.clip_performances
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "Modifier ses performances" on public.clip_performances;
create policy "Modifier ses performances" on public.clip_performances
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "Supprimer ses performances" on public.clip_performances;
create policy "Supprimer ses performances" on public.clip_performances
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Garde-fou : 3 000 relevés au plus par compte (une mise à jour d'un relevé existant passe toujours).
create or replace function public.limiter_performances()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.clip_performances
    where user_id = new.user_id and project_id = new.project_id and clip_id = new.clip_id and platform = new.platform
  ) then
    return new;
  end if;
  if (select count(*) from public.clip_performances where user_id = new.user_id) >= 3000 then
    raise exception 'Trop de performances enregistrées (3 000 au maximum).';
  end if;
  return new;
end;
$$;
drop trigger if exists limiter_performances on public.clip_performances;
create trigger limiter_performances before insert on public.clip_performances
  for each row execute function public.limiter_performances();
revoke all on function public.limiter_performances() from public, anon, authenticated;

-- Droits : rien pour les visiteurs sans compte ; lecture et écriture de ses lignes pour les comptes.
revoke all on public.clip_performances from anon;
grant select, insert, update, delete on public.clip_performances to authenticated;
revoke truncate, references, trigger on public.clip_performances from anon, authenticated;

-- Vérification : doit afficher 1 ligne, avec rls_active = true.
select relname as table_name, relrowsecurity as rls_active
from pg_class
where relnamespace = 'public'::regnamespace and relname = 'clip_performances';
