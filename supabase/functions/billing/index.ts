/**
 * Fonction serveur « billing » : paiement des abonnements Pro et Ultra avec Stripe Checkout (page
 * de paiement hébergée par Stripe : la carte bancaire ne passe jamais par Clips Studio).
 *
 * Actions (corps JSON, compte connecté obligatoire) :
 * - « checkout » { plan, interval, code? } : la BASE prépare la commande (prix lu dans « plans »,
 *   code créateur vérifié, réduction et commission figées, créateur enregistré AVANT le paiement),
 *   puis cette fonction ouvre la page de paiement Stripe. Le navigateur n'envoie ni montant ni
 *   identifiant de créateur : seulement l'offre, la période et le texte du code ;
 * - « portal » : espace client Stripe (changer de formule, carte, factures, résiliation).
 *
 * L'offre du compte n'est activée qu'à la réception du paiement confirmé (fonction stripe-webhook).
 */
import { connectedUser } from "../_shared/account.ts";
import { corsHeaders, json, precheck, tooManyForUser } from "../_shared/http.ts";
import { couponId, priceLookupKey, type Interval, type Plan } from "../_shared/stripe-core.ts";
import { billingAllowed, stripe, StripeError } from "../_shared/stripe.ts";
import { createAdminClient } from "npm:@supabase/server@1.9.2/core";

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Stripe Tax (0,5 % par transaction) : seulement si le porteur l'active. Prix affichés TTC. */
const AUTOMATIC_TAX = Deno.env.get("STRIPE_AUTOMATIC_TAX") === "true";

/** Prix Stripe de l'offre (créé une fois, puis retrouvé par sa clé ; nouveau prix si le montant change). */
async function priceFor(plan: Plan, interval: Interval, cents: number, name: string): Promise<string> {
  const key = priceLookupKey(plan, interval, cents);
  const found = await stripe<{ data: Obj[] }>("GET", "/v1/prices", { lookup_keys: [key], active: true, limit: 1 });
  if (found.data[0]) return found.data[0].id;
  try {
    await stripe("POST", "/v1/products", { id: `clips_${plan}`, name: `Clips Studio ${name}`, metadata: { plan } }, `product-${plan}`);
  } catch (e) {
    if (!(e instanceof StripeError && e.code === "resource_already_exists")) throw e;
  }
  const price = await stripe<Obj>("POST", "/v1/prices", {
    product: `clips_${plan}`,
    unit_amount: cents,
    currency: "eur",
    recurring: { interval },
    lookup_key: key,
    tax_behavior: "inclusive",
    metadata: { plan, interval },
  }, `price-${key}`);
  return price.id;
}

/** Réduction du programme créateur (pourcentage, pendant N mois). */
async function couponFor(bps: number, months: number): Promise<string> {
  const cid = couponId(bps, months);
  try {
    await stripe("GET", `/v1/coupons/${cid}`);
    return cid;
  } catch (e) {
    if (!(e instanceof StripeError && e.status === 404)) throw e;
  }
  try {
    await stripe("POST", "/v1/coupons", {
      id: cid,
      percent_off: bps / 100,
      duration: "repeating",
      duration_in_months: months,
      name: `Code créateur −${bps / 100} %`,
    }, `coupon-${cid}`);
  } catch (e) {
    if (!(e instanceof StripeError && e.code === "resource_already_exists")) throw e;
  }
  return cid;
}

/** Client Stripe du compte (créé une seule fois ; aucune adresse e-mail envoyée par Clips Studio). */
async function customerFor(userId: string): Promise<string> {
  const admin = createAdminClient();
  const { data: existing } = await admin.rpc("billing_client", { p_uid: userId });
  if (typeof existing === "string" && existing) return existing;
  const customer = await stripe<Obj>("POST", "/v1/customers", { metadata: { user_id: userId } }, `customer-${userId}`);
  const { data: saved, error } = await admin.rpc("billing_enregistrer_client", { p_uid: userId, p_customer: customer.id });
  if (error) throw new Error(`billing_enregistrer_client : ${error.message}`);
  return String(saved ?? customer.id);
}

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  const headers = corsHeaders(origin);
  const refused = precheck(req, headers, { maxPerMinute: 20, tooManyMessage: "Trop de demandes, réessayez dans une minute." });
  if (refused) return refused;

  const userId = await connectedUser(req);
  if (!userId) return json({ error: "Connectez-vous pour continuer.", code: "auth" }, 401, headers);
  if (tooManyForUser(userId, 10)) return json({ error: "Trop de demandes, réessayez dans une minute." }, 429, headers);
  if (!billingAllowed()) return json({ error: "Le paiement n'est pas encore ouvert.", code: "billing-off" }, 503, headers);

  let body: Obj;
  try {
    const raw = await req.text();
    if (raw.length > 2_000) return json({ error: "Demande trop longue." }, 413, headers);
    body = JSON.parse(raw);
  } catch {
    return json({ error: "Demande illisible." }, 400, headers);
  }
  const site = origin!; // vérifiée par precheck (adresse autorisée)
  const admin = createAdminClient();

  try {
    if (body.action === "portal") {
      const { data: customer } = await admin.rpc("billing_client", { p_uid: userId });
      if (typeof customer !== "string" || !customer) return json({ error: "Aucun abonnement à gérer.", code: "pas-client" }, 404, headers);
      const session = await stripe<Obj>("POST", "/v1/billing_portal/sessions", { customer, return_url: `${site}/parametres#offre` });
      return json({ url: session.url }, 200, headers);
    }

    if (body.action !== "checkout") return json({ error: "Action inconnue." }, 400, headers);
    const plan = body.plan === "pro" || body.plan === "ultra" ? (body.plan as Plan) : null;
    const interval = body.interval === "month" || body.interval === "year" ? (body.interval as Interval) : null;
    const code = typeof body.code === "string" ? body.code.slice(0, 40) : "";
    if (!plan || !interval) return json({ error: "Offre inconnue.", code: "offre-inconnue" }, 400, headers);

    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
    const { data: order, error } = await admin.rpc("billing_preparer_commande", {
      p_uid: userId, p_plan: plan, p_interval: interval, p_code: code, p_ip: ip,
    });
    if (error) throw new Error(`billing_preparer_commande : ${error.message}`);
    if (!order?.ok) return json({ error: "Commande refusée.", code: order?.error ?? "refus" }, 409, headers);

    const customer = await customerFor(userId);
    const price = await priceFor(plan, interval, Number(order.price_cents), String(order.plan_name));
    const discount = Number(order.discount_bps) > 0 ? await couponFor(Number(order.discount_bps), Number(order.discount_months)) : null;
    const lang = body.locale === "en" ? "en" : "fr";

    const session = await stripe<Obj>("POST", "/v1/checkout/sessions", {
      mode: "subscription",
      customer,
      client_reference_id: userId,
      line_items: [{ price, quantity: 1 }],
      ...(discount ? { discounts: [{ coupon: discount }] } : {}),
      locale: lang,
      success_url: `${site}/offres?paiement=ok`,
      cancel_url: `${site}/offres?paiement=annule`,
      metadata: { order_id: order.order_id, user_id: userId },
      subscription_data: { metadata: { order_id: order.order_id, user_id: userId } },
      ...(AUTOMATIC_TAX ? { automatic_tax: { enabled: true }, customer_update: { address: "auto" }, billing_address_collection: "required" } : {}),
    }, `checkout-${order.order_id}`);

    await admin.rpc("billing_commande_session", { p_order: order.order_id, p_session: session.id, p_customer: customer });
    return json({ url: session.url }, 200, headers);
  } catch (e) {
    console.error("billing", e instanceof Error ? e.message : e);
    return json({ error: "Le paiement est momentanément indisponible. Réessayez dans un instant." }, 502, headers);
  }
});
