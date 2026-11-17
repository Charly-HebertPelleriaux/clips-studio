-- 17 novembre 2026 : page Profil (identité, photo, statistiques, distinctions) et suppression du compte.
-- À coller dans Supabase > SQL Editor, puis « Run ». Le script peut être relancé sans danger.
-- PRÉREQUIS : migrations du 15 et du 17 novembre déjà lancées (offres, recherche IA, analyse visuelle).
-- Ensuite : redéployer les fonctions (bash scripts/deployer-fonctions.sh) : « analyze » note désormais
-- le nombre de moments forts proposés, pour les statistiques.
--
-- Principes, comme pour les offres :
--   - la table profiles reste en LECTURE SEULE depuis le site : pseudo, nom, biographie et couleur
--     passent par la fonction modifier_profil, qui vérifie tout côté serveur ;
--   - le plan et l'accès développeur ne sont toujours modifiables que depuis le tableau de bord ;
--   - les statistiques et les distinctions sont CALCULÉES PAR LA BASE à partir de la consommation
--     (usage_events), écrite uniquement par les fonctions serveur : rien ne vient du navigateur ;
--   - aucune nouvelle source de vérité : l'adresse e-mail reste celle du compte (auth.users),
--     l'offre celle de mon_offre, les projets ceux de la table projects.

-- ---------- 0. Prérequis ----------
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'usage_events' and column_name = 'details'
  ) then
    raise exception 'Lancez d''abord les migrations du 15 et du 17 novembre (offres, recherche IA, analyse visuelle), puis relancez ce script.';
  end if;
end $$;

-- ---------- 1. Profil : pseudo, nom affiché, biographie, couleur, photo ----------
-- L'identifiant technique du compte (id) ne change jamais : le pseudo n'est qu'un libellé.
alter table public.profiles add column if not exists username text;
alter table public.profiles add column if not exists display_name text;
alter table public.profiles add column if not exists bio text;
alter table public.profiles add column if not exists accent text;
alter table public.profiles add column if not exists avatar_updated_at timestamptz;
alter table public.profiles add column if not exists profile_updated_at timestamptz;

-- Pseudo : 3 à 24 caractères, minuscules, chiffres, « . » et « _ » (ni au début, ni à la fin, ni doublés).
alter table public.profiles drop constraint if exists profiles_pseudo_valide;
alter table public.profiles add constraint profiles_pseudo_valide check (
  username is null or (username ~ '^[a-z0-9][a-z0-9._]{1,22}[a-z0-9]$' and username !~ '[._]{2}')
);
alter table public.profiles drop constraint if exists profiles_nom_valide;
alter table public.profiles add constraint profiles_nom_valide check (
  display_name is null or (char_length(display_name) between 1 and 40 and display_name !~ '[[:cntrl:]]')
);
alter table public.profiles drop constraint if exists profiles_bio_valide;
alter table public.profiles add constraint profiles_bio_valide check (
  bio is null or (char_length(bio) between 1 and 160 and bio !~ '[[:cntrl:]]')
);
-- Couleurs proposées (même liste que src/lib/profile.ts, ACCENTS).
alter table public.profiles drop constraint if exists profiles_couleur_valide;
alter table public.profiles add constraint profiles_couleur_valide check (
  accent is null or accent in ('orange', 'ambre', 'vert', 'turquoise', 'bleu', 'violet', 'rose')
);
create unique index if not exists profiles_pseudo_unique on public.profiles (username) where username is not null;

-- Pseudos réservés (noms du site, rôles) : jamais attribués.
create or replace function public.pseudo_reserve(p text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p = any (array[
    'admin', 'administrateur', 'administrator', 'root', 'system', 'systeme', 'support', 'aide', 'help',
    'contact', 'moderateur', 'moderator', 'staff', 'equipe', 'team', 'officiel', 'official',
    'clips', 'clipsstudio', 'clips.studio', 'clips_studio', 'clipia', 'studio', 'profil', 'profile',
    'transparence', 'parametres', 'settings', 'offres', 'resultats', 'connexion', 'compte', 'account',
    'null', 'undefined', 'anonyme', 'anonymous', 'invite', 'guest'
  ]);
$$;
revoke all on function public.pseudo_reserve(text) from public, anon, authenticated;

-- Disponibilité d'un pseudo : « libre », « actuel » (déjà le vôtre), « pris », « reserve » ou « invalide ».
-- Ne révèle rien d'autre que l'existence du pseudo (ni compte, ni adresse).
create or replace function public.pseudo_disponible(p text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  v text := lower(btrim(coalesce(p, '')));
  proprietaire uuid;
begin
  if uid is null then
    raise exception 'auth';
  end if;
  if v !~ '^[a-z0-9][a-z0-9._]{1,22}[a-z0-9]$' or v ~ '[._]{2}' then
    return 'invalide';
  end if;
  if public.pseudo_reserve(v) then
    return 'reserve';
  end if;
  select id into proprietaire from public.profiles where username = v;
  if proprietaire is null then
    return 'libre';
  end if;
  return case when proprietaire = uid then 'actuel' else 'pris' end;
end;
$$;
revoke all on function public.pseudo_disponible(text) from public, anon;
grant execute on function public.pseudo_disponible(text) to authenticated;

-- Texte libre nettoyé : caractères de contrôle retirés, espaces (et retours à la ligne) regroupés.
create or replace function public.texte_profil(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(btrim(regexp_replace(regexp_replace(coalesce(p, ''), '[[:cntrl:]]', ' ', 'g'), '\s+', ' ', 'g')), '');
$$;
revoke all on function public.texte_profil(text) from public, anon, authenticated;

-- Modification du profil de la personne connectée, et d'elle seule. Refus explicites :
-- pseudo-invalide, pseudo-reserve, pseudo-pris, nom-invalide, bio-invalide, couleur-invalide.
-- Un pseudo vide retire le pseudo ; un nom ou une biographie vides les retirent.
create or replace function public.modifier_profil(p_username text, p_display_name text, p_bio text, p_accent text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  v_user text := nullif(lower(btrim(coalesce(p_username, ''))), '');
  v_name text := public.texte_profil(p_display_name);
  v_bio text := public.texte_profil(p_bio);
  v_accent text := nullif(btrim(coalesce(p_accent, '')), '');
begin
  if uid is null then
    raise exception 'auth';
  end if;
  if v_user is not null then
    if v_user !~ '^[a-z0-9][a-z0-9._]{1,22}[a-z0-9]$' or v_user ~ '[._]{2}' then
      raise exception 'pseudo-invalide';
    end if;
    -- Un pseudo réservé déjà attribué (avant la réservation) reste à son propriétaire.
    if public.pseudo_reserve(v_user)
       and not exists (select 1 from public.profiles where id = uid and username = v_user) then
      raise exception 'pseudo-reserve';
    end if;
  end if;
  if v_name is not null and char_length(v_name) > 40 then
    raise exception 'nom-invalide';
  end if;
  if v_bio is not null and char_length(v_bio) > 160 then
    raise exception 'bio-invalide';
  end if;
  if v_accent is not null and v_accent not in ('orange', 'ambre', 'vert', 'turquoise', 'bleu', 'violet', 'rose') then
    raise exception 'couleur-invalide';
  end if;
  begin
    update public.profiles
    set username = v_user, display_name = v_name, bio = v_bio, accent = v_accent, profile_updated_at = now()
    where id = uid;
  exception when unique_violation then
    raise exception 'pseudo-pris';
  end;
end;
$$;
revoke all on function public.modifier_profil(text, text, text, text) from public, anon;
grant execute on function public.modifier_profil(text, text, text, text) to authenticated;

-- Réinitialisation des personnalisations (nom, biographie, couleur, photo). Le pseudo est gardé.
-- La photo elle-même est retirée par le site (Storage), juste après.
create or replace function public.reinitialiser_profil()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then
    raise exception 'auth';
  end if;
  update public.profiles
  set display_name = null, bio = null, accent = null, avatar_updated_at = null, profile_updated_at = now()
  where id = uid;
end;
$$;
revoke all on function public.reinitialiser_profil() from public, anon;
grant execute on function public.reinitialiser_profil() to authenticated;

-- ---------- 2. Photo de profil : dossier privé « avatars » de Storage ----------
-- Un seul fichier par compte : avatars/<id du compte>/avatar.webp (256 × 256, préparé par le site).
-- 512 Ko au plus, images seulement. Chaque personne ne lit et n'écrit QUE sa photo.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 524288, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Photo de profil : lire la sienne" on storage.objects;
create policy "Photo de profil : lire la sienne" on storage.objects
  for select to authenticated
  using (bucket_id = 'avatars' and name = (select auth.uid())::text || '/avatar.webp');
drop policy if exists "Photo de profil : déposer la sienne" on storage.objects;
create policy "Photo de profil : déposer la sienne" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'avatars' and name = (select auth.uid())::text || '/avatar.webp');
drop policy if exists "Photo de profil : remplacer la sienne" on storage.objects;
create policy "Photo de profil : remplacer la sienne" on storage.objects
  for update to authenticated
  using (bucket_id = 'avatars' and name = (select auth.uid())::text || '/avatar.webp')
  with check (bucket_id = 'avatars' and name = (select auth.uid())::text || '/avatar.webp');
drop policy if exists "Photo de profil : retirer la sienne" on storage.objects;
create policy "Photo de profil : retirer la sienne" on storage.objects
  for delete to authenticated
  using (bucket_id = 'avatars' and name = (select auth.uid())::text || '/avatar.webp');

-- Le site signale une photo déposée (ou retirée) ; la base vérifie qu'elle existe vraiment.
create or replace function public.noter_photo_profil(presente boolean)
returns timestamptz
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  quand timestamptz := now();
begin
  if uid is null then
    raise exception 'auth';
  end if;
  if presente then
    if not exists (
      select 1 from storage.objects where bucket_id = 'avatars' and name = uid::text || '/avatar.webp'
    ) then
      raise exception 'photo-absente';
    end if;
  else
    quand := null;
  end if;
  update public.profiles set avatar_updated_at = quand, profile_updated_at = now() where id = uid;
  return quand;
end;
$$;
revoke all on function public.noter_photo_profil(boolean) from public, anon;
grant execute on function public.noter_photo_profil(boolean) to authenticated;

-- ---------- 3. Statistiques et distinctions, calculées par la base ----------
-- Sources (toutes écrites par les fonctions serveur, jamais par le navigateur) :
--   analyze    : une ligne par analyse IA réussie (les analyses échouées sont remboursées, donc
--                retirées). Depuis le 17/11, details = { moments, video_seconds, focus, mode }.
--   transcribe : secondes de son réellement transcrites (mesurées par Groq).
--   search     : une ligne par recherche IA ; vision : une ligne par analyse visuelle.
-- Jours comptés à l'heure de Paris. Les analyses d'avant cette mise à jour n'ont pas de nombre de moments :
-- « analyses_measured » dit sur combien d'analyses portent les moments.
-- Un jour (heure de Paris) → midi ce jour-là : une date d'obtention sans décalage de fuseau.
create or replace function public.midi_a_paris(d date)
returns timestamptz
language sql
immutable
set search_path = ''
as $$
  select (d::timestamp + interval '12 hours') at time zone 'Europe/Paris';
$$;

create or replace function public.mes_statistiques()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  res jsonb;
begin
  if uid is null then
    return null;
  end if;

  with ev as (
    select kind, amount, details, created_at, (created_at at time zone 'Europe/Paris')::date as jour
    from public.usage_events
    where user_id = uid
  ),
  an as (
    select
      created_at,
      jour,
      case when jsonb_typeof(details -> 'moments') = 'number' then (details ->> 'moments')::numeric::int end as moments,
      case when jsonb_typeof(details -> 'video_seconds') = 'number' then (details ->> 'video_seconds')::numeric end as video_seconds,
      coalesce(details ->> 'focus' = 'true', false) as focus
    from ev
    where kind = 'analyze'
  ),
  jours as (
    select distinct jour from ev
  ),
  series as (
    -- Jours consécutifs : même valeur de (jour - rang) pour une même série.
    select min(jour) as debut, max(jour) as fin, count(*)::int as longueur
    from (select jour, jour - (row_number() over (order by jour))::int as groupe from jours) j
    group by groupe
  ),
  cumul_moments as (
    select created_at, sum(coalesce(moments, 0)) over (order by created_at rows unbounded preceding) as total
    from an
  ),
  cumul_secondes as (
    select created_at, sum(amount) over (order by created_at rows unbounded preceding) as total
    from ev
    where kind = 'transcribe'
  ),
  rang_jours as (
    select jour, row_number() over (order by jour) as n from jours
  ),
  rang_analyses as (
    select created_at, row_number() over (order by created_at) as n from an
  ),
  chiffres as (
    select
      (select count(*) from an)::int as analyses,
      (select count(moments) from an)::int as analyses_measured,
      (select coalesce(sum(moments), 0) from an)::int as moments,
      (select coalesce(sum(amount), 0) from ev where kind = 'transcribe')::numeric as transcribed_seconds,
      (select count(*) from ev where kind = 'search')::int as searches,
      (select count(*) from ev where kind = 'vision')::int as visual_analyses,
      (select count(*) from an where focus)::int as guided_analyses,
      (select count(*) from jours)::int as active_days,
      (select coalesce(max(longueur), 0) from series)::int as longest_streak,
      -- Série en cours : elle compte si son dernier jour est aujourd'hui ou hier.
      (select coalesce(max(longueur), 0) from series
        where fin >= (now() at time zone 'Europe/Paris')::date - 1)::int as current_streak
  )
  select jsonb_build_object(
    'member_since', (select created_at from public.profiles where id = uid),
    'analyses', c.analyses,
    'analyses_measured', c.analyses_measured,
    'moments', c.moments,
    'transcribed_seconds', round(c.transcribed_seconds),
    'searches', c.searches,
    'visual_analyses', c.visual_analyses,
    'guided_analyses', c.guided_analyses,
    'active_days', c.active_days,
    'longest_streak', c.longest_streak,
    'current_streak', c.current_streak,
    'first_analysis_at', (select min(created_at) from an),
    'last_activity_at', (select max(created_at) from ev),
    'best_analysis', (
      select jsonb_build_object('moments', moments, 'at', created_at)
      from an where moments is not null and moments > 0
      order by moments desc, created_at asc limit 1
    ),
    'longest_video', (
      select jsonb_build_object('seconds', round(video_seconds), 'at', created_at)
      from an where video_seconds is not null
      order by video_seconds desc, created_at asc limit 1
    ),
    'best_month', (
      select jsonb_build_object('month', to_char(mois, 'YYYY-MM'), 'analyses', n)
      from (select date_trunc('month', jour)::date as mois, count(*)::int as n from an group by 1) m
      order by n desc, mois desc limit 1
    ),
    -- Distinctions : seuil, valeur actuelle et date d'obtention (null tant qu'elle n'est pas obtenue).
    -- Même liste et même ordre que src/lib/profile.ts (BADGES).
    'badges', jsonb_build_array(
      jsonb_build_object('id', 'premier_clap', 'threshold', 1, 'value', c.analyses,
        'achieved_at', (select created_at from rang_analyses where n = 1)),
      jsonb_build_object('id', 'habitue', 'threshold', 10, 'value', c.analyses,
        'achieved_at', (select created_at from rang_analyses where n = 10)),
      jsonb_build_object('id', 'pepites', 'threshold', 50, 'value', c.moments,
        'achieved_at', (select min(created_at) from cumul_moments where total >= 50)),
      jsonb_build_object('id', 'machine', 'threshold', 250, 'value', c.moments,
        'achieved_at', (select min(created_at) from cumul_moments where total >= 250)),
      jsonb_build_object('id', 'marathon', 'threshold', 36000, 'value', round(c.transcribed_seconds),
        'achieved_at', (select min(created_at) from cumul_secondes where total >= 36000)),
      jsonb_build_object('id', 'directeur', 'threshold', 1, 'value', c.guided_analyses,
        'achieved_at', (select min(created_at) from an where focus)),
      jsonb_build_object('id', 'explorateur', 'threshold', 1, 'value', c.searches,
        'achieved_at', (select min(created_at) from ev where kind = 'search')),
      jsonb_build_object('id', 'lancee', 'threshold', 3, 'value', c.longest_streak,
        'achieved_at', (select public.midi_a_paris(min(debut + 2)) from series where longueur >= 3)),
      jsonb_build_object('id', 'regulier', 'threshold', 7, 'value', c.active_days,
        'achieved_at', (select public.midi_a_paris(jour) from rang_jours where n = 7)),
      jsonb_build_object('id', 'fidele', 'threshold', 30, 'value', c.active_days,
        'achieved_at', (select public.midi_a_paris(jour) from rang_jours where n = 30))
    )
  )
  into res
  from chiffres c;

  return res;
end;
$$;
revoke all on function public.mes_statistiques() from public, anon;
grant execute on function public.mes_statistiques() to authenticated;

-- ---------- 4. Suppression du compte ----------
-- Supprime le compte de la personne connectée, et lui seul, après confirmation par son adresse
-- e-mail (saisie en toutes lettres dans le site). Tout ce qui lui est rattaché part avec lui
-- (« on delete cascade ») : profil, projets, consommation, performances des clips.
-- La photo de profil doit être retirée avant (le site s'en charge) : Storage n'accepte pas qu'on
-- efface ses fichiers depuis SQL.
create or replace function public.supprimer_mon_compte(confirmation text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  adresse text;
begin
  if uid is null then
    raise exception 'auth';
  end if;
  select email into adresse from auth.users where id = uid;
  if adresse is null or lower(btrim(coalesce(confirmation, ''))) <> lower(adresse) then
    raise exception 'confirmation';
  end if;
  if exists (select 1 from storage.objects where bucket_id = 'avatars' and name like uid::text || '/%') then
    raise exception 'photo-a-retirer';
  end if;
  delete from auth.users where id = uid;
end;
$$;
revoke all on function public.supprimer_mon_compte(text) from public, anon;
grant execute on function public.supprimer_mon_compte(text) to authenticated;

-- ---------- Vérification ----------
-- Doit afficher 6 colonnes nouvelles dans profiles et le dossier « avatars » privé (public = false).
select column_name from information_schema.columns
where table_schema = 'public' and table_name = 'profiles'
  and column_name in ('username', 'display_name', 'bio', 'accent', 'avatar_updated_at', 'profile_updated_at')
order by column_name;
select id, public, file_size_limit from storage.buckets where id = 'avatars';
