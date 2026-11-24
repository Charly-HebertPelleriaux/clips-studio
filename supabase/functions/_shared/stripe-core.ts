/**
 * Outils Stripe SANS dépendance et sans rien propre à Deno : utilisés par les fonctions serveur
 * (billing, creator, stripe-webhook) et vérifiés par les tests du site (tests/creator-program.test.ts).
 *
 * - encodage des paramètres au format attendu par l'API Stripe ;
 * - vérification de la signature des webhooks (HMAC SHA-256, comme la bibliothèque officielle) ;
 * - lecture des objets Stripe (facture, paiement, abonnement, compte) en un format simple, celui
 *   qu'attend la base (fonction stripe_traiter_evenement).
 *
 * Les montants sont TOUJOURS relus chez Stripe par le serveur : rien ne vient du navigateur.
 */

/** Version de l'API demandée à Stripe à chaque appel : la forme des objets ne change pas sans nous. */
export const STRIPE_API_VERSION = "2024-06-20";

type Params = Record<string, unknown>;

/** { a: { b: 1 }, c: [x, y] } → « a[b]=1&c[0]=x&c[1]=y » (valeurs nulles ignorées). */
export function formEncode(params: Params): string {
  const out: string[] = [];
  const add = (key: string, value: unknown) => {
    if (value === undefined || value === null) return;
    if (Array.isArray(value)) value.forEach((v, i) => add(`${key}[${i}]`, v));
    else if (typeof value === "object") for (const [k, v] of Object.entries(value as Params)) add(`${key}[${k}]`, v);
    else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
  };
  for (const [k, v] of Object.entries(params)) add(k, v);
  return out.join("&");
}

/** Clé de production (argent réel) ? */
export const isLiveKey = (key: string | undefined | null) => /^(sk|rk)_live_/.test(key ?? "");

// ---------- Signature des webhooks ----------

function hex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Comparaison en temps constant (la durée ne révèle pas où les textes diffèrent). */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(message)));
}

/**
 * En-tête « Stripe-Signature: t=…,v1=…,v1=… » vérifié avec l'un des secrets (webhook du compte,
 * webhook Connect). Refus si la date s'écarte de plus de `toleranceSeconds` (rejeu d'un vieux message).
 */
export async function verifyStripeSignature(
  payload: string,
  header: string | null,
  secrets: string[],
  toleranceSeconds = 300,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  if (!header || secrets.length === 0) return false;
  let timestamp = NaN;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const [k, v] = part.split("=", 2).map((s) => s.trim());
    if (k === "t") timestamp = Number(v);
    else if (k === "v1" && v) signatures.push(v);
  }
  if (!Number.isFinite(timestamp) || signatures.length === 0) return false;
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) return false;
  for (const secret of secrets) {
    const expected = await hmacSha256Hex(secret, `${timestamp}.${payload}`);
    if (signatures.some((s) => safeEqual(s, expected))) return true;
  }
  return false;
}

// ---------- Offres, prix et réductions ----------

export type Plan = "pro" | "ultra";
export type Interval = "month" | "year";

/** Clé du prix Stripe d'une offre : un nouveau prix est créé si le montant change dans « plans ». */
export const priceLookupKey = (plan: Plan, interval: Interval, cents: number) => `clips_${plan}_${interval}_${cents}`;

/** Réduction du code créateur (ex. 500 points de base sur 12 mois → « clips_createur_500_12m »). */
export const couponId = (bps: number, months: number) => `clips_createur_${bps}_${months}m`;

/** Prix d'abonnement → offre et période (métadonnées posées à la création, sinon clé du prix). */
export function planFromPrice(price: { lookup_key?: string | null; metadata?: Record<string, string> | null; recurring?: { interval?: string } | null } | null | undefined): { plan: Plan; interval: Interval } | null {
  if (!price) return null;
  const m = price.metadata ?? {};
  let plan = m.plan;
  let interval = m.interval ?? price.recurring?.interval;
  const k = /^clips_(pro|ultra)_(month|year)_/.exec(price.lookup_key ?? "");
  if (k) {
    plan ??= k[1];
    interval ??= k[2];
  }
  if ((plan === "pro" || plan === "ultra") && (interval === "month" || interval === "year")) return { plan, interval };
  return null;
}

/** Commission en centimes (arrondie au centime inférieur, comme la base). */
export const commissionCents = (baseHt: number, bps: number) => Math.floor((Math.max(0, baseHt) * bps) / 10000);

/** Prix après réduction (comme Stripe : remise arrondie au centime le plus proche). */
export const discountedCents = (price: number, bps: number) => price - Math.round((price * bps) / 10000);

// ---------- Lecture des objets Stripe ----------

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const id = (v: unknown): string | null => (typeof v === "string" ? v : v && typeof v === "object" && typeof (v as Obj).id === "string" ? (v as Obj).id : null);
const int = (v: unknown) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0);

/** Facture payée → données de la base (offre, montant encaissé, taxe, carte, commande d'origine). */
export function invoiceSummary(inv: Obj) {
  const sub = inv.subscription && typeof inv.subscription === "object" ? inv.subscription : null;
  const charge = inv.charge && typeof inv.charge === "object" ? inv.charge : null;
  const total = int(inv.total);
  const paid = int(inv.amount_paid);
  // Taxe de la facture (TVA si Stripe Tax est activé), au prorata de ce qui a été réellement payé.
  const taxTotal = inv.tax != null
    ? int(inv.tax)
    : Array.isArray(inv.total_taxes) ? inv.total_taxes.reduce((s: number, t: Obj) => s + int(t.amount), 0)
    : Array.isArray(inv.total_tax_amounts) ? inv.total_tax_amounts.reduce((s: number, t: Obj) => s + int(t.amount), 0) : 0;
  const tax = total > 0 ? Math.min(paid, Math.round((taxTotal * paid) / total)) : 0;
  // Offre : la ligne d'abonnement la plus chère (une facture de changement de formule contient
  // un avoir négatif pour l'ancienne offre et une ligne positive pour la nouvelle).
  const lines: Obj[] = inv.lines?.data ?? [];
  const best = lines
    .filter((l) => int(l.amount) > 0 && planFromPrice(l.price ?? l.pricing?.price_details))
    .sort((a, b) => int(b.amount) - int(a.amount))[0];
  const plan = planFromPrice(best?.price) ?? planFromPrice(sub?.items?.data?.[0]?.price);
  return {
    kind: "invoice_paid" as const,
    invoice_id: String(inv.id),
    customer: id(inv.customer),
    subscription: id(inv.subscription) ?? id(inv.parent?.subscription_details?.subscription),
    user_id: sub?.metadata?.user_id ?? inv.subscription_details?.metadata?.user_id ?? null,
    order_id: sub?.metadata?.order_id ?? inv.subscription_details?.metadata?.order_id ?? null,
    charge_id: id(inv.charge),
    amount_paid: paid,
    tax,
    currency: String(inv.currency ?? "eur"),
    plan: plan?.plan ?? null,
    interval: plan?.interval ?? null,
    billing_reason: inv.billing_reason ?? null,
    card_fingerprint: charge?.payment_method_details?.card?.fingerprint ?? null,
    amount_refunded: int(charge?.amount_refunded),
    paid_at: int(inv.status_transitions?.paid_at) || Math.floor(Date.now() / 1000),
  };
}

/** Montant contesté qui compte comme perdu : contestation ouverte ou perdue (pas une simple demande d'information). */
export function disputedCents(dispute: Obj | null | undefined): number {
  if (!dispute) return 0;
  return ["needs_response", "under_review", "lost"].includes(dispute.status) ? int(dispute.amount) : 0;
}

/** Paiement (remboursements cumulés, contestation) → données de la base. */
export function chargeSummary(charge: Obj, dispute?: Obj | null) {
  return {
    kind: "charge" as const,
    invoice_id: id(charge.invoice),
    amount_refunded: int(charge.amount_refunded),
    ...(dispute ? { disputed: disputedCents(dispute), dispute_status: String(dispute.status) } : {}),
  };
}

/** Abonnement → offre et statut. */
export function subscriptionSummary(sub: Obj) {
  const plan = planFromPrice(sub.items?.data?.[0]?.price);
  return {
    kind: "subscription" as const,
    subscription: String(sub.id),
    customer: id(sub.customer),
    user_id: sub.metadata?.user_id ?? null,
    plan: plan?.plan ?? null,
    interval: plan?.interval ?? null,
    status: String(sub.status),
    current_period_end: sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end ?? null,
    cancel_at_period_end: Boolean(sub.cancel_at_period_end),
  };
}

/** Compte Connect : versements possibles quand Stripe a vérifié l'identité et les coordonnées. */
export function accountSummary(acct: Obj) {
  return {
    kind: "account" as const,
    account_id: String(acct.id),
    payouts_enabled: Boolean(acct.payouts_enabled) && acct.capabilities?.transfers === "active",
    details_submitted: Boolean(acct.details_submitted),
    requirements_due: Array.isArray(acct.requirements?.currently_due) ? acct.requirements.currently_due.map(String) : [],
  };
}

/** Virement vers un créateur → versement concerné. */
export function transferSummary(tr: Obj) {
  return {
    kind: "transfer" as const,
    transfer_id: String(tr.id),
    payout_id: tr.metadata?.payout_id ?? null,
    reversed_cents: int(tr.amount_reversed),
  };
}
