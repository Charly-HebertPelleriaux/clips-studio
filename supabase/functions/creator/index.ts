/**
 * Fonction serveur « creator » : versements aux créateurs avec Stripe Connect (comptes Express).
 *
 * Stripe vérifie l'identité du créateur et garde ses coordonnées bancaires : Clips Studio ne voit
 * et ne stocke jamais d'IBAN ni de pièce d'identité, seulement l'identifiant du compte Stripe.
 *
 * Actions (corps JSON, compte connecté obligatoire) :
 * - « connect »   : crée le compte de versement (une fois) et renvoie le lien d'inscription Stripe ;
 * - « dashboard » : lien vers l'espace Stripe du créateur (coordonnées, virements reçus) ;
 * - « refresh »   : relit l'état du compte chez Stripe (après l'inscription) ;
 * - « payout »    : demande de versement (seuil, période de sécurité et suspensions vérifiés par la base) ;
 * - « admin-payout » { payout_id } : administration seulement, approuve ou relance un versement.
 *
 * Le montant d'un virement est toujours calculé par la base à partir des commissions disponibles.
 */
import { createAdminClient } from "npm:@supabase/server@1.9.2/core";
import { connectedUser } from "../_shared/account.ts";
import { corsHeaders, json, precheck, tooManyForUser } from "../_shared/http.ts";
import { accountSummary } from "../_shared/stripe-core.ts";
import { payoutsAllowed, stripe, stripeConfigured, StripeError } from "../_shared/stripe.ts";

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Virement Stripe pour un versement préparé par la base. */
async function transfer(payoutId: string, adminId: string | null): Promise<{ ok: boolean; code?: string }> {
  const admin = createAdminClient();
  if (!payoutsAllowed()) return { ok: false, code: "versements-reels-fermes" };
  const { data: start, error } = await admin.rpc("creator_demarrer_versement", { p_payout: payoutId, p_admin: adminId });
  if (error) throw new Error(`creator_demarrer_versement : ${error.message}`);
  if (!start?.ok) return { ok: false, code: start?.error ?? "refus" };
  const group = `payout_${payoutId}`;
  // Relance après une panne : le virement a peut-être déjà été fait. On le cherche avant d'en créer
  // un (jamais deux virements pour un même versement).
  const existing = await stripe<{ data: Obj[] }>("GET", "/v1/transfers", { transfer_group: group, limit: 1 });
  if (existing.data[0]) {
    await admin.rpc("creator_resultat_versement", { p_payout: payoutId, p_transfer: existing.data[0].id, p_ok: true, p_reason: null });
    return { ok: true };
  }
  try {
    const tr = await stripe<Obj>("POST", "/v1/transfers", {
      amount: Number(start.amount_cents),
      currency: "eur",
      destination: start.stripe_account_id,
      transfer_group: group,
      description: "Commissions Clips Studio",
      metadata: { payout_id: payoutId },
    }, `payout-${payoutId}`);
    await admin.rpc("creator_resultat_versement", { p_payout: payoutId, p_transfer: tr.id, p_ok: true, p_reason: null });
    return { ok: true };
  } catch (e) {
    // Refus clair de Stripe (solde insuffisant, compte restreint…) : versement échoué, commissions
    // de nouveau disponibles. Panne réseau : le versement reste « en cours » ; le webhook
    // transfer.created ou une relance par l'administration le terminera (même clé d'idempotence).
    if (e instanceof StripeError && e.status >= 400 && e.status < 500 && e.code !== "idempotency_error" && e.status !== 409) {
      await admin.rpc("creator_resultat_versement", { p_payout: payoutId, p_transfer: null, p_ok: false, p_reason: e.message });
      return { ok: false, code: "virement-refuse" };
    }
    throw e;
  }
}

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  const headers = corsHeaders(origin);
  const refused = precheck(req, headers, { maxPerMinute: 20, tooManyMessage: "Trop de demandes, réessayez dans une minute." });
  if (refused) return refused;

  const userId = await connectedUser(req);
  if (!userId) return json({ error: "Connectez-vous pour continuer.", code: "auth" }, 401, headers);
  if (tooManyForUser(userId, 10)) return json({ error: "Trop de demandes, réessayez dans une minute." }, 429, headers);
  if (!stripeConfigured()) return json({ error: "Les versements ne sont pas encore ouverts.", code: "stripe-off" }, 503, headers);

  let body: Obj;
  try {
    const raw = await req.text();
    if (raw.length > 1_000) return json({ error: "Demande trop longue." }, 413, headers);
    body = JSON.parse(raw);
  } catch {
    return json({ error: "Demande illisible." }, 400, headers);
  }
  const admin = createAdminClient();
  const site = origin!;

  try {
    if (body.action === "admin-payout") {
      const { data: isAdmin } = await admin.rpc("programme_est_admin", { p_uid: userId });
      if (isAdmin !== true) return json({ error: "Accès réservé.", code: "admin" }, 403, headers);
      if (typeof body.payout_id !== "string" || !/^[0-9a-f-]{36}$/.test(body.payout_id)) return json({ error: "Versement inconnu." }, 400, headers);
      const r = await transfer(body.payout_id, userId);
      return json(r, r.ok ? 200 : 409, headers);
    }

    const { data: info } = await admin.rpc("creator_info_versement", { p_uid: userId });
    if (!info?.creator_id) return json({ error: "Créez d'abord votre code créateur.", code: "pas-createur" }, 403, headers);
    let account: string | null = info.stripe_account_id ?? null;

    if (body.action === "connect") {
      if (!account) {
        const created = await stripe<Obj>("POST", "/v1/accounts", {
          type: "express",
          country: "FR",
          capabilities: { transfers: { requested: true } },
          business_profile: { product_description: "Créateur partenaire du programme Clips Studio" },
          metadata: { user_id: userId, creator_id: info.creator_id },
        }, `connect-${info.creator_id}`);
        await admin.rpc("creator_lier_compte_stripe", { p_uid: userId, p_account: created.id });
        const { data: again } = await admin.rpc("creator_info_versement", { p_uid: userId });
        account = again?.stripe_account_id ?? created.id;
      }
      const link = await stripe<Obj>("POST", "/v1/account_links", {
        account,
        type: "account_onboarding",
        refresh_url: `${site}/parametres?versements=relancer#createur`,
        return_url: `${site}/parametres?versements=retour#createur`,
      });
      return json({ url: link.url }, 200, headers);
    }

    if (!account) return json({ error: "Configurez d'abord vos versements.", code: "pas-de-compte" }, 409, headers);

    if (body.action === "refresh") {
      const s = accountSummary(await stripe<Obj>("GET", `/v1/accounts/${account}`));
      await admin.rpc("creator_maj_compte", {
        p_account: account, p_payouts_enabled: s.payouts_enabled, p_details_submitted: s.details_submitted, p_due: s.requirements_due,
      });
      return json({ payouts_enabled: s.payouts_enabled, details_submitted: s.details_submitted }, 200, headers);
    }

    if (body.action === "dashboard") {
      const link = await stripe<Obj>("POST", `/v1/accounts/${account}/login_links`);
      return json({ url: link.url }, 200, headers);
    }

    if (body.action === "payout") {
      const { data: req0, error } = await admin.rpc("creator_demander_versement", { p_uid: userId });
      if (error) throw new Error(`creator_demander_versement : ${error.message}`);
      if (!req0?.ok) return json({ ok: false, code: req0?.error ?? "refus" }, 409, headers);
      // Signal à vérifier ou réglage « versements validés à la main » : l'administration décide.
      if (req0.review) return json({ ok: true, status: "requested" }, 200, headers);
      const r = await transfer(req0.payout_id, null);
      return json({ ...r, status: r.ok ? "paid" : "failed" }, r.ok ? 200 : 409, headers);
    }

    return json({ error: "Action inconnue." }, 400, headers);
  } catch (e) {
    console.error("creator", body.action, e instanceof Error ? e.message : e);
    return json({ error: "Service momentanément indisponible. Réessayez dans un instant." }, 502, headers);
  }
});
