-- Essai complet du programme créateur, SANS RIEN MODIFIER : à coller dans Supabase > SQL Editor
-- (projet de test de préférence), APRÈS la migration 20261124180000_programme_createur.sql.
-- Tout est fait dans un bloc annulé à la fin (comptes fictifs, paiements simulés, commissions) :
-- la base revient exactement à l'état d'avant. Aucun appel à Stripe, aucun argent réel.
-- Résultat : un tableau « OK / PROBLÈME », une ligne par vérification.
drop table if exists pg_temp.resultat_programme;
create temp table resultat_programme (ordre int, test text, attendu text, obtenu text, ok boolean);
grant all on resultat_programme to authenticated;

-- Note un résultat dans l'accumulateur (les variables survivent à l'annulation finale).
create or replace function pg_temp.noter(acc jsonb, test text, attendu text, obtenu text)
returns jsonb language sql as $$
  select acc || jsonb_build_array(jsonb_build_object('test', test, 'attendu', attendu, 'obtenu', coalesce(obtenu, '(vide)')));
$$;

do $$
declare
  res jsonb := '[]'::jsonb;
  -- Comptes fictifs (créés puis effacés par l'annulation).
  a uuid := 'a0000000-0000-4000-8000-00000000000a'; -- créatrice, Ultra
  b uuid := 'b0000000-0000-4000-8000-00000000000b'; -- cliente apportée
  c uuid := 'c0000000-0000-4000-8000-00000000000c'; -- abonné Pro (non éligible)
  d uuid := 'd0000000-0000-4000-8000-00000000000d'; -- client qui paie avec la carte de la créatrice
  e uuid := 'e0000000-0000-4000-8000-00000000000e'; -- autre adresse de la créatrice (alias Gmail)
  f uuid := 'f0000000-0000-4000-8000-00000000000f'; -- autre abonné Ultra
  x uuid := '90000000-0000-4000-8000-000000000009'; -- administrateur
  r jsonb;
  t text;
  n bigint;
  m bigint;
  o uuid;
  o2 uuid;
  pid uuid;
  base_ts double precision := extract(epoch from now() - interval '40 days');
begin
  begin
    insert into auth.users (id, email) values
      (a, 'lea.clips@gmail.com'), (b, 'client.b@example.org'), (c, 'pro.c@example.org'),
      (d, 'client.d@example.org'), (e, 'leaclips+promo@gmail.com'), (f, 'ultra.f@example.org'), (x, 'admin@example.org')
    on conflict (id) do nothing;
    insert into public.profiles (id) select id from auth.users where id in (a, b, c, d, e, f, x) on conflict (id) do nothing;
    update public.profiles set plan = 'ultra' where id in (a, f);
    update public.profiles set plan = 'pro' where id = c;
    insert into public.program_admins (user_id) values (x) on conflict do nothing;
    update public.program_settings set discount_bps = 500, discount_months = 12, commission_bps = 1500, commission_months = 12,
      hold_days = 30, payout_min_cents = 5000, eligible_plans = array['pro', 'ultra'], program_open = true,
      codes_need_approval = false, payouts_need_review = false where id = 1;
    -- La créatrice a payé son propre abonnement Ultra avec sa carte « fp_a ».
    perform public.stripe_traiter_evenement('evt_t_a1', 'invoice.paid', false, jsonb_build_object('kind', 'invoice_paid',
      'invoice_id', 'in_t_a1', 'user_id', a, 'customer', 'cus_t_a', 'amount_paid', 2900, 'tax', 0, 'plan', 'ultra', 'interval', 'month',
      'billing_reason', 'subscription_create', 'card_fingerprint', 'fp_a', 'paid_at', base_ts - 86400));

    -- 1. Création du code
    perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    r := public.creer_code_createur('MONCODE', '2026-11-24');
    res := pg_temp.noter(res, '1. Abonné Pro : création de code refusée', 'non-eligible', r ->> 'error');

    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    r := public.creer_code_createur('Léa-Clips', 'ancienne-version');
    res := pg_temp.noter(res, '2. Conditions non acceptées : refus', 'conditions', r ->> 'error');
    r := public.creer_code_createur('Léa-Clips', '2026-11-24');
    res := pg_temp.noter(res, '3. Abonnée Ultra : code créé et normalisé', 'LEACLIPS active', (r ->> 'code') || ' ' || (r ->> 'status'));
    r := public.creer_code_createur('AUTRECODE', '2026-11-24');
    res := pg_temp.noter(res, '4. Un seul code par compte', 'deja-un-code', r ->> 'error');

    perform set_config('request.jwt.claims', json_build_object('sub', f, 'role', 'authenticated')::text, true);
    res := pg_temp.noter(res, '5. Code déjà pris (autre écriture)', 'pris', public.code_createur_disponible('lea clips') ->> 'state');
    res := pg_temp.noter(res, '6. Nom du site réservé', 'reserve', public.creer_code_createur('ClipsStudio10', '2026-11-24') ->> 'error');
    res := pg_temp.noter(res, '7. Code trop court', 'invalide', public.creer_code_createur('ab', '2026-11-24') ->> 'error');

    -- 2. Réduction et attribution
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    res := pg_temp.noter(res, '8. Auto-parrainage (même compte)', 'auto-parrainage', public.apercu_code_createur('LEACLIPS', 'ultra', 'month') ->> 'error');
    perform set_config('request.jwt.claims', json_build_object('sub', e, 'role', 'authenticated')::text, true);
    res := pg_temp.noter(res, '9. Auto-parrainage (alias Gmail de la créatrice)', 'auto-parrainage', public.apercu_code_createur('leaclips', 'ultra', 'month') ->> 'error');
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
    r := public.apercu_code_createur('lea-clips', 'ultra', 'month');
    res := pg_temp.noter(res, '10. Aperçu : 5 % sur Ultra mensuel (29 €)', '2900 -> 2755', (r ->> 'price_cents') || ' -> ' || (r ->> 'discounted_cents'));

    -- 3. Manipulations depuis le navigateur : fonctions serveur inaccessibles, tables illisibles
    begin
      perform public.billing_preparer_commande(b, 'ultra', 'month', 'LEACLIPS', null);
      t := 'autorisé';
    exception when insufficient_privilege then t := 'refusé';
    end;
    res := pg_temp.noter(res, '11. Préparer une commande depuis le site', 'refusé', t);
    begin
      perform public.stripe_traiter_evenement('evt_pirate', 'invoice.paid', false, '{"kind":"invoice_paid"}'::jsonb);
      t := 'autorisé';
    exception when insufficient_privilege then t := 'refusé';
    end;
    res := pg_temp.noter(res, '12. Simuler un paiement Stripe depuis le site', 'refusé', t);
    begin
      select count(*) into n from public.creator_commissions;
      t := 'lisible';
    exception when insufficient_privilege then t := 'refusé';
    end;
    res := pg_temp.noter(res, '13. Lire les commissions directement', 'refusé', t);
    begin
      update public.creator_commissions set amount_cents = 999999;
      t := 'autorisé';
    exception when insufficient_privilege then t := 'refusé';
    end;
    res := pg_temp.noter(res, '14. Modifier ses commissions', 'refusé', t);
    begin
      perform public.admin_programme();
      t := 'autorisé';
    exception when others then t := 'refusé';
    end;
    res := pg_temp.noter(res, '15. Administration par un non-admin', 'refusé', t);
    execute 'reset role';

    -- 4. Commande préparée par le serveur, puis paiement Stripe (simulé)
    r := public.billing_preparer_commande(b, 'ultra', 'month', 'LEACLIPS', '203.0.113.7');
    o := (r ->> 'order_id')::uuid;
    res := pg_temp.noter(res, '16. Commande : réduction figée avant paiement', '500', r ->> 'discount_bps');
    update public.program_settings set commission_bps = 2000 where id = 1; -- changement de taux APRÈS la commande
    perform public.stripe_traiter_evenement('evt_t_b0', 'checkout.session.completed', false, jsonb_build_object('kind', 'checkout',
      'order_id', o, 'user_id', b, 'customer', 'cus_t_b', 'subscription', 'sub_t_b'));
    perform public.stripe_traiter_evenement('evt_t_b1', 'customer.subscription.created', false, jsonb_build_object('kind', 'subscription',
      'subscription', 'sub_t_b', 'customer', 'cus_t_b', 'user_id', b, 'plan', 'ultra', 'interval', 'month', 'status', 'active'));
    res := pg_temp.noter(res, '17. Abonnement payé : offre Ultra activée', 'ultra', (select plan from public.profiles where id = b));
    t := public.stripe_traiter_evenement('evt_t_b2', 'invoice.paid', false, jsonb_build_object('kind', 'invoice_paid',
      'invoice_id', 'in_t_b1', 'user_id', b, 'customer', 'cus_t_b', 'subscription', 'sub_t_b', 'order_id', o, 'amount_paid', 2755, 'tax', 0,
      'plan', 'ultra', 'interval', 'month', 'billing_reason', 'subscription_create', 'card_fingerprint', 'fp_b', 'paid_at', base_ts));
    res := pg_temp.noter(res, '18. Première vente attribuée', 'commission-creee', t);
    select amount_cents, rate_bps into n, m from public.creator_commissions where stripe_invoice_id = 'in_t_b1';
    res := pg_temp.noter(res, '19. Commission = 15 % du HT encaissé après réduction (taux non rétroactif)', '413 (1500)', n || ' (' || m || ')');
    res := pg_temp.noter(res, '20. Même événement reçu deux fois', 'deja-recu', public.stripe_traiter_evenement('evt_t_b2', 'invoice.paid', false, '{}'::jsonb));
    t := public.stripe_traiter_evenement('evt_t_b2bis', 'invoice.paid', false, jsonb_build_object('kind', 'invoice_paid',
      'invoice_id', 'in_t_b1', 'user_id', b, 'customer', 'cus_t_b', 'subscription', 'sub_t_b', 'order_id', o, 'amount_paid', 2755, 'tax', 0,
      'plan', 'ultra', 'interval', 'month', 'billing_reason', 'subscription_create', 'card_fingerprint', 'fp_b', 'paid_at', base_ts));
    select count(*) into n from public.creator_commissions where stripe_invoice_id = 'in_t_b1';
    res := pg_temp.noter(res, '21. Même facture, autre événement : une seule commission', '1', n::text);

    -- Une cliente déjà attribuée ne peut pas changer de créateur.
    perform set_config('request.jwt.claims', json_build_object('sub', f, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    perform public.creer_code_createur('ULTRAF', '2026-11-24');
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
    res := pg_temp.noter(res, '22. Cliente déjà apportée : autre code refusé', 'deja-attribue', public.apercu_code_createur('ULTRAF', 'pro', 'month') ->> 'error');
    execute 'reset role';
    r := public.billing_preparer_commande(b, 'pro', 'month', 'ULTRAF', null);
    res := pg_temp.noter(res, '23. Déjà abonnée : nouvelle commande refusée', 'deja-abonne', r ->> 'error');

    -- 5. Renouvellements, paiement échoué, fin de période
    t := public.stripe_traiter_evenement('evt_t_b3', 'invoice.payment_failed', false, jsonb_build_object('kind', 'invoice_failed', 'invoice_id', 'in_t_b2'));
    select count(*) into n from public.creator_commissions where stripe_invoice_id = 'in_t_b2';
    res := pg_temp.noter(res, '24. Paiement échoué : aucune commission', '0', n::text);
    perform public.stripe_traiter_evenement('evt_t_b4', 'invoice.paid', false, jsonb_build_object('kind', 'invoice_paid',
      'invoice_id', 'in_t_b2', 'user_id', b, 'customer', 'cus_t_b', 'subscription', 'sub_t_b', 'amount_paid', 2755, 'tax', 459,
      'plan', 'ultra', 'interval', 'month', 'billing_reason', 'subscription_cycle', 'card_fingerprint', 'fp_b', 'paid_at', base_ts + 30 * 86400));
    select amount_cents into n from public.creator_commissions where stripe_invoice_id = 'in_t_b2';
    res := pg_temp.noter(res, '25. Renouvellement (avec TVA 459) : 15 % de 2296 HT', '344', n::text);
    t := public.stripe_traiter_evenement('evt_t_b5', 'invoice.paid', false, jsonb_build_object('kind', 'invoice_paid',
      'invoice_id', 'in_t_b13', 'user_id', b, 'customer', 'cus_t_b', 'subscription', 'sub_t_b', 'amount_paid', 2900, 'tax', 0,
      'plan', 'ultra', 'interval', 'month', 'billing_reason', 'subscription_cycle', 'card_fingerprint', 'fp_b', 'paid_at', base_ts + 400 * 86400));
    res := pg_temp.noter(res, '26. Après 12 mois : plus de commission', 'hors-programme', t);

    -- 6. Mûrissement, compte de versement, versement
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    r := public.mon_programme_createur();
    execute 'reset role';
    res := pg_temp.noter(res, '27. Après 30 jours : 413 validés, rien disponible sans compte vérifié', '413 / 0',
      (r -> 'creator' -> 'totals' ->> 'validated') || ' / ' || (r -> 'creator' -> 'totals' ->> 'available'));
    update public.creator_accounts set stripe_account_id = 'acct_t_a' where user_id = a;
    perform public.stripe_traiter_evenement('evt_t_acc', 'account.updated', false, jsonb_build_object('kind', 'account',
      'account_id', 'acct_t_a', 'payouts_enabled', true, 'details_submitted', true, 'requirements_due', '[]'::jsonb));
    select coalesce(sum(amount_cents), 0) into n from public.creator_commissions c2 join public.creator_accounts ca on ca.id = c2.creator_id
     where ca.user_id = a and c2.status = 'available';
    res := pg_temp.noter(res, '28. Compte vérifié : commission disponible', '413', n::text);
    r := public.creator_demander_versement(a);
    res := pg_temp.noter(res, '29. Sous le seuil de 50 € : versement refusé', 'seuil', r ->> 'error');
    update public.program_settings set payout_min_cents = 100 where id = 1;
    r := public.creator_demander_versement(a);
    pid := (r ->> 'payout_id')::uuid;
    res := pg_temp.noter(res, '30. Demande de versement acceptée', '413', r ->> 'amount_cents');
    r := public.creator_demander_versement(a);
    res := pg_temp.noter(res, '31. Deuxième demande pendant la première', 'versement-en-cours', r ->> 'error');
    perform public.creator_resultat_versement(pid, 'tr_t_1', false, 'Solde insuffisant (essai)');
    select count(*) into n from public.creator_commissions where payout_id is not null and status = 'available';
    res := pg_temp.noter(res, '32. Virement échoué : commissions de nouveau disponibles', '0', n::text);
    r := public.creator_demander_versement(a);
    pid := (r ->> 'payout_id')::uuid;
    perform public.creator_resultat_versement(pid, 'tr_t_2', true, null);
    res := pg_temp.noter(res, '33. Virement réussi : versement « paid »', 'paid', (select status from public.creator_payouts where id = pid));

    -- 7. Remboursements et contestations
    perform public.stripe_traiter_evenement('evt_t_r1', 'charge.refunded', false, jsonb_build_object('kind', 'charge',
      'invoice_id', 'in_t_b2', 'amount_refunded', 1000));
    select amount_cents into n from public.creator_commissions where stripe_invoice_id = 'in_t_b2';
    res := pg_temp.noter(res, '34. Remboursement partiel avant versement : commission recalculée', '219', n::text);
    perform public.stripe_traiter_evenement('evt_t_r2', 'charge.refunded', false, jsonb_build_object('kind', 'charge',
      'invoice_id', 'in_t_b2', 'amount_refunded', 2755));
    res := pg_temp.noter(res, '35. Remboursement complet : commission annulée', 'cancelled',
      (select status from public.creator_commissions where stripe_invoice_id = 'in_t_b2'));
    perform public.stripe_traiter_evenement('evt_t_r3', 'charge.refunded', false, jsonb_build_object('kind', 'charge',
      'invoice_id', 'in_t_b1', 'amount_refunded', 2755));
    select amount_cents into n from public.creator_commissions where kind = 'clawback' and parent_id = (
      select id from public.creator_commissions where stripe_invoice_id = 'in_t_b1');
    res := pg_temp.noter(res, '36. Remboursement après versement : régularisation sur les prochains gains', '-413', n::text);
    perform public.stripe_traiter_evenement('evt_t_r3bis', 'charge.refunded', false, jsonb_build_object('kind', 'charge',
      'invoice_id', 'in_t_b1', 'amount_refunded', 2755));
    select count(*) into n from public.creator_commissions where kind = 'clawback';
    res := pg_temp.noter(res, '37. Remboursement reçu deux fois : une seule régularisation', '1', n::text);

    -- 8. Carte de la créatrice utilisée par un « nouveau » client : commission à vérifier, pas de sanction
    o2 := (public.billing_preparer_commande(d, 'pro', 'year', 'LEACLIPS', null) ->> 'order_id')::uuid;
    perform public.stripe_traiter_evenement('evt_t_d1', 'invoice.paid', false, jsonb_build_object('kind', 'invoice_paid',
      'invoice_id', 'in_t_d1', 'user_id', d, 'customer', 'cus_t_d', 'subscription', 'sub_t_d', 'order_id', o2, 'amount_paid', 11400, 'tax', 0,
      'plan', 'pro', 'interval', 'year', 'billing_reason', 'subscription_create', 'card_fingerprint', 'fp_a', 'paid_at', base_ts));
    res := pg_temp.noter(res, '38. Carte de la créatrice : commission à vérifier', 'required',
      (select review from public.creator_commissions where stripe_invoice_id = 'in_t_d1'));
    perform public.programme_maturer(null);
    res := pg_temp.noter(res, '39. Commission à vérifier : ne mûrit pas', 'pending',
      (select status from public.creator_commissions where stripe_invoice_id = 'in_t_d1'));
    res := pg_temp.noter(res, '40. Le code de la créatrice reste actif (pas de blocage automatique)', 'active',
      (select status from public.creator_codes where code = 'LEACLIPS'));

    -- 9. Fin de l'abonnement Ultra de la créatrice
    update public.profiles set plan = 'free' where id = a;
    res := pg_temp.noter(res, '41. Ultra terminé : code en pause', 'paused_plan', (select status from public.creator_codes where code = 'LEACLIPS'));
    r := public.billing_preparer_commande(c, 'ultra', 'month', 'LEACLIPS', null);
    res := pg_temp.noter(res, '42. Code en pause : plus de nouvelles acquisitions', 'code-inactif', r ->> 'error');
    perform public.stripe_traiter_evenement('evt_t_b6', 'invoice.paid', false, jsonb_build_object('kind', 'invoice_paid',
      'invoice_id', 'in_t_b3', 'user_id', b, 'customer', 'cus_t_b', 'subscription', 'sub_t_b', 'amount_paid', 2755, 'tax', 0,
      'plan', 'ultra', 'interval', 'month', 'billing_reason', 'subscription_cycle', 'card_fingerprint', 'fp_b', 'paid_at', base_ts + 60 * 86400));
    res := pg_temp.noter(res, '43. Clients déjà apportés : commissions conservées', '413',
      (select amount_cents::text from public.creator_commissions where stripe_invoice_id = 'in_t_b3'));
    update public.profiles set plan = 'ultra' where id = a;
    res := pg_temp.noter(res, '44. Ultra repris : code réactivé', 'active', (select status from public.creator_codes where code = 'LEACLIPS'));

    -- 10. Confidentialité entre créateurs et administration
    perform set_config('request.jwt.claims', json_build_object('sub', f, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    r := public.mon_programme_createur();
    res := pg_temp.noter(res, '45. Un autre créateur ne voit que ses propres chiffres', '0 client, 0 vente',
      (r -> 'creator' ->> 'customers') || ' client, ' || (r -> 'creator' ->> 'sales') || ' vente');
    perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated')::text, true);
    r := public.admin_programme();
    res := pg_temp.noter(res, '46. Administration : commissions à vérifier listées', '1', jsonb_array_length(r -> 'reviews')::text);
    perform public.admin_programme_parametres('{"commission_bps": 1000}'::jsonb);
    execute 'reset role';
    select count(*) into n from public.program_audit where action = 'reglages-modifies';
    res := pg_temp.noter(res, '47. Changement de taux tracé dans le journal', '1', n::text);
    res := pg_temp.noter(res, '48. Taux figé pour la cliente déjà apportée', '1500',
      (select commission_bps::text from public.creator_referrals where customer_id = b));
    select id into n from public.creator_commissions where stripe_invoice_id = 'in_t_d1';
    perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    perform public.admin_revoir_commission(n, true, 'Carte familiale, vérifié');
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
    begin
      perform public.supprimer_mon_compte('client.b@example.org');
      t := 'supprimé';
    exception when others then t := sqlerrm;
    end;
    execute 'reset role';
    res := pg_temp.noter(res, '50. Vérification acceptée : la commission reprend son cours', 'approved available',
      (select review || ' ' || status from public.creator_commissions where stripe_invoice_id = 'in_t_d1'));
    res := pg_temp.noter(res, '51. Suppression du compte refusée tant que l''abonnement est actif', 'abonnement-actif', t);
    begin
      delete from public.program_audit;
      t := 'supprimé';
    exception when others then t := 'refusé';
    end;
    res := pg_temp.noter(res, '49. Journal d''audit impossible à effacer', 'refusé', t);

    raise exception 'annuler';
  exception when others then
    if sqlerrm <> 'annuler' then
      res := pg_temp.noter(res, 'ERREUR INATTENDUE', '-', sqlerrm);
    end if;
  end;
  insert into resultat_programme (ordre, test, attendu, obtenu, ok)
  select i, v ->> 'test', v ->> 'attendu', v ->> 'obtenu', (v ->> 'attendu') = (v ->> 'obtenu')
    from jsonb_array_elements(res) with ordinality as z(v, i);
end $$;

select ordre, test, attendu, obtenu, case when ok then 'OK' else 'PROBLÈME' end as verdict
from resultat_programme order by ordre;
