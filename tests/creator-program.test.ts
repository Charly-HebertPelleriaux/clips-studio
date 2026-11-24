/**
 * Programme créateur et paiement Stripe : calculs, signature des webhooks, lecture des objets
 * Stripe, règles d'affichage, et garde-fous de sécurité vérifiés dans le code.
 * Les scénarios financiers complets (base de données) sont dans supabase/tester-programme-createur.sql.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  accountSummary,
  chargeSummary,
  commissionCents,
  couponId,
  discountedCents,
  disputedCents,
  formEncode,
  hmacSha256Hex,
  invoiceSummary,
  isLiveKey,
  planFromPrice,
  priceLookupKey,
  subscriptionSummary,
  verifyStripeSignature,
} from "../supabase/functions/_shared/stripe-core";
import { codeShapeOk, conditionsFromRow, dashboardFromRow, DEFAULT_CONDITIONS, normalizeCode, shareLink } from "../src/lib/creator-program";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// ---------- Calculs (mêmes règles que la base) ----------

test("commission : 15 % du HT encaissé après réduction, arrondi au centime inférieur", () => {
  // Ultra mensuel 29 € avec −5 % : 27,55 € encaissés, sans TVA (franchise) → 4,13 €.
  assert.equal(discountedCents(2900, 500), 2755);
  assert.equal(commissionCents(2755, 1500), 413);
  // Avec TVA 20 % : 27,55 TTC → 22,96 HT → 3,44 €.
  assert.equal(commissionCents(2755 - 459, 1500), 344);
  // Annuel : 290 € − 5 % = 275,50 €.
  assert.equal(discountedCents(29000, 500), 27550);
  assert.equal(commissionCents(-100, 1500), 0);
});

test("clés Stripe : prix par offre et montant, réduction par taux et durée", () => {
  assert.equal(priceLookupKey("ultra", "month", 2900), "clips_ultra_month_2900");
  assert.equal(couponId(500, 12), "clips_createur_500_12m");
  assert.deepEqual(planFromPrice({ lookup_key: "clips_pro_year_12000" }), { plan: "pro", interval: "year" });
  assert.deepEqual(planFromPrice({ metadata: { plan: "ultra", interval: "month" } }), { plan: "ultra", interval: "month" });
  assert.equal(planFromPrice({ lookup_key: "autre_prix" }), null);
  assert.equal(isLiveKey("sk_live_abc"), true);
  assert.equal(isLiveKey("sk_test_abc"), false);
});

test("encodage des paramètres Stripe (objets et listes)", () => {
  assert.equal(
    formEncode({ mode: "subscription", line_items: [{ price: "p_1", quantity: 1 }], metadata: { order_id: "o 1" }, skip: undefined }),
    "mode=subscription&line_items%5B0%5D%5Bprice%5D=p_1&line_items%5B0%5D%5Bquantity%5D=1&metadata%5Border_id%5D=o%201",
  );
});

// ---------- Signature des webhooks ----------

test("signature Stripe : acceptée seulement si elle est exacte et récente", async () => {
  const secret = "whsec_test_secret";
  const payload = '{"id":"evt_1","type":"invoice.paid"}';
  const now = 1_800_000_000;
  const sig = await hmacSha256Hex(secret, `${now}.${payload}`);
  const header = `t=${now},v1=${sig}`;
  assert.equal(await verifyStripeSignature(payload, header, [secret], 300, now), true);
  // Deuxième secret (webhook Connect) : accepté aussi.
  assert.equal(await verifyStripeSignature(payload, header, ["whsec_autre", secret], 300, now), true);
  // Mauvais secret, message modifié, vieux message (rejeu), en-tête absent ou incomplet : refusés.
  assert.equal(await verifyStripeSignature(payload, header, ["whsec_autre"], 300, now), false);
  assert.equal(await verifyStripeSignature(payload.replace("evt_1", "evt_2"), header, [secret], 300, now), false);
  assert.equal(await verifyStripeSignature(payload, header, [secret], 300, now + 301), false);
  assert.equal(await verifyStripeSignature(payload, null, [secret], 300, now), false);
  assert.equal(await verifyStripeSignature(payload, `t=${now}`, [secret], 300, now), false);
  assert.equal(await verifyStripeSignature(payload, header, [], 300, now), false);
});

// ---------- Lecture des objets Stripe ----------

test("facture payée : montant encaissé, taxe au prorata, offre, carte, commande d'origine", () => {
  const s = invoiceSummary({
    id: "in_1",
    customer: "cus_1",
    subscription: { id: "sub_1", metadata: { user_id: "u1", order_id: "o1" }, items: { data: [] } },
    charge: { id: "ch_1", amount_refunded: 0, payment_method_details: { card: { fingerprint: "fp_1" } } },
    total: 2755,
    amount_paid: 2755,
    tax: 459,
    currency: "eur",
    billing_reason: "subscription_create",
    status_transitions: { paid_at: 1_800_000_000 },
    lines: { data: [{ amount: 2755, price: { lookup_key: "clips_ultra_month_2900" } }] },
  });
  assert.equal(s.invoice_id, "in_1");
  assert.equal(s.subscription, "sub_1");
  assert.equal(s.charge_id, "ch_1");
  assert.equal(s.order_id, "o1");
  assert.equal(s.user_id, "u1");
  assert.equal(s.tax, 459);
  assert.equal(s.plan, "ultra");
  assert.equal(s.interval, "month");
  assert.equal(s.card_fingerprint, "fp_1");
  assert.equal(s.paid_at, 1_800_000_000);
});

test("facture de changement de formule : l'offre retenue est la ligne positive", () => {
  const s = invoiceSummary({
    id: "in_2",
    total: 1000,
    amount_paid: 500, // le reste payé par le solde du client
    total_tax_amounts: [{ amount: 200 }],
    lines: {
      data: [
        { amount: -1200, price: { lookup_key: "clips_pro_month_1200" } },
        { amount: 2200, price: { lookup_key: "clips_ultra_month_2900" } },
      ],
    },
  });
  assert.equal(s.plan, "ultra");
  assert.equal(s.tax, 100); // taxe au prorata de ce qui a vraiment été payé
});

test("remboursements et contestations : montants cumulés", () => {
  assert.deepEqual(chargeSummary({ invoice: "in_1", amount_refunded: 1000 }), { kind: "charge", invoice_id: "in_1", amount_refunded: 1000 });
  assert.equal(disputedCents({ status: "needs_response", amount: 2755 }), 2755);
  assert.equal(disputedCents({ status: "won", amount: 2755 }), 0);
  assert.equal(disputedCents({ status: "warning_needs_response", amount: 2755 }), 0); // simple demande d'information
  assert.equal(chargeSummary({ invoice: "in_1", amount_refunded: 0 }, { status: "lost", amount: 2755 }).disputed, 2755);
});

test("abonnement et compte de versement", () => {
  const sub = subscriptionSummary({
    id: "sub_1", customer: "cus_1", status: "active", metadata: { user_id: "u1" }, current_period_end: 1, cancel_at_period_end: false,
    items: { data: [{ price: { metadata: { plan: "pro", interval: "year" } } }] },
  });
  assert.equal(sub.plan, "pro");
  assert.equal(sub.interval, "year");
  // Versements possibles seulement si Stripe a activé les virements vers ce compte.
  assert.equal(accountSummary({ id: "acct_1", payouts_enabled: true, capabilities: { transfers: "pending" } }).payouts_enabled, false);
  assert.equal(accountSummary({ id: "acct_1", payouts_enabled: true, capabilities: { transfers: "active" } }).payouts_enabled, true);
});

// ---------- Site ----------

test("code : même normalisation que la base, forme vérifiée", () => {
  assert.equal(normalizeCode("Léa-Clips 2"), "LEACLIPS2");
  assert.equal(normalizeCode("  été_2027 "), "ETE2027");
  assert.equal(codeShapeOk("LEA1"), true);
  assert.equal(codeShapeOk("ABC"), false);
  assert.equal(codeShapeOk("12345"), false);
  assert.equal(codeShapeOk("A".repeat(17)), false);
  assert.equal(shareLink("https://exemple.fr", "LEACLIPS"), "https://exemple.fr/offres?code=LEACLIPS");
});

test("conditions et tableau de bord lus depuis la base", () => {
  assert.deepEqual(conditionsFromRow(null), DEFAULT_CONDITIONS);
  assert.equal(conditionsFromRow({ commission_bps: 2000 }).commissionBps, 2000);
  const d = dashboardFromRow({
    eligible: true,
    conditions: { discount_bps: 500 },
    creator: {
      code: "LEACLIPS", code_status: "active", customers: 2, sales: 3,
      totals: { earned: 1200, pending: 413, validated: 0, available: 787, paid: 0 },
      payout_account: { connected: true, payouts_enabled: true },
      commissions: [{ created_at: "2026-11-24T10:00:00Z", kind: "sale", amount_cents: 413, status: "pending" }],
      payouts: [],
    },
  });
  assert.equal(d.creator?.totals.available, 787);
  assert.equal(d.creator?.commissions[0].amountCents, 413);
  assert.equal(dashboardFromRow({ eligible: false, creator: null }).creator, null);
});

// ---------- Garde-fous de sécurité vérifiés dans le code ----------

test("aucune clé secrète ni appel direct à Stripe depuis le site", () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(f)) files.push(p);
    }
  };
  walk(new URL("../src", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
  assert.ok(files.length > 50, "fichiers du site trouvés");
  for (const f of files) {
    const s = readFileSync(f, "utf8");
    assert.ok(!/sk_(live|test)_|STRIPE_SECRET|api\.stripe\.com|whsec_/.test(s), `secret ou appel Stripe dans ${f}`);
  }
});

test("le navigateur n'envoie jamais de montant : la commande est préparée par la base", () => {
  const billing = read("supabase/functions/billing/index.ts");
  assert.match(billing, /billing_preparer_commande/);
  assert.doesNotMatch(billing, /body\.(amount|price|discount|creator|commission)/);
  // Ce que le site envoie au paiement : l'offre, la période, le texte du code et la langue, rien d'autre.
  const site = read("src/lib/cloud-creator.ts");
  assert.match(site, /\{ action: "checkout", plan, interval, code, locale: getUiLanguage\(\) \}/);
});

test("webhook : signature vérifiée avant toute lecture, objets relus chez Stripe", () => {
  const hook = read("supabase/functions/stripe-webhook/index.ts");
  assert.ok(hook.indexOf("verifyStripeSignature(") < hook.indexOf("JSON.parse(raw)"), "signature vérifiée avant de lire le message");
  assert.match(hook, /stripe_traiter_evenement/);
  assert.match(hook, /stripe<Obj>\("GET", `\/v1\/invoices\//);
  const config = read("supabase/config.toml");
  assert.match(config, /\[functions\.stripe-webhook\]\s*\nverify_jwt = false/);
});

test("base : tables financières fermées au site, fonctions serveur réservées à la clé secrète", () => {
  const sql = read("supabase/migrations/20261124180000_programme_createur.sql");
  assert.match(sql, /execute format\('revoke all on public\.%I from anon, authenticated', t\)/);
  assert.doesNotMatch(sql, /create policy/i);
  for (const fn of ["stripe_traiter_evenement", "billing_preparer_commande", "creator_demander_versement", "creator_resultat_versement"]) {
    assert.match(sql, new RegExp(`'${fn}\\(`), `${fn} listée dans les droits`);
  }
  // Un événement n'est appliqué qu'une fois, dans la même transaction que ses effets.
  assert.match(sql, /insert into public\.stripe_events[^;]*on conflict \(id\) do nothing/);
  // Une facture ne donne qu'une commission de vente.
  assert.match(sql, /creator_commissions_facture on public\.creator_commissions \(stripe_invoice_id\) where kind = 'sale'/);
  // Journal d'audit non modifiable.
  assert.match(sql, /create trigger program_audit_fige before update or delete on public\.program_audit/);
});

test("versements : jamais deux virements pour un même versement, argent réel verrouillé", () => {
  const fn = read("supabase/functions/creator/index.ts");
  assert.match(fn, /transfer_group: group/);
  assert.match(fn, /`payout-\$\{payoutId\}`/);
  const stripe = read("supabase/functions/_shared/stripe.ts");
  assert.match(stripe, /CREATOR_PAYOUTS_LIVE_ENABLED/);
  assert.match(stripe, /BILLING_LIVE_ENABLED/);
});
