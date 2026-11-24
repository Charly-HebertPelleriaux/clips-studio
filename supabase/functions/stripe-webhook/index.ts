/**
 * Fonction serveur « stripe-webhook » : reçoit les événements de Stripe (paiements, abonnements,
 * remboursements, contestations, comptes des créateurs, virements).
 *
 * Sécurité :
 * - signature vérifiée (STRIPE_WEBHOOK_SECRET, et STRIPE_CONNECT_WEBHOOK_SECRET pour les événements
 *   des comptes Connect) : un message qui ne vient pas de Stripe est refusé ;
 * - l'événement ne sert que d'ALERTE : l'objet concerné est RELU chez Stripe avec notre clé (montants,
 *   statut à jour), donc un message rejoué ou arrivé dans le désordre ne fausse rien ;
 * - chaque événement n'est appliqué qu'une fois (stripe_traiter_evenement, dans la base, dans la
 *   même transaction que ses effets). En cas d'erreur : réponse 500, Stripe renverra l'événement.
 *
 * Appelée par les serveurs de Stripe, pas par le site : ni compte ni origine à vérifier.
 */
import { createAdminClient } from "npm:@supabase/server@1.9.2/core";
import { accountSummary, chargeSummary, invoiceSummary, isLiveKey, subscriptionSummary, transferSummary, verifyStripeSignature } from "../_shared/stripe-core.ts";
import { stripe, stripeConfigured } from "../_shared/stripe.ts";

const SECRETS = [Deno.env.get("STRIPE_WEBHOOK_SECRET"), Deno.env.get("STRIPE_CONNECT_WEBHOOK_SECRET")].filter((s): s is string => Boolean(s));
const LIVE = isLiveKey(Deno.env.get("STRIPE_SECRET_KEY"));
const MAX_BODY = 1024 * 1024;

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

/** Données à transmettre à la base pour cet événement (null : événement ignoré). */
async function normalize(event: Obj): Promise<Obj | null> {
  const type: string = event.type;
  const obj: Obj = event.data?.object ?? {};
  if (type.startsWith("checkout.session.")) {
    const s = await stripe<Obj>("GET", `/v1/checkout/sessions/${obj.id}`);
    if (s.mode !== "subscription") return null;
    return {
      kind: "checkout",
      order_id: s.metadata?.order_id ?? null,
      user_id: s.client_reference_id ?? s.metadata?.user_id ?? null,
      customer: typeof s.customer === "string" ? s.customer : null,
      subscription: typeof s.subscription === "string" ? s.subscription : null,
      status: type === "checkout.session.expired" ? "expired" : "complete",
    };
  }
  if (type.startsWith("customer.subscription.")) {
    return subscriptionSummary(await stripe<Obj>("GET", `/v1/subscriptions/${obj.id}`));
  }
  if (type === "invoice.paid") {
    const inv = await stripe<Obj>("GET", `/v1/invoices/${obj.id}`, { expand: ["charge", "subscription"] });
    return invoiceSummary(inv);
  }
  if (type === "invoice.payment_failed") return { kind: "invoice_failed", invoice_id: String(obj.id) };
  if (type === "charge.refunded" || type === "charge.refund.updated") {
    const chargeId = type === "charge.refunded" ? obj.id : obj.charge;
    if (typeof chargeId !== "string") return null;
    const charge = await stripe<Obj>("GET", `/v1/charges/${chargeId}`);
    return charge.invoice ? chargeSummary(charge) : null;
  }
  if (type.startsWith("charge.dispute.")) {
    const dispute = await stripe<Obj>("GET", `/v1/disputes/${obj.id}`);
    const charge = await stripe<Obj>("GET", `/v1/charges/${typeof dispute.charge === "string" ? dispute.charge : dispute.charge?.id}`);
    return charge.invoice ? chargeSummary(charge, dispute) : null;
  }
  if (type === "account.updated") return accountSummary(await stripe<Obj>("GET", `/v1/accounts/${obj.id}`));
  if (type.startsWith("transfer.")) return transferSummary(await stripe<Obj>("GET", `/v1/transfers/${obj.id}`));
  return null;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return reply(405, { error: "Méthode non autorisée." });
  if (!stripeConfigured() || SECRETS.length === 0) return reply(503, { error: "Stripe n'est pas configuré." });
  const announced = Number(req.headers.get("content-length"));
  if (Number.isFinite(announced) && announced > MAX_BODY) return reply(413, { error: "Trop volumineux." });
  const raw = await req.text();
  if (raw.length > MAX_BODY) return reply(413, { error: "Trop volumineux." });
  if (!(await verifyStripeSignature(raw, req.headers.get("stripe-signature"), SECRETS))) {
    return reply(400, { error: "Signature invalide." });
  }

  let event: Obj;
  try {
    event = JSON.parse(raw);
  } catch {
    return reply(400, { error: "JSON invalide." });
  }
  // Un événement de test ne touche jamais une base branchée sur la production (et inversement).
  if (Boolean(event.livemode) !== LIVE) return reply(200, { result: "mode-different" });

  let data: Obj | null;
  try {
    data = await normalize(event);
  } catch (e) {
    console.error("stripe-webhook lecture", event.type, e instanceof Error ? e.message : e);
    return reply(500, { error: "Lecture chez Stripe impossible, nouvel essai attendu." });
  }
  if (!data) return reply(200, { result: "ignore" });

  const { data: result, error } = await createAdminClient().rpc("stripe_traiter_evenement", {
    p_id: String(event.id),
    p_type: String(event.type),
    p_livemode: Boolean(event.livemode),
    d: data,
  });
  if (error) {
    console.error("stripe-webhook base", event.type, error.message);
    return reply(500, { error: "Enregistrement impossible, nouvel essai attendu." });
  }
  console.log("stripe-webhook", event.type, result);
  return reply(200, { result });
});
