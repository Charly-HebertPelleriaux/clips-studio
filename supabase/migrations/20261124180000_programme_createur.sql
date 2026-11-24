-- 24 novembre 2026 : paiements Stripe (abonnements Pro et Ultra) et programme créateur (codes,
-- réduction, commissions, versements par Stripe Connect).
-- À coller dans Supabase > SQL Editor, puis « Run ». Le script peut être relancé sans danger.
-- PRÉREQUIS : migrations des offres (15/11) et du profil (17/11).
-- Ensuite : secrets Stripe, déploiement des fonctions billing, creator et stripe-webhook (voir le doc
-- clipia-34-programme-createur.md). Sans ces étapes, le site marche exactement comme avant.
--
-- Principes de sécurité :
--   - AUCUNE table de ce script n'est lisible ni modifiable depuis le site : RLS activé sans aucune
--     règle, et droits SQL retirés. Tout passe par des fonctions qui vérifient le compte connecté
--     (auth.uid()) et ne renvoient que ses propres données, ou par les fonctions serveur (clé secrète) ;
--   - un montant ne vient JAMAIS du navigateur : prix lus dans « plans », réduction et commission lues
--     dans « program_settings » et figées sur la commande, montants encaissés lus chez Stripe ;
--   - chaque événement Stripe n'est traité qu'une fois (table stripe_events, dans la même transaction
--     que ses effets) : un webhook répété ne crée jamais de double commission ;
--   - les conditions (taux, durée) sont FIGÉES sur la commande puis sur le client apporté : un
--     changement de réglage ne modifie jamais rétroactivement une commission ;
--   - les opérations financières et administratives sont écrites dans program_audit, qui ne peut être
--     ni modifié ni effacé ;
--   - un signal suspect met la commission « à vérifier » : aucune sanction automatique.

-- ---------- 0. Prérequis ----------
do $$
begin
  if not exists (select 1 from public.plans where id = 'ultra')
     or not exists (
       select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'profiles' and column_name = 'username'
     ) then
    raise exception 'Lancez d''abord les migrations des offres (15/11) et du profil (17/11), puis relancez ce script.';
  end if;
end $$;

-- ---------- 1. Réglages du programme (une seule ligne, modifiable par l'administration) ----------
create table if not exists public.program_settings (
  id integer primary key default 1 check (id = 1),
  -- Réduction accordée au nouveau client (500 = 5 %), pendant discount_months mois.
  discount_bps integer not null default 500 check (discount_bps between 0 and 5000),
  discount_months integer not null default 12 check (discount_months between 1 and 36),
  -- Commission du créateur (1500 = 15 %) sur le montant HT encaissé, pendant commission_months mois.
  commission_bps integer not null default 1500 check (commission_bps between 0 and 5000),
  commission_months integer not null default 12 check (commission_months between 1 and 60),
  -- Période de sécurité avant qu'une commission soit validée (remboursements, contestations).
  hold_days integer not null default 30 check (hold_days between 0 and 180),
  -- Seuil minimal d'un versement, en centimes.
  payout_min_cents integer not null default 5000 check (payout_min_cents between 100 and 1000000),
  -- Offres dont l'achat donne droit à la réduction et à la commission.
  eligible_plans text[] not null default array['pro', 'ultra'],
  -- Nouveaux codes et nouvelles attributions acceptés.
  program_open boolean not null default true,
  -- Codes créés « en attente de validation » par l'administration (sinon actifs tout de suite).
  codes_need_approval boolean not null default false,
  -- Chaque demande de versement attend l'accord de l'administration (sinon automatique, sauf alerte).
  payouts_need_review boolean not null default false,
  terms_version text not null default '2026-11-24',
  -- Sel des empreintes d'adresses IP (jamais renvoyé au site).
  ip_salt text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
insert into public.program_settings (id) values (1) on conflict (id) do nothing;

-- ---------- 2. Administrateurs (ajoutés uniquement depuis le SQL Editor) ----------
create table if not exists public.program_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);

-- ---------- 3. Paiements (Stripe) ----------
-- Les lignes financières gardent leur historique même si le compte est supprimé (obligation de
-- conservation comptable) : le lien vers le compte devient simplement vide.
create table if not exists public.billing_customers (
  user_id uuid primary key references auth.users (id) on delete cascade,
  stripe_customer_id text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.billing_subscriptions (
  stripe_subscription_id text primary key,
  user_id uuid references auth.users (id) on delete set null,
  stripe_customer_id text not null,
  plan text not null,
  billing_interval text not null check (billing_interval in ('month', 'year')),
  status text not null,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists billing_subscriptions_user on public.billing_subscriptions (user_id);

-- Commande : préparée par le serveur AVANT le paiement, avec le créateur et les conditions figées.
create table if not exists public.billing_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  plan text not null,
  billing_interval text not null check (billing_interval in ('month', 'year')),
  price_cents integer not null check (price_cents >= 0),
  code_id uuid,
  creator_id uuid,
  discount_bps integer not null default 0,
  discount_months integer not null default 0,
  commission_bps integer not null default 0,
  commission_months integer not null default 0,
  eligible_plans text[] not null default '{}',
  ip_hash text,
  stripe_session_id text unique,
  stripe_customer_id text,
  stripe_subscription_id text,
  status text not null default 'created' check (status in ('created', 'open', 'completed', 'expired')),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists billing_orders_user on public.billing_orders (user_id, created_at desc);

-- Factures payées (montants lus chez Stripe) : base des commissions et de la détection des doublons.
create table if not exists public.billing_payments (
  stripe_invoice_id text primary key,
  user_id uuid references auth.users (id) on delete set null,
  stripe_customer_id text,
  stripe_subscription_id text,
  stripe_charge_id text unique,
  plan text,
  billing_interval text,
  billing_reason text,
  currency text not null default 'eur',
  amount_paid_cents integer not null check (amount_paid_cents >= 0),
  tax_cents integer not null default 0 check (tax_cents >= 0),
  base_ht_cents integer not null check (base_ht_cents >= 0),
  refunded_cents integer not null default 0 check (refunded_cents >= 0),
  disputed_cents integer not null default 0 check (disputed_cents >= 0),
  card_fingerprint text,
  paid_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists billing_payments_user on public.billing_payments (user_id);
create index if not exists billing_payments_card on public.billing_payments (card_fingerprint) where card_fingerprint is not null;

-- ---------- 4. Créateurs, codes, clients apportés ----------
create table if not exists public.creator_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users (id) on delete set null,
  terms_version text not null,
  terms_accepted_at timestamptz not null default now(),
  payouts_suspended boolean not null default false,
  suspension_reason text,
  -- Compte Stripe Connect (identité, coordonnées bancaires et versements gérés par Stripe).
  stripe_account_id text unique,
  payouts_enabled boolean not null default false,
  details_submitted boolean not null default false,
  requirements_due text[] not null default '{}',
  account_updated_at timestamptz,
  ip_hash text,
  created_at timestamptz not null default now()
);

create table if not exists public.creator_codes (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null unique references public.creator_accounts (id),
  -- Code normalisé : majuscules et chiffres seulement (« Léa-Clips » → « LEACLIPS »).
  code text not null unique check (code ~ '^[A-Z0-9]{4,16}$'),
  status text not null check (status in ('active', 'pending_review', 'paused_plan', 'disabled')),
  status_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Codes réservés ajoutés par l'administration (en plus de la liste fixe de programme_code_refus).
create table if not exists public.creator_reserved_codes (
  code text primary key check (code ~ '^[A-Z0-9]{2,16}$'),
  reason text,
  added_at timestamptz not null default now()
);

-- Client apporté : UN seul créateur par client, pour toujours (jamais écrasé).
create table if not exists public.creator_referrals (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references auth.users (id) on delete set null,
  creator_id uuid not null references public.creator_accounts (id),
  code_id uuid not null references public.creator_codes (id),
  order_id uuid references public.billing_orders (id),
  status text not null default 'active' check (status in ('active', 'void')),
  void_reason text,
  discount_bps integer not null,
  commission_bps integer not null,
  commission_months integer not null,
  eligible_plans text[] not null,
  acquired_at timestamptz not null,
  commission_until timestamptz not null,
  created_at timestamptz not null default now()
);
create unique index if not exists creator_referrals_client_unique on public.creator_referrals (customer_id) where customer_id is not null;
create index if not exists creator_referrals_creator on public.creator_referrals (creator_id, created_at desc);

-- ---------- 5. Versements et commissions (grand livre) ----------
create table if not exists public.creator_payouts (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.creator_accounts (id),
  amount_cents integer not null,
  currency text not null default 'eur',
  status text not null check (status in ('requested', 'processing', 'paid', 'failed', 'cancelled', 'reversed')),
  stripe_account_id text,
  stripe_transfer_id text unique,
  failure_reason text,
  note text,
  requested_at timestamptz not null default now(),
  processed_at timestamptz,
  reviewed_by uuid
);
create index if not exists creator_payouts_creator on public.creator_payouts (creator_id, requested_at desc);
-- Un seul versement en cours par créateur.
create unique index if not exists creator_payouts_un_en_cours on public.creator_payouts (creator_id)
  where status in ('requested', 'processing');

create table if not exists public.creator_commissions (
  id bigint generated always as identity primary key,
  creator_id uuid not null references public.creator_accounts (id),
  referral_id uuid references public.creator_referrals (id),
  -- sale : vente encaissée ; clawback : régularisation (remboursement après versement) ;
  -- adjustment : correction manuelle de l'administration (tracée).
  kind text not null check (kind in ('sale', 'clawback', 'adjustment')),
  parent_id bigint references public.creator_commissions (id),
  stripe_invoice_id text,
  plan text,
  billing_interval text,
  paid_cents integer not null default 0,
  base_ht_cents integer not null default 0,
  rate_bps integer not null default 0,
  amount_cents integer not null,
  status text not null check (status in ('pending', 'validated', 'available', 'paid', 'cancelled')),
  review text check (review in ('required', 'approved', 'rejected')),
  review_reason text,
  cancel_reason text,
  available_at timestamptz not null default now(),
  payout_id uuid references public.creator_payouts (id),
  created_at timestamptz not null default now(),
  validated_at timestamptz,
  paid_at timestamptz,
  cancelled_at timestamptz,
  updated_at timestamptz not null default now(),
  note text
);
-- Une facture ne donne qu'UNE commission de vente, quel que soit le nombre d'événements reçus.
create unique index if not exists creator_commissions_facture on public.creator_commissions (stripe_invoice_id) where kind = 'sale';
create index if not exists creator_commissions_creator on public.creator_commissions (creator_id, status);
create index if not exists creator_commissions_payout on public.creator_commissions (payout_id) where payout_id is not null;

-- ---------- 6. Alertes, tentatives, événements Stripe, journal d'audit ----------
create table if not exists public.creator_flags (
  id bigint generated always as identity primary key,
  creator_id uuid references public.creator_accounts (id),
  referral_id uuid references public.creator_referrals (id),
  commission_id bigint references public.creator_commissions (id),
  kind text not null,
  severity text not null check (severity in ('info', 'warning', 'high')),
  details jsonb not null default '{}'::jsonb,
  status text not null default 'open' check (status in ('open', 'dismissed', 'confirmed')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid,
  resolution_note text
);
create index if not exists creator_flags_ouvertes on public.creator_flags (creator_id) where status = 'open';

create table if not exists public.program_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  kind text not null,
  at timestamptz not null default now()
);
create index if not exists program_attempts_compte on public.program_attempts (user_id, kind, at desc);

create table if not exists public.stripe_events (
  id text primary key,
  type text not null,
  livemode boolean not null default false,
  received_at timestamptz not null default now(),
  result text
);

create table if not exists public.program_audit (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid,
  actor_kind text not null check (actor_kind in ('user', 'admin', 'system', 'stripe')),
  action text not null,
  creator_id uuid,
  target text,
  details jsonb not null default '{}'::jsonb
);
create index if not exists program_audit_recent on public.program_audit (at desc);

-- Journal d'audit et grand livre : ni modification de l'audit, ni suppression (même par erreur).
create or replace function public.programme_interdire_modif()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'Journal financier : modification ou suppression interdite (%).', tg_table_name;
end;
$$;
drop trigger if exists program_audit_fige on public.program_audit;
create trigger program_audit_fige before update or delete on public.program_audit
  for each row execute function public.programme_interdire_modif();
drop trigger if exists program_audit_fige_vider on public.program_audit;
create trigger program_audit_fige_vider before truncate on public.program_audit
  for each statement execute function public.programme_interdire_modif();
drop trigger if exists creator_commissions_pas_de_suppression on public.creator_commissions;
create trigger creator_commissions_pas_de_suppression before delete on public.creator_commissions
  for each row execute function public.programme_interdire_modif();
drop trigger if exists creator_payouts_pas_de_suppression on public.creator_payouts;
create trigger creator_payouts_pas_de_suppression before delete on public.creator_payouts
  for each row execute function public.programme_interdire_modif();

-- ---------- 7. Accès : aucun accès direct depuis le site ----------
do $$
declare
  t text;
begin
  foreach t in array array[
    'program_settings', 'program_admins', 'billing_customers', 'billing_subscriptions', 'billing_orders',
    'billing_payments', 'creator_accounts', 'creator_codes', 'creator_reserved_codes', 'creator_referrals',
    'creator_payouts', 'creator_commissions', 'creator_flags', 'program_attempts', 'stripe_events', 'program_audit'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- ---------- 8. Outils internes ----------
create or replace function public.programme_audit(
  p_actor uuid, p_kind text, p_action text, p_creator uuid, p_target text, p_details jsonb
) returns void language sql security definer set search_path = '' as $$
  insert into public.program_audit (actor, actor_kind, action, creator_id, target, details)
  values (p_actor, p_kind, p_action, p_creator, p_target, coalesce(p_details, '{}'::jsonb));
$$;

create or replace function public.programme_est_admin(p_uid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_uid is not null and exists (select 1 from public.program_admins a where a.user_id = p_uid);
$$;

-- Abonnement Ultra (ou compte développeur, qui a les droits Ultra pour les tests).
create or replace function public.programme_eligible(p_uid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select pr.plan = 'ultra' or pr.developer from public.profiles pr where pr.id = p_uid), false);
$$;

-- « Léa-Clips 2 » → « LEACLIPS2 » (accents retirés, majuscules, seulement lettres et chiffres).
create or replace function public.programme_normaliser_code(p text)
returns text language sql immutable set search_path = '' as $$
  select regexp_replace(
    upper(translate(coalesce(p, ''),
      'àâäáãåçéèêëíìîïñóòôöõúùûüýÿÀÂÄÁÃÅÇÉÈÊËÍÌÎÏÑÓÒÔÖÕÚÙÛÜÝŸ',
      'aaaaaaceeeeiiiinooooouuuuyyAAAAAACEEEEIIIINOOOOOUUUUYY')),
    '[^A-Z0-9]', '', 'g');
$$;

-- Raison du refus d'un code normalisé (null : code acceptable).
-- « invalide » : 4 à 16 caractères, au moins une lettre ;
-- « reserve » : nom du site, rôle officiel, mot de promotion générique ou code réservé par l'administration.
create or replace function public.programme_code_refus(p_code text)
returns text language plpgsql stable security definer set search_path = '' as $$
begin
  if p_code is null or p_code !~ '^[A-Z0-9]{4,16}$' or p_code !~ '[A-Z]' then
    return 'invalide';
  end if;
  if p_code ~ '(CLIPSSTUDIO|CLIPIA|ADMIN|SUPPORT|OFFICIEL|OFFICIAL|MODERAT|STRIPE)'
     or p_code ~ '^(CLIPS|STAFF|TEAM|EQUIPE|PROMO|REDUC|SOLDE|FREE|GRATUIT|DISCOUNT|COUPON|CODE|TEST|BONUS|OFFRE|OFFER)'
     or p_code = any (array['BIENVENUE', 'WELCOME', 'BLACKFRIDAY', 'CYBERMONDAY', 'NOEL', 'XMAS', 'NULL', 'UNDEFINED',
                            'PRO', 'ULTRA', 'PREMIUM', 'VIP', 'SALE', 'GRATUIT', 'ANONYME', 'ANONYMOUS', 'ROOT', 'SYSTEM'])
     or exists (select 1 from public.creator_reserved_codes r where r.code = p_code) then
    return 'reserve';
  end if;
  return null;
end;
$$;

-- Adresse e-mail comparable : minuscules, sans « +étiquette », sans points pour Gmail.
create or replace function public.programme_email_norm(p text)
returns text language plpgsql immutable set search_path = '' as $$
declare
  v text := lower(btrim(coalesce(p, '')));
  local text := split_part(v, '@', 1);
  dom text := split_part(v, '@', 2);
begin
  local := split_part(local, '+', 1);
  if dom in ('gmail.com', 'googlemail.com') then
    local := replace(local, '.', '');
    dom := 'gmail.com';
  end if;
  return local || '@' || dom;
end;
$$;

-- Empreinte de l'adresse IP de la demande (salée, jamais l'adresse elle-même) ; null hors site.
create or replace function public.programme_ip_hash(p_ip text default null)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  ip text := p_ip;
begin
  if ip is null then
    begin
      ip := split_part(current_setting('request.headers', true)::json ->> 'x-forwarded-for', ',', 1);
    exception when others then
      ip := null;
    end;
  end if;
  ip := nullif(btrim(coalesce(ip, '')), '');
  if ip is null then
    return null;
  end if;
  return encode(sha256(convert_to((select s.ip_salt from public.program_settings s where s.id = 1) || ip, 'UTF8')), 'hex');
end;
$$;

-- Limite de tentatives (par compte, sur 1 h et sur 24 h). Renvoie false si la limite est atteinte.
create or replace function public.programme_tentative(p_uid uuid, p_kind text, p_hour integer, p_day integer)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if random() < 0.02 then
    delete from public.program_attempts where at < now() - interval '2 days';
  end if;
  if (select count(*) from public.program_attempts a
      where a.user_id = p_uid and a.kind = p_kind and a.at > now() - interval '1 hour') >= p_hour
     or (select count(*) from public.program_attempts a
         where a.user_id = p_uid and a.kind = p_kind and a.at > now() - interval '24 hours') >= p_day then
    return false;
  end if;
  insert into public.program_attempts (user_id, kind) values (p_uid, p_kind);
  return true;
end;
$$;

-- Le compte a-t-il déjà été client (paiement ou abonnement) ?
create or replace function public.programme_deja_client(p_uid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.billing_payments p where p.user_id = p_uid and p.amount_paid_cents > 0)
      or exists (select 1 from public.billing_subscriptions s where s.user_id = p_uid);
$$;

-- Vérifie qu'un code peut être utilisé par ce compte pour cette offre.
-- Renvoie {ok, error, code, code_id, creator_id}. Erreurs : programme-ferme, offre-non-eligible,
-- code-invalide, code-inactif, auto-parrainage, deja-attribue, deja-client.
create or replace function public.programme_verifier_code(p_uid uuid, p_code text, p_plan text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  s public.program_settings;
  v text := public.programme_normaliser_code(p_code);
  c record;
begin
  select * into s from public.program_settings where id = 1;
  if not s.program_open then
    return jsonb_build_object('ok', false, 'error', 'programme-ferme');
  end if;
  if not (p_plan = any (s.eligible_plans)) then
    return jsonb_build_object('ok', false, 'error', 'offre-non-eligible', 'code', v);
  end if;
  select cc.id, cc.status, cc.creator_id, ca.user_id as owner, ca.payouts_suspended
    into c
    from public.creator_codes cc join public.creator_accounts ca on ca.id = cc.creator_id
   where cc.code = v;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'code-invalide', 'code', v);
  end if;
  -- Créateur qui n'est plus Ultra : code inactif pour les nouvelles acquisitions (double contrôle).
  if c.status <> 'active' or c.owner is null or not public.programme_eligible(c.owner) then
    return jsonb_build_object('ok', false, 'error', 'code-inactif', 'code', v);
  end if;
  if c.owner = p_uid
     or public.programme_email_norm((select u.email from auth.users u where u.id = c.owner))
        = public.programme_email_norm((select u.email from auth.users u where u.id = p_uid)) then
    return jsonb_build_object('ok', false, 'error', 'auto-parrainage', 'code', v);
  end if;
  if exists (select 1 from public.creator_referrals r where r.customer_id = p_uid) then
    return jsonb_build_object('ok', false, 'error', 'deja-attribue', 'code', v);
  end if;
  if public.programme_deja_client(p_uid) then
    return jsonb_build_object('ok', false, 'error', 'deja-client', 'code', v);
  end if;
  return jsonb_build_object('ok', true, 'code', v, 'code_id', c.id, 'creator_id', c.creator_id);
end;
$$;

-- Fait mûrir les commissions : fin de la période de sécurité → validée ; compte de versement vérifié
-- → disponible. Appelée à chaque consultation (pas besoin de tâche planifiée).
create or replace function public.programme_maturer(p_creator uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.creator_commissions c
     set status = 'validated', validated_at = now(), updated_at = now()
   where c.status = 'pending' and c.kind = 'sale' and c.available_at <= now()
     and (c.review is null or c.review = 'approved')
     and (p_creator is null or c.creator_id = p_creator);
  update public.creator_commissions c
     set status = 'available', updated_at = now()
    from public.creator_accounts a
   where a.id = c.creator_id and c.status = 'validated' and a.payouts_enabled
     and (p_creator is null or c.creator_id = p_creator);
end;
$$;

-- Recalcule la commission d'une facture après remboursement ou contestation.
-- Pas encore versée : montant recalculé (annulée s'il ne reste rien). Déjà versée : une ligne de
-- régularisation (négative) est ajoutée, déduite des prochains versements.
create or replace function public.programme_recalculer(p_invoice text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.billing_payments;
  c public.creator_commissions;
  net bigint;
  due integer;
  deja integer;
  verse boolean;
  motif text;
begin
  select * into p from public.billing_payments where stripe_invoice_id = p_invoice;
  if not found then
    return;
  end if;
  select * into c from public.creator_commissions where stripe_invoice_id = p_invoice and kind = 'sale' for update;
  if not found then
    return;
  end if;
  net := greatest(p.amount_paid_cents - p.refunded_cents - p.disputed_cents, 0);
  due := case when c.paid_cents > 0 then ((c.base_ht_cents::bigint * net / c.paid_cents) * c.rate_bps / 10000)::integer else 0 end;
  motif := case when p.disputed_cents > 0 then 'litige' else 'remboursement' end;
  verse := c.status = 'paid' or (c.payout_id is not null and exists (
    select 1 from public.creator_payouts po where po.id = c.payout_id and po.status in ('processing', 'paid')));

  if not verse then
    if due = 0 and c.status <> 'cancelled' then
      update public.creator_commissions
         set amount_cents = 0, status = 'cancelled', cancel_reason = motif, cancelled_at = now(), updated_at = now(), payout_id = null
       where id = c.id;
    elsif due > 0 and c.status = 'cancelled' and c.cancel_reason in ('remboursement', 'litige') then
      -- Contestation gagnée : la commission reprend son cours (nouvelle période de sécurité).
      update public.creator_commissions
         set amount_cents = due, status = 'pending', cancel_reason = null, cancelled_at = null, updated_at = now()
       where id = c.id;
    elsif due <> c.amount_cents and c.status <> 'cancelled' then
      update public.creator_commissions set amount_cents = due, updated_at = now() where id = c.id;
    else
      return;
    end if;
  else
    deja := c.amount_cents + coalesce((
      select sum(x.amount_cents) from public.creator_commissions x where x.parent_id = c.id and x.kind = 'clawback'), 0);
    if due = deja then
      return;
    end if;
    insert into public.creator_commissions (creator_id, referral_id, kind, parent_id, plan, billing_interval, rate_bps, amount_cents, status, note)
    values (c.creator_id, c.referral_id, 'clawback', c.id, c.plan, c.billing_interval, c.rate_bps, due - deja, 'available',
            case when due < deja then 'Régularisation : ' || motif || ' après versement' else 'Régularisation : litige gagné' end);
  end if;
  perform public.programme_audit(null, 'stripe', 'commission-recalculee', c.creator_id, p_invoice,
    jsonb_build_object('commission', c.id, 'avant', c.amount_cents, 'du', due, 'deja_versee', verse,
                       'rembourse', p.refunded_cents, 'conteste', p.disputed_cents));
end;
$$;

-- ---------- 9. Offre du compte suivie automatiquement (code mis en pause si Ultra se termine) ----------
create or replace function public.programme_suivre_offre()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ok boolean := new.plan = 'ultra' or new.developer;
  c record;
begin
  select cc.id, cc.status into c
    from public.creator_codes cc join public.creator_accounts ca on ca.id = cc.creator_id
   where ca.user_id = new.id;
  if not found then
    return new;
  end if;
  if not ok and c.status = 'active' then
    update public.creator_codes set status = 'paused_plan', status_reason = 'Abonnement Ultra terminé', updated_at = now() where id = c.id;
    perform public.programme_audit(null, 'system', 'code-pause-offre', (select creator_id from public.creator_codes where id = c.id), c.id::text,
      jsonb_build_object('offre', new.plan));
  elsif ok and c.status = 'paused_plan' then
    update public.creator_codes set status = 'active', status_reason = null, updated_at = now() where id = c.id;
    perform public.programme_audit(null, 'system', 'code-repris-offre', (select creator_id from public.creator_codes where id = c.id), c.id::text,
      jsonb_build_object('offre', new.plan));
  end if;
  return new;
end;
$$;
drop trigger if exists programme_suivre_offre on public.profiles;
create trigger programme_suivre_offre after update of plan, developer on public.profiles
  for each row when (old.plan is distinct from new.plan or old.developer is distinct from new.developer)
  execute function public.programme_suivre_offre();

-- ---------- 10. Fonctions du site (compte connecté) ----------
-- Conditions publiques du programme (page Offres, page créateur).
create or replace function public.programme_conditions()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'discount_bps', s.discount_bps, 'discount_months', s.discount_months,
    'commission_bps', s.commission_bps, 'commission_months', s.commission_months,
    'hold_days', s.hold_days, 'payout_min_cents', s.payout_min_cents,
    'eligible_plans', to_jsonb(s.eligible_plans), 'program_open', s.program_open,
    'terms_version', s.terms_version)
  from public.program_settings s where s.id = 1;
$$;

-- Disponibilité d'un code : libre, pris, reserve, invalide (ou trop-de-tentatives).
create or replace function public.code_createur_disponible(p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v text := public.programme_normaliser_code(p_code);
  refus text;
begin
  if uid is null then
    raise exception 'auth';
  end if;
  if not public.programme_tentative(uid, 'check', 60, 300) then
    return jsonb_build_object('state', 'trop-de-tentatives', 'code', v);
  end if;
  refus := public.programme_code_refus(v);
  if refus is not null then
    return jsonb_build_object('state', refus, 'code', v);
  end if;
  if exists (select 1 from public.creator_codes where code = v) then
    return jsonb_build_object('state', 'pris', 'code', v);
  end if;
  return jsonb_build_object('state', 'libre', 'code', v);
end;
$$;

-- Création du code (abonnés Ultra seulement, un code par compte, conditions acceptées).
-- Renvoie {ok, code, status} ou {ok:false, error}. Erreurs : non-eligible, programme-ferme,
-- conditions, deja-un-code, trop-de-tentatives, invalide, reserve, pris.
create or replace function public.creer_code_createur(p_code text, p_terms_version text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  s public.program_settings;
  v text := public.programme_normaliser_code(p_code);
  refus text;
  acc uuid;
  st text;
begin
  if uid is null then
    raise exception 'auth';
  end if;
  select * into s from public.program_settings where id = 1;
  if not public.programme_eligible(uid) then
    return jsonb_build_object('ok', false, 'error', 'non-eligible');
  end if;
  if not s.program_open then
    return jsonb_build_object('ok', false, 'error', 'programme-ferme');
  end if;
  if p_terms_version is distinct from s.terms_version then
    return jsonb_build_object('ok', false, 'error', 'conditions');
  end if;
  if exists (select 1 from public.creator_codes cc join public.creator_accounts ca on ca.id = cc.creator_id where ca.user_id = uid) then
    return jsonb_build_object('ok', false, 'error', 'deja-un-code');
  end if;
  if not public.programme_tentative(uid, 'create', 10, 20) then
    return jsonb_build_object('ok', false, 'error', 'trop-de-tentatives');
  end if;
  refus := public.programme_code_refus(v);
  if refus is not null then
    return jsonb_build_object('ok', false, 'error', refus);
  end if;
  if exists (select 1 from public.creator_codes where code = v) then
    return jsonb_build_object('ok', false, 'error', 'pris');
  end if;

  insert into public.creator_accounts (user_id, terms_version, ip_hash)
  values (uid, s.terms_version, public.programme_ip_hash())
  on conflict (user_id) do update set terms_version = excluded.terms_version, terms_accepted_at = now(),
    ip_hash = coalesce(excluded.ip_hash, public.creator_accounts.ip_hash)
  returning id into acc;
  st := case when s.codes_need_approval then 'pending_review' else 'active' end;
  begin
    insert into public.creator_codes (creator_id, code, status) values (acc, v, st);
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'pris');
  end;
  perform public.programme_audit(uid, 'user', 'code-cree', acc, v, jsonb_build_object('statut', st, 'conditions', s.terms_version));
  return jsonb_build_object('ok', true, 'code', v, 'status', st);
end;
$$;

-- Aperçu de la réduction avant paiement (le serveur refait tout au moment du paiement).
create or replace function public.apercu_code_createur(p_code text, p_plan text, p_interval text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  s public.program_settings;
  r jsonb;
  price integer;
  remise integer;
begin
  if uid is null then
    raise exception 'auth';
  end if;
  if p_interval not in ('month', 'year') then
    return jsonb_build_object('ok', false, 'error', 'offre-non-eligible');
  end if;
  if not public.programme_tentative(uid, 'lookup', 20, 60) then
    return jsonb_build_object('ok', false, 'error', 'trop-de-tentatives');
  end if;
  select case when p_interval = 'year' then p.price_year_cents else p.price_month_cents end into price
    from public.plans p where p.id = p_plan;
  if price is null or price <= 0 then
    return jsonb_build_object('ok', false, 'error', 'offre-non-eligible');
  end if;
  r := public.programme_verifier_code(uid, p_code, p_plan);
  if not (r ->> 'ok')::boolean then
    return r - 'code_id' - 'creator_id';
  end if;
  select * into s from public.program_settings where id = 1;
  remise := round(price * s.discount_bps / 10000.0)::integer;
  return jsonb_build_object('ok', true, 'code', r ->> 'code', 'discount_bps', s.discount_bps, 'discount_months', s.discount_months,
    'price_cents', price, 'discounted_cents', price - remise);
end;
$$;

-- Tableau de bord du créateur connecté : seulement SES chiffres, sans aucune donnée des clients.
create or replace function public.mon_programme_createur()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  a public.creator_accounts;
  c public.creator_codes;
  s public.program_settings;
  dispo integer;
  en_cours boolean;
  bloque text;
begin
  if uid is null then
    raise exception 'auth';
  end if;
  select * into s from public.program_settings where id = 1;
  select * into a from public.creator_accounts where user_id = uid;
  if not found then
    return jsonb_build_object('eligible', public.programme_eligible(uid), 'conditions', public.programme_conditions(), 'creator', null);
  end if;
  perform public.programme_maturer(a.id);
  select * into c from public.creator_codes where creator_id = a.id;
  select coalesce(sum(amount_cents), 0) into dispo from public.creator_commissions
   where creator_id = a.id and status = 'available' and payout_id is null;
  en_cours := exists (select 1 from public.creator_payouts where creator_id = a.id and status in ('requested', 'processing'));
  bloque := case
    when a.payouts_suspended then 'suspendu'
    when not a.payouts_enabled then 'compte-non-verifie'
    when en_cours then 'versement-en-cours'
    when dispo < s.payout_min_cents then 'seuil'
    else null end;
  return jsonb_build_object(
    'eligible', public.programme_eligible(uid),
    'conditions', public.programme_conditions(),
    'creator', jsonb_build_object(
      'code', c.code, 'code_status', c.status, 'terms_version', a.terms_version,
      'payouts_suspended', a.payouts_suspended,
      'payout_account', jsonb_build_object('connected', a.stripe_account_id is not null, 'payouts_enabled', a.payouts_enabled,
                                           'details_submitted', a.details_submitted, 'requirements_due', cardinality(a.requirements_due)),
      'customers', (select count(*) from public.creator_referrals where creator_id = a.id and status = 'active'),
      'sales', (select count(*) from public.creator_commissions where creator_id = a.id and kind = 'sale' and status <> 'cancelled'),
      'totals', jsonb_build_object(
        'earned', (select coalesce(sum(amount_cents), 0) from public.creator_commissions where creator_id = a.id and status <> 'cancelled'),
        'pending', (select coalesce(sum(amount_cents), 0) from public.creator_commissions where creator_id = a.id and status = 'pending'),
        'validated', (select coalesce(sum(amount_cents), 0) from public.creator_commissions where creator_id = a.id and status = 'validated'),
        'available', dispo,
        'paid', (select coalesce(sum(amount_cents), 0) from public.creator_payouts where creator_id = a.id and status = 'paid')),
      'can_request_payout', bloque is null,
      'payout_blocker', bloque,
      'commissions', coalesce((select jsonb_agg(x order by x.created_at desc) from (
        select cm.created_at, cm.kind, cm.plan, cm.billing_interval, cm.base_ht_cents, cm.amount_cents,
               case when cm.review = 'required' then 'review' else cm.status end as status, cm.available_at
          from public.creator_commissions cm where cm.creator_id = a.id
         order by cm.created_at desc limit 50) x), '[]'::jsonb),
      'payouts', coalesce((select jsonb_agg(y order by y.requested_at desc) from (
        select po.requested_at, po.processed_at, po.amount_cents, po.status
          from public.creator_payouts po where po.creator_id = a.id
         order by po.requested_at desc limit 50) y), '[]'::jsonb)));
end;
$$;

-- Lien d'administration affiché dans le menu.
create or replace function public.suis_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.programme_est_admin((select auth.uid()));
$$;

-- ---------- 11. Fonctions des fonctions serveur (clé secrète uniquement) ----------
-- Prépare la commande AVANT le paiement : offre, prix, code vérifiés ici, conditions figées.
-- Erreurs : offre-inconnue, deja-abonne, trop-de-tentatives, et celles de programme_verifier_code.
create or replace function public.billing_preparer_commande(p_uid uuid, p_plan text, p_interval text, p_code text, p_ip text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s public.program_settings;
  price integer;
  pname text;
  r jsonb := null;
  o uuid;
begin
  if p_interval not in ('month', 'year') or p_plan not in ('pro', 'ultra') then
    return jsonb_build_object('ok', false, 'error', 'offre-inconnue');
  end if;
  select case when p_interval = 'year' then p.price_year_cents else p.price_month_cents end, p.name into price, pname
    from public.plans p where p.id = p_plan;
  if price is null or price <= 0 then
    return jsonb_build_object('ok', false, 'error', 'offre-inconnue');
  end if;
  if exists (select 1 from public.billing_subscriptions b
             where b.user_id = p_uid and b.status in ('active', 'trialing', 'past_due', 'incomplete', 'unpaid')) then
    return jsonb_build_object('ok', false, 'error', 'deja-abonne');
  end if;
  select * into s from public.program_settings where id = 1;
  if nullif(btrim(coalesce(p_code, '')), '') is not null then
    if not public.programme_tentative(p_uid, 'checkout', 20, 60) then
      return jsonb_build_object('ok', false, 'error', 'trop-de-tentatives');
    end if;
    r := public.programme_verifier_code(p_uid, p_code, p_plan);
    if not (r ->> 'ok')::boolean then
      return r - 'code_id' - 'creator_id';
    end if;
  end if;
  insert into public.billing_orders (user_id, plan, billing_interval, price_cents, code_id, creator_id,
    discount_bps, discount_months, commission_bps, commission_months, eligible_plans, ip_hash)
  values (p_uid, p_plan, p_interval, price, (r ->> 'code_id')::uuid, (r ->> 'creator_id')::uuid,
    case when r is null then 0 else s.discount_bps end, case when r is null then 0 else s.discount_months end,
    case when r is null then 0 else s.commission_bps end, case when r is null then 0 else s.commission_months end,
    case when r is null then '{}'::text[] else s.eligible_plans end, public.programme_ip_hash(p_ip))
  returning id into o;
  if r is not null then
    perform public.programme_audit(p_uid, 'user', 'commande-avec-code', (r ->> 'creator_id')::uuid, o::text,
      jsonb_build_object('code', r ->> 'code', 'offre', p_plan, 'periode', p_interval, 'reduction_bps', s.discount_bps));
  end if;
  return jsonb_build_object('ok', true, 'order_id', o, 'plan', p_plan, 'plan_name', pname, 'interval', p_interval,
    'price_cents', price, 'code', r ->> 'code',
    'discount_bps', case when r is null then 0 else s.discount_bps end,
    'discount_months', case when r is null then 0 else s.discount_months end);
end;
$$;

create or replace function public.billing_commande_session(p_order uuid, p_session text, p_customer text)
returns void language sql security definer set search_path = '' as $$
  update public.billing_orders set stripe_session_id = p_session, stripe_customer_id = p_customer, status = 'open'
   where id = p_order and status = 'created';
$$;

create or replace function public.billing_client(p_uid uuid)
returns text language sql stable security definer set search_path = '' as $$
  select stripe_customer_id from public.billing_customers where user_id = p_uid;
$$;

create or replace function public.billing_enregistrer_client(p_uid uuid, p_customer text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v text;
begin
  insert into public.billing_customers (user_id, stripe_customer_id) values (p_uid, p_customer)
  on conflict (user_id) do nothing;
  select stripe_customer_id into v from public.billing_customers where user_id = p_uid;
  return v;
end;
$$;

-- Offre du compte selon ses abonnements Stripe (les comptes sans abonnement Stripe ne changent pas :
-- les offres activées à la main restent possibles).
create or replace function public.billing_synchroniser_offre(p_uid uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  best text;
begin
  if p_uid is null or not exists (select 1 from public.billing_subscriptions where user_id = p_uid) then
    return;
  end if;
  select b.plan into best from public.billing_subscriptions b
   where b.user_id = p_uid and b.status in ('active', 'trialing', 'past_due') and b.plan in ('pro', 'ultra')
   order by case b.plan when 'ultra' then 2 when 'pro' then 1 else 0 end desc limit 1;
  update public.profiles set plan = coalesce(best, 'free') where id = p_uid and plan is distinct from coalesce(best, 'free');
end;
$$;

-- Facture payée : paiement enregistré, client apporté (première fois), commission « en attente ».
create or replace function public.programme_facture_payee(d jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare
  s public.program_settings;
  uid uuid;
  inv text := d ->> 'invoice_id';
  v_paid integer := coalesce((d ->> 'amount_paid')::integer, 0);
  v_tax integer := least(greatest(coalesce((d ->> 'tax')::integer, 0), 0), coalesce((d ->> 'amount_paid')::integer, 0));
  v_paid_at timestamptz := coalesce(to_timestamp((d ->> 'paid_at')::double precision), now());
  fp text := nullif(d ->> 'card_fingerprint', '');
  ord public.billing_orders;
  ref public.creator_referrals;
  acc public.creator_accounts;
  hold boolean := false;
  cid bigint;
  v_base integer;
begin
  select * into s from public.program_settings where id = 1;
  uid := coalesce(nullif(d ->> 'user_id', '')::uuid, (select user_id from public.billing_customers where stripe_customer_id = d ->> 'customer'));
  v_base := v_paid - v_tax;
  insert into public.billing_payments (stripe_invoice_id, user_id, stripe_customer_id, stripe_subscription_id, stripe_charge_id,
    plan, billing_interval, billing_reason, currency, amount_paid_cents, tax_cents, base_ht_cents, refunded_cents, card_fingerprint, paid_at)
  values (inv, uid, d ->> 'customer', d ->> 'subscription', nullif(d ->> 'charge_id', ''), d ->> 'plan', d ->> 'interval',
    d ->> 'billing_reason', coalesce(d ->> 'currency', 'eur'), v_paid, v_tax, v_base, coalesce((d ->> 'amount_refunded')::integer, 0), fp, v_paid_at)
  on conflict (stripe_invoice_id) do update set refunded_cents = excluded.refunded_cents, updated_at = now();

  if uid is null or v_paid <= 0 then
    return 'paiement-enregistre';
  end if;

  select * into ref from public.creator_referrals where customer_id = uid;
  if not found then
    -- Première vente : seulement avec la commande préparée par le serveur pour CET abonnement.
    select * into ord from public.billing_orders o
     where o.id = nullif(d ->> 'order_id', '')::uuid and o.user_id = uid and o.creator_id is not null;
    if not found or coalesce(d ->> 'billing_reason', '') <> 'subscription_create'
       or exists (select 1 from public.billing_payments p
                  where p.user_id = uid and p.stripe_invoice_id <> inv and p.amount_paid_cents > 0 and p.paid_at < v_paid_at) then
      return 'paiement-enregistre';
    end if;
    select * into acc from public.creator_accounts where id = ord.creator_id;
    insert into public.creator_referrals (customer_id, creator_id, code_id, order_id, discount_bps, commission_bps,
      commission_months, eligible_plans, acquired_at, commission_until)
    values (uid, ord.creator_id, ord.code_id, ord.id, ord.discount_bps, ord.commission_bps, ord.commission_months,
      ord.eligible_plans, v_paid_at, v_paid_at + make_interval(months => ord.commission_months))
    on conflict do nothing
    returning * into ref;
    if ref.id is null then
      return 'paiement-enregistre';
    end if;
    perform public.programme_audit(uid, 'stripe', 'client-apporte', ref.creator_id, ref.id::text,
      jsonb_build_object('commande', ord.id, 'commission_bps', ord.commission_bps, 'jusqu_au', ref.commission_until));

    -- Signaux suspects : la commission attend une vérification (jamais de sanction automatique).
    if fp is not null and exists (select 1 from public.billing_payments p where p.card_fingerprint = fp and p.user_id = acc.user_id) then
      insert into public.creator_flags (creator_id, referral_id, kind, severity, details)
      values (ref.creator_id, ref.id, 'carte-du-createur', 'high', jsonb_build_object('facture', inv));
      hold := true;
    end if;
    if fp is not null and exists (select 1 from public.billing_payments p
                                  where p.card_fingerprint = fp and p.user_id is distinct from uid and p.user_id is distinct from acc.user_id
                                    and p.stripe_invoice_id <> inv) then
      insert into public.creator_flags (creator_id, referral_id, kind, severity, details)
      values (ref.creator_id, ref.id, 'carte-deja-cliente', 'high', jsonb_build_object('facture', inv));
      hold := true;
    end if;
    if ord.ip_hash is not null and ord.ip_hash = acc.ip_hash then
      insert into public.creator_flags (creator_id, referral_id, kind, severity, details)
      values (ref.creator_id, ref.id, 'meme-adresse-ip', 'warning', jsonb_build_object('facture', inv));
    end if;
    if (select count(*) from public.creator_referrals r where r.creator_id = ref.creator_id and r.created_at > now() - interval '24 hours') > 20 then
      insert into public.creator_flags (creator_id, referral_id, kind, severity, details)
      values (ref.creator_id, ref.id, 'afflux-inhabituel', 'warning', jsonb_build_object('par_24h', 20));
    end if;
  else
    -- Client déjà apporté : la vente suit les conditions figées à l'acquisition. Une alerte encore
    -- ouverte sur ce client garde les commissions à vérifier.
    hold := exists (select 1 from public.creator_flags f where f.referral_id = ref.id and f.status = 'open' and f.severity = 'high');
  end if;

  if ref.status <> 'active' or v_paid_at >= ref.commission_until or not (coalesce(d ->> 'plan', '') = any (ref.eligible_plans)) then
    return 'hors-programme';
  end if;
  insert into public.creator_commissions (creator_id, referral_id, kind, stripe_invoice_id, plan, billing_interval,
    paid_cents, base_ht_cents, rate_bps, amount_cents, status, review, review_reason, available_at)
  values (ref.creator_id, ref.id, 'sale', inv, d ->> 'plan', d ->> 'interval', v_paid, v_base, ref.commission_bps,
    (v_base::bigint * ref.commission_bps / 10000)::integer, 'pending',
    case when hold then 'required' end, case when hold then 'Signal à vérifier' end,
    v_paid_at + make_interval(days => s.hold_days))
  on conflict do nothing
  returning id into cid;
  if cid is null then
    return 'deja-traite';
  end if;
  if hold then
    update public.creator_flags set commission_id = cid where referral_id = ref.id and commission_id is null;
  end if;
  perform public.programme_audit(null, 'stripe', 'commission-creee', ref.creator_id, inv,
    jsonb_build_object('commission', cid, 'base_ht', v_base, 'taux_bps', ref.commission_bps, 'a_verifier', hold));
  -- Remboursement ou contestation déjà connus (événements arrivés dans le désordre).
  perform public.programme_recalculer(inv);
  return 'commission-creee';
end;
$$;

-- Point d'entrée unique des événements Stripe : enregistrement (une seule fois) et effets, dans la
-- même transaction. Les données viennent de la fonction stripe-webhook, qui les relit chez Stripe.
create or replace function public.stripe_traiter_evenement(p_id text, p_type text, p_livemode boolean, d jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare
  k text := d ->> 'kind';
  res text := 'ignore';
  uid uuid;
  n integer;
  po public.creator_payouts;
begin
  insert into public.stripe_events (id, type, livemode) values (p_id, p_type, coalesce(p_livemode, false)) on conflict (id) do nothing;
  get diagnostics n = row_count;
  if n = 0 then
    return 'deja-recu';
  end if;

  if k = 'checkout' then
    uid := nullif(d ->> 'user_id', '')::uuid;
    update public.billing_orders
       set status = case when d ->> 'status' = 'expired' then 'expired' else 'completed' end,
           completed_at = case when d ->> 'status' = 'expired' then null else now() end,
           stripe_customer_id = coalesce(d ->> 'customer', stripe_customer_id),
           stripe_subscription_id = coalesce(d ->> 'subscription', stripe_subscription_id)
     where id = nullif(d ->> 'order_id', '')::uuid and status in ('created', 'open');
    if uid is not null and d ->> 'customer' is not null then
      perform public.billing_enregistrer_client(uid, d ->> 'customer');
    end if;
    res := 'commande';

  elsif k = 'subscription' then
    uid := coalesce(nullif(d ->> 'user_id', '')::uuid,
                    (select user_id from public.billing_customers where stripe_customer_id = d ->> 'customer'));
    if coalesce(d ->> 'plan', '') not in ('pro', 'ultra') or coalesce(d ->> 'interval', '') not in ('month', 'year') then
      res := 'abonnement-inconnu';
    else
      insert into public.billing_subscriptions (stripe_subscription_id, user_id, stripe_customer_id, plan, billing_interval, status,
        current_period_end, cancel_at_period_end)
      values (d ->> 'subscription', uid, d ->> 'customer', d ->> 'plan', d ->> 'interval', d ->> 'status',
        to_timestamp(nullif(d ->> 'current_period_end', '')::double precision), coalesce((d ->> 'cancel_at_period_end')::boolean, false))
      on conflict (stripe_subscription_id) do update set
        user_id = coalesce(excluded.user_id, public.billing_subscriptions.user_id), plan = excluded.plan,
        billing_interval = excluded.billing_interval, status = excluded.status, current_period_end = excluded.current_period_end,
        cancel_at_period_end = excluded.cancel_at_period_end, updated_at = now();
      perform public.billing_synchroniser_offre(uid);
      res := 'abonnement';
    end if;

  elsif k = 'invoice_paid' then
    res := public.programme_facture_payee(d);

  elsif k = 'charge' then
    -- Remboursements et contestations : montants CUMULÉS relus chez Stripe (ordre et doublons sans effet).
    update public.billing_payments
       set refunded_cents = coalesce((d ->> 'amount_refunded')::integer, refunded_cents),
           disputed_cents = coalesce((d ->> 'disputed')::integer, disputed_cents),
           updated_at = now()
     where stripe_invoice_id = d ->> 'invoice_id';
    perform public.programme_recalculer(d ->> 'invoice_id');
    if (d ->> 'disputed')::integer > 0 then
      insert into public.creator_flags (creator_id, commission_id, kind, severity, details)
      select c.creator_id, c.id, 'contestation-bancaire', 'warning', jsonb_build_object('facture', d ->> 'invoice_id', 'statut', d ->> 'dispute_status')
        from public.creator_commissions c where c.stripe_invoice_id = d ->> 'invoice_id' and c.kind = 'sale'
         and not exists (select 1 from public.creator_flags f where f.commission_id = c.id and f.kind = 'contestation-bancaire');
    end if;
    res := 'remboursement-ou-litige';

  elsif k = 'account' then
    update public.creator_accounts
       set payouts_enabled = coalesce((d ->> 'payouts_enabled')::boolean, false),
           details_submitted = coalesce((d ->> 'details_submitted')::boolean, false),
           requirements_due = coalesce(array(select jsonb_array_elements_text(d -> 'requirements_due')), '{}'),
           account_updated_at = now()
     where stripe_account_id = d ->> 'account_id';
    perform public.programme_maturer((select id from public.creator_accounts where stripe_account_id = d ->> 'account_id'));
    res := 'compte-createur';

  elsif k = 'transfer' then
    select * into po from public.creator_payouts where id = nullif(d ->> 'payout_id', '')::uuid for update;
    if found then
      if coalesce((d ->> 'reversed_cents')::integer, 0) > 0 and po.status = 'paid' then
        update public.creator_payouts set status = 'reversed', note = 'Virement annulé chez Stripe' where id = po.id;
        insert into public.creator_flags (creator_id, kind, severity, details)
        values (po.creator_id, 'virement-annule', 'warning', jsonb_build_object('versement', po.id, 'montant', d ->> 'reversed_cents'));
        perform public.programme_audit(null, 'stripe', 'versement-annule', po.creator_id, po.id::text, d);
      elsif po.status = 'processing' then
        perform public.creator_resultat_versement(po.id, d ->> 'transfer_id', true, null);
      end if;
    end if;
    res := 'virement';

  elsif k = 'invoice_failed' then
    perform public.programme_audit(null, 'stripe', 'paiement-echoue', null, d ->> 'invoice_id', '{}'::jsonb);
    res := 'paiement-echoue';
  end if;

  update public.stripe_events set result = res where id = p_id;
  return res;
end;
$$;

-- Compte Stripe Connect du créateur.
create or replace function public.creator_info_versement(p_uid uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('creator_id', a.id, 'stripe_account_id', a.stripe_account_id, 'suspended', a.payouts_suspended)
    from public.creator_accounts a where a.user_id = p_uid;
$$;

create or replace function public.creator_lier_compte_stripe(p_uid uuid, p_account text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.creator_accounts set stripe_account_id = p_account where user_id = p_uid and stripe_account_id is null;
  perform public.programme_audit(p_uid, 'user', 'compte-versement-cree', (select id from public.creator_accounts where user_id = p_uid), p_account, '{}'::jsonb);
end;
$$;

-- État du compte Stripe Connect relu à la demande du créateur (en plus du webhook account.updated).
create or replace function public.creator_maj_compte(p_account text, p_payouts_enabled boolean, p_details_submitted boolean, p_due jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.creator_accounts
     set payouts_enabled = coalesce(p_payouts_enabled, false), details_submitted = coalesce(p_details_submitted, false),
         requirements_due = coalesce(array(select jsonb_array_elements_text(coalesce(p_due, '[]'::jsonb))), '{}'),
         account_updated_at = now()
   where stripe_account_id = p_account;
  perform public.programme_maturer((select id from public.creator_accounts where stripe_account_id = p_account));
end;
$$;

-- Demande de versement : verrou, contrôle du seuil, lignes réservées pour ce versement.
-- Renvoie {ok, payout_id, review} ou {ok:false, error}. Erreurs : pas-createur, suspendu,
-- compte-non-verifie, versement-en-cours, seuil, trop-de-tentatives.
create or replace function public.creator_demander_versement(p_uid uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  a public.creator_accounts;
  s public.program_settings;
  total integer;
  pid uuid;
  revue boolean;
begin
  select * into a from public.creator_accounts where user_id = p_uid for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'pas-createur');
  end if;
  if not public.programme_tentative(p_uid, 'payout', 5, 10) then
    return jsonb_build_object('ok', false, 'error', 'trop-de-tentatives');
  end if;
  perform public.programme_maturer(a.id);
  select * into s from public.program_settings where id = 1;
  if a.payouts_suspended then
    return jsonb_build_object('ok', false, 'error', 'suspendu');
  end if;
  if not a.payouts_enabled or a.stripe_account_id is null then
    return jsonb_build_object('ok', false, 'error', 'compte-non-verifie');
  end if;
  if exists (select 1 from public.creator_payouts where creator_id = a.id and status in ('requested', 'processing')) then
    return jsonb_build_object('ok', false, 'error', 'versement-en-cours');
  end if;
  select coalesce(sum(amount_cents), 0) into total from public.creator_commissions
   where creator_id = a.id and status = 'available' and payout_id is null;
  if total < s.payout_min_cents then
    return jsonb_build_object('ok', false, 'error', 'seuil', 'available', total, 'min', s.payout_min_cents);
  end if;
  revue := s.payouts_need_review or exists (
    select 1 from public.creator_flags f where f.creator_id = a.id and f.status = 'open' and f.severity in ('high', 'warning'));
  insert into public.creator_payouts (creator_id, amount_cents, status, stripe_account_id)
  values (a.id, total, case when revue then 'requested' else 'processing' end, a.stripe_account_id)
  returning id into pid;
  update public.creator_commissions set payout_id = pid, updated_at = now()
   where creator_id = a.id and status = 'available' and payout_id is null;
  perform public.programme_audit(p_uid, 'user', 'versement-demande', a.id, pid::text, jsonb_build_object('montant', total, 'a_verifier', revue));
  return jsonb_build_object('ok', true, 'payout_id', pid, 'amount_cents', total, 'review', revue, 'stripe_account_id', a.stripe_account_id);
end;
$$;

-- Lance (ou relance) un versement : montant recalculé depuis ses lignes au moment du virement.
-- Renvoie {ok, amount_cents, stripe_account_id} ou {ok:false, error}.
create or replace function public.creator_demarrer_versement(p_payout uuid, p_admin uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  po public.creator_payouts;
  a public.creator_accounts;
  s public.program_settings;
  total integer;
begin
  select * into po from public.creator_payouts where id = p_payout for update;
  if not found or po.status not in ('requested', 'processing') then
    return jsonb_build_object('ok', false, 'error', 'statut');
  end if;
  if po.status = 'requested' and p_admin is null then
    return jsonb_build_object('ok', false, 'error', 'a-verifier');
  end if;
  select * into a from public.creator_accounts where id = po.creator_id;
  select * into s from public.program_settings where id = 1;
  -- Déjà en cours (relance après une panne) : même montant, même compte, rien n'est recalculé.
  if po.status = 'processing' and po.stripe_account_id is not null then
    return jsonb_build_object('ok', true, 'amount_cents', po.amount_cents, 'stripe_account_id', po.stripe_account_id);
  end if;
  -- Lignes annulées entre-temps (remboursement) : retirées du versement.
  update public.creator_commissions set payout_id = null where payout_id = po.id and status <> 'available';
  select coalesce(sum(amount_cents), 0) into total from public.creator_commissions where payout_id = po.id;
  if a.payouts_suspended or not a.payouts_enabled or total < s.payout_min_cents or total <= 0 then
    update public.creator_payouts set status = 'cancelled', processed_at = now(),
      note = case when a.payouts_suspended then 'Versements suspendus' when not a.payouts_enabled then 'Compte non vérifié' else 'Sous le seuil après recalcul' end,
      reviewed_by = p_admin where id = po.id;
    update public.creator_commissions set payout_id = null where payout_id = po.id;
    perform public.programme_audit(p_admin, case when p_admin is null then 'system' else 'admin' end, 'versement-annule', po.creator_id, po.id::text,
      jsonb_build_object('montant', total));
    return jsonb_build_object('ok', false, 'error', 'annule');
  end if;
  update public.creator_payouts set status = 'processing', amount_cents = total, reviewed_by = coalesce(p_admin, reviewed_by),
    stripe_account_id = a.stripe_account_id where id = po.id;
  if p_admin is not null then
    perform public.programme_audit(p_admin, 'admin', 'versement-approuve', po.creator_id, po.id::text, jsonb_build_object('montant', total));
  end if;
  return jsonb_build_object('ok', true, 'amount_cents', total, 'stripe_account_id', a.stripe_account_id);
end;
$$;

-- Résultat du virement Stripe : versé (lignes « versées ») ou échoué (lignes de nouveau disponibles).
create or replace function public.creator_resultat_versement(p_payout uuid, p_transfer text, p_ok boolean, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  po public.creator_payouts;
begin
  select * into po from public.creator_payouts where id = p_payout for update;
  if not found or po.status <> 'processing' then
    return;
  end if;
  if p_ok then
    update public.creator_payouts set status = 'paid', stripe_transfer_id = p_transfer, processed_at = now() where id = po.id;
    update public.creator_commissions set status = 'paid', paid_at = now(), updated_at = now() where payout_id = po.id;
    perform public.programme_audit(null, 'stripe', 'versement-effectue', po.creator_id, po.id::text,
      jsonb_build_object('montant', po.amount_cents, 'virement', p_transfer));
  else
    update public.creator_payouts set status = 'failed', failure_reason = left(p_reason, 300), processed_at = now() where id = po.id;
    update public.creator_commissions set payout_id = null, updated_at = now() where payout_id = po.id;
    perform public.programme_audit(null, 'stripe', 'versement-echoue', po.creator_id, po.id::text,
      jsonb_build_object('montant', po.amount_cents, 'raison', left(p_reason, 300)));
  end if;
end;
$$;

-- ---------- 12. Administration (compte connecté ET présent dans program_admins) ----------
create or replace function public.programme_exiger_admin()
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
begin
  if not public.programme_est_admin(uid) then
    raise exception 'admin';
  end if;
  return uid;
end;
$$;

create or replace function public.admin_programme()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := public.programme_exiger_admin();
begin
  perform public.programme_maturer(null);
  return jsonb_build_object(
    'settings', (select to_jsonb(s) - 'ip_salt' from public.program_settings s where s.id = 1),
    'totals', jsonb_build_object(
      'creators', (select count(*) from public.creator_accounts),
      'customers', (select count(*) from public.creator_referrals where status = 'active'),
      'revenue_ht', (select coalesce(sum(p.base_ht_cents), 0) from public.billing_payments p
                     join public.creator_referrals r on r.customer_id = p.user_id),
      'pending', (select coalesce(sum(amount_cents), 0) from public.creator_commissions where status in ('pending', 'validated')),
      'available', (select coalesce(sum(amount_cents), 0) from public.creator_commissions where status = 'available'),
      'paid', (select coalesce(sum(amount_cents), 0) from public.creator_payouts where status = 'paid')),
    'creators', coalesce((select jsonb_agg(x order by x.created_at desc) from (
      select a.id, a.created_at, u.email, pr.plan, cc.id as code_id, cc.code, cc.status as code_status, a.payouts_suspended, a.suspension_reason,
             a.stripe_account_id is not null as connected, a.payouts_enabled,
             (select count(*) from public.creator_referrals r where r.creator_id = a.id) as customers,
             (select count(*) from public.creator_commissions c where c.creator_id = a.id and c.kind = 'sale' and c.status <> 'cancelled') as sales,
             (select coalesce(sum(c.amount_cents), 0) from public.creator_commissions c where c.creator_id = a.id and c.status <> 'cancelled') as earned,
             (select coalesce(sum(c.amount_cents), 0) from public.creator_commissions c where c.creator_id = a.id and c.status = 'available') as available,
             (select count(*) from public.creator_flags f where f.creator_id = a.id and f.status = 'open') as open_flags
        from public.creator_accounts a
        left join auth.users u on u.id = a.user_id
        left join public.profiles pr on pr.id = a.user_id
        left join public.creator_codes cc on cc.creator_id = a.id
       limit 500) x), '[]'::jsonb),
    'reviews', coalesce((select jsonb_agg(x order by x.created_at) from (
      select c.id, c.created_at, c.creator_id, cc.code, c.plan, c.billing_interval, c.base_ht_cents, c.amount_cents, c.review_reason
        from public.creator_commissions c left join public.creator_codes cc on cc.creator_id = c.creator_id
       where c.review = 'required' and c.status <> 'cancelled' limit 200) x), '[]'::jsonb),
    'flags', coalesce((select jsonb_agg(x order by x.created_at desc) from (
      select f.id, f.created_at, f.creator_id, cc.code, f.kind, f.severity, f.details, f.status
        from public.creator_flags f left join public.creator_codes cc on cc.creator_id = f.creator_id
       where f.status = 'open' limit 200) x), '[]'::jsonb),
    'commissions', coalesce((select jsonb_agg(x order by x.created_at desc) from (
      select c.id, c.created_at, cc.code, c.kind, c.plan, c.billing_interval, c.paid_cents, c.base_ht_cents, c.rate_bps, c.amount_cents,
             c.status, c.review, c.cancel_reason, c.available_at
        from public.creator_commissions c left join public.creator_codes cc on cc.creator_id = c.creator_id
       order by c.created_at desc limit 200) x), '[]'::jsonb),
    'payouts', coalesce((select jsonb_agg(x order by x.requested_at desc) from (
      select po.id, po.requested_at, po.processed_at, cc.code, po.amount_cents, po.status, po.stripe_transfer_id, po.failure_reason, po.note
        from public.creator_payouts po left join public.creator_codes cc on cc.creator_id = po.creator_id
       order by po.requested_at desc limit 200) x), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(x order by x.received_at desc) from (
      select e.id, e.type, e.livemode, e.received_at, e.result from public.stripe_events e order by e.received_at desc limit 100) x), '[]'::jsonb),
    'audit', coalesce((select jsonb_agg(x order by x.at desc) from (
      select l.at, l.actor_kind, l.action, l.target, cc.code, l.details
        from public.program_audit l left join public.creator_codes cc on cc.creator_id = l.creator_id
       order by l.at desc limit 200) x), '[]'::jsonb),
    'reserved', coalesce((select jsonb_agg(r.code order by r.code) from public.creator_reserved_codes r), '[]'::jsonb));
end;
$$;

-- Réglages : contrôlés, tracés (avant / après), jamais rétroactifs (figés sur commandes et clients).
create or replace function public.admin_programme_parametres(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := public.programme_exiger_admin();
  avant jsonb;
  apres jsonb;
begin
  select to_jsonb(s) - 'ip_salt' into avant from public.program_settings s where s.id = 1;
  update public.program_settings set
    discount_bps = coalesce((p ->> 'discount_bps')::integer, discount_bps),
    discount_months = coalesce((p ->> 'discount_months')::integer, discount_months),
    commission_bps = coalesce((p ->> 'commission_bps')::integer, commission_bps),
    commission_months = coalesce((p ->> 'commission_months')::integer, commission_months),
    hold_days = coalesce((p ->> 'hold_days')::integer, hold_days),
    payout_min_cents = coalesce((p ->> 'payout_min_cents')::integer, payout_min_cents),
    eligible_plans = case when p ? 'eligible_plans' then array(select jsonb_array_elements_text(p -> 'eligible_plans')) else eligible_plans end,
    program_open = coalesce((p ->> 'program_open')::boolean, program_open),
    codes_need_approval = coalesce((p ->> 'codes_need_approval')::boolean, codes_need_approval),
    payouts_need_review = coalesce((p ->> 'payouts_need_review')::boolean, payouts_need_review),
    terms_version = coalesce(nullif(btrim(p ->> 'terms_version'), ''), terms_version),
    updated_at = now(), updated_by = uid
  where id = 1;
  select to_jsonb(s) - 'ip_salt' into apres from public.program_settings s where s.id = 1;
  if not (apres -> 'eligible_plans') <@ '["pro", "ultra"]'::jsonb then
    raise exception 'Offres éligibles : pro et/ou ultra seulement.';
  end if;
  perform public.programme_audit(uid, 'admin', 'reglages-modifies', null, 'program_settings',
    jsonb_build_object('avant', avant - 'updated_at' - 'updated_by', 'apres', apres - 'updated_at' - 'updated_by'));
  return apres;
end;
$$;

create or replace function public.admin_code_statut(p_code uuid, p_status text, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := public.programme_exiger_admin();
  c public.creator_codes;
begin
  if p_status not in ('active', 'disabled') then
    raise exception 'Statut inconnu.';
  end if;
  select * into c from public.creator_codes where id = p_code for update;
  if not found then
    raise exception 'Code introuvable.';
  end if;
  update public.creator_codes set status = p_status, status_reason = nullif(btrim(coalesce(p_reason, '')), ''), updated_at = now() where id = p_code;
  perform public.programme_audit(uid, 'admin', 'code-' || p_status, c.creator_id, c.code,
    jsonb_build_object('avant', c.status, 'raison', p_reason));
end;
$$;

create or replace function public.admin_suspendre_versements(p_creator uuid, p_suspend boolean, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := public.programme_exiger_admin();
begin
  update public.creator_accounts set payouts_suspended = p_suspend,
    suspension_reason = case when p_suspend then nullif(btrim(coalesce(p_reason, '')), '') end
   where id = p_creator;
  if not found then
    raise exception 'Créateur introuvable.';
  end if;
  perform public.programme_audit(uid, 'admin', case when p_suspend then 'versements-suspendus' else 'versements-repris' end,
    p_creator, p_creator::text, jsonb_build_object('raison', p_reason));
end;
$$;

-- Commission à vérifier : acceptée (elle reprend son cours) ou refusée (annulée, définitivement).
create or replace function public.admin_revoir_commission(p_id bigint, p_approve boolean, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := public.programme_exiger_admin();
  c public.creator_commissions;
begin
  select * into c from public.creator_commissions where id = p_id for update;
  if not found or c.review is distinct from 'required' then
    raise exception 'Aucune vérification en attente pour cette commission.';
  end if;
  if p_approve then
    update public.creator_commissions set review = 'approved', review_reason = p_note, updated_at = now() where id = p_id;
  else
    update public.creator_commissions set review = 'rejected', review_reason = p_note, status = 'cancelled',
      cancel_reason = 'refusee', cancelled_at = now(), amount_cents = 0, updated_at = now() where id = p_id;
  end if;
  update public.creator_flags set status = case when p_approve then 'dismissed' else 'confirmed' end,
    resolved_at = now(), resolved_by = uid, resolution_note = p_note
   where commission_id = p_id and status = 'open';
  perform public.programme_audit(uid, 'admin', case when p_approve then 'commission-acceptee' else 'commission-refusee' end,
    c.creator_id, p_id::text, jsonb_build_object('montant', c.amount_cents, 'note', p_note));
  perform public.programme_maturer(c.creator_id);
end;
$$;

create or replace function public.admin_alerte(p_id bigint, p_status text, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := public.programme_exiger_admin();
  f public.creator_flags;
begin
  if p_status not in ('dismissed', 'confirmed') then
    raise exception 'Statut inconnu.';
  end if;
  select * into f from public.creator_flags where id = p_id for update;
  if not found then
    raise exception 'Alerte introuvable.';
  end if;
  update public.creator_flags set status = p_status, resolved_at = now(), resolved_by = uid, resolution_note = p_note where id = p_id;
  perform public.programme_audit(uid, 'admin', 'alerte-' || p_status, f.creator_id, p_id::text, jsonb_build_object('type', f.kind, 'note', p_note));
end;
$$;

-- Annule un versement encore « à vérifier » (les commissions redeviennent disponibles).
create or replace function public.admin_annuler_versement(p_payout uuid, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := public.programme_exiger_admin();
  po public.creator_payouts;
begin
  select * into po from public.creator_payouts where id = p_payout for update;
  if not found or po.status <> 'requested' then
    raise exception 'Seul un versement à vérifier peut être annulé.';
  end if;
  update public.creator_payouts set status = 'cancelled', note = p_note, processed_at = now(), reviewed_by = uid where id = po.id;
  update public.creator_commissions set payout_id = null where payout_id = po.id;
  perform public.programme_audit(uid, 'admin', 'versement-refuse', po.creator_id, po.id::text, jsonb_build_object('montant', po.amount_cents, 'note', p_note));
end;
$$;

create or replace function public.admin_code_reserve(p_code text, p_add boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := public.programme_exiger_admin();
  v text := public.programme_normaliser_code(p_code);
begin
  if p_add then
    insert into public.creator_reserved_codes (code) values (v) on conflict do nothing;
  else
    delete from public.creator_reserved_codes where code = v;
  end if;
  perform public.programme_audit(uid, 'admin', case when p_add then 'code-reserve-ajoute' else 'code-reserve-retire' end, null, v, '{}'::jsonb);
end;
$$;

-- ---------- 13. Suppression du compte : pas tant qu'un abonnement payant est actif ----------
-- Sinon Stripe continuerait à prélever un compte qui n'existe plus. Même fonction que dans la
-- migration du profil (17/11), avec ce seul contrôle en plus (refus « abonnement-actif »).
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
  if exists (select 1 from public.billing_subscriptions b
             where b.user_id = uid and b.status in ('active', 'trialing', 'past_due', 'unpaid', 'incomplete')) then
    raise exception 'abonnement-actif';
  end if;
  if exists (select 1 from storage.objects where bucket_id = 'avatars' and name like uid::text || '/%') then
    raise exception 'photo-a-retirer';
  end if;
  delete from auth.users where id = uid;
end;
$$;
revoke all on function public.supprimer_mon_compte(text) from public, anon;
grant execute on function public.supprimer_mon_compte(text) to authenticated;

-- ---------- 14. Droits d'exécution ----------
do $$
declare
  f text;
begin
  -- Internes ou réservées aux fonctions serveur (clé secrète) : jamais depuis le site.
  foreach f in array array[
    'programme_interdire_modif()', 'programme_audit(uuid, text, text, uuid, text, jsonb)', 'programme_est_admin(uuid)',
    'programme_eligible(uuid)', 'programme_normaliser_code(text)', 'programme_code_refus(text)', 'programme_email_norm(text)',
    'programme_ip_hash(text)', 'programme_tentative(uuid, text, integer, integer)', 'programme_deja_client(uuid)',
    'programme_verifier_code(uuid, text, text)', 'programme_maturer(uuid)', 'programme_recalculer(text)',
    'programme_suivre_offre()', 'billing_preparer_commande(uuid, text, text, text, text)',
    'billing_commande_session(uuid, text, text)', 'billing_client(uuid)', 'billing_enregistrer_client(uuid, text)',
    'billing_synchroniser_offre(uuid)', 'programme_facture_payee(jsonb)', 'stripe_traiter_evenement(text, text, boolean, jsonb)',
    'creator_info_versement(uuid)', 'creator_lier_compte_stripe(uuid, text)', 'creator_maj_compte(text, boolean, boolean, jsonb)', 'creator_demander_versement(uuid)',
    'creator_demarrer_versement(uuid, uuid)', 'creator_resultat_versement(uuid, text, boolean, text)', 'programme_exiger_admin()'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'programme_est_admin(uuid)', 'billing_preparer_commande(uuid, text, text, text, text)', 'billing_commande_session(uuid, text, text)',
    'billing_client(uuid)', 'billing_enregistrer_client(uuid, text)', 'stripe_traiter_evenement(text, text, boolean, jsonb)',
    'creator_info_versement(uuid)', 'creator_lier_compte_stripe(uuid, text)', 'creator_maj_compte(text, boolean, boolean, jsonb)', 'creator_demander_versement(uuid)',
    'creator_demarrer_versement(uuid, uuid)', 'creator_resultat_versement(uuid, text, boolean, text)', 'programme_maturer(uuid)'
  ] loop
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  -- Site, compte connecté (chaque fonction vérifie auth.uid() ; l'administration vérifie program_admins).
  foreach f in array array[
    'code_createur_disponible(text)', 'creer_code_createur(text, text)', 'apercu_code_createur(text, text, text)',
    'mon_programme_createur()', 'suis_admin()', 'admin_programme()', 'admin_programme_parametres(jsonb)',
    'admin_code_statut(uuid, text, text)', 'admin_suspendre_versements(uuid, boolean, text)',
    'admin_revoir_commission(bigint, boolean, text)', 'admin_alerte(bigint, text, text)',
    'admin_annuler_versement(uuid, text)', 'admin_code_reserve(text, boolean)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  revoke all on function public.programme_conditions() from public;
  grant execute on function public.programme_conditions() to anon, authenticated, service_role;
end $$;

-- Vérification : 16 tables, toutes avec rls_active = true et aucune règle (accès par fonctions seulement).
select c.relname as table_name, c.relrowsecurity as rls_active,
  (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as regles
from pg_class c
where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
  and c.relname in ('program_settings', 'program_admins', 'billing_customers', 'billing_subscriptions', 'billing_orders',
    'billing_payments', 'creator_accounts', 'creator_codes', 'creator_reserved_codes', 'creator_referrals',
    'creator_payouts', 'creator_commissions', 'creator_flags', 'program_attempts', 'stripe_events', 'program_audit')
order by 1;
