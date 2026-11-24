/**
 * Appels à l'API Stripe depuis les fonctions serveur (sans bibliothèque : fetch suffit).
 * La clé secrète reste dans les secrets Supabase (STRIPE_SECRET_KEY) ; elle n'est jamais envoyée au site.
 *
 * Garde-fous « argent réel » : avec une clé de production (sk_live_…), le paiement et les versements
 * restent refusés tant que BILLING_LIVE_ENABLED / CREATOR_PAYOUTS_LIVE_ENABLED ne valent pas « true ».
 * En mode test (sk_test_…), aucun argent réel ne circule.
 */
import { formEncode, isLiveKey, STRIPE_API_VERSION } from "./stripe-core.ts";

const KEY = Deno.env.get("STRIPE_SECRET_KEY") ?? "";

export const stripeConfigured = () => KEY.length > 0;
export const stripeLive = () => isLiveKey(KEY);
/** Paiements réels autorisés ? (toujours oui en mode test) */
export const billingAllowed = () => stripeConfigured() && (!stripeLive() || Deno.env.get("BILLING_LIVE_ENABLED") === "true");
/** Versements réels aux créateurs autorisés ? (toujours oui en mode test, l'argent y est fictif) */
export const payoutsAllowed = () => stripeConfigured() && (!stripeLive() || Deno.env.get("CREATOR_PAYOUTS_LIVE_ENABLED") === "true");

export class StripeError extends Error {
  constructor(readonly status: number, readonly code: string | undefined, message: string) {
    super(message);
  }
}

/** Appel à l'API (version figée). `idempotencyKey` : une même demande répétée ne crée rien de plus. */
export async function stripe<T = Record<string, unknown>>(
  method: "GET" | "POST",
  path: string,
  params: Record<string, unknown> = {},
  idempotencyKey?: string,
): Promise<T> {
  const query = method === "GET" && Object.keys(params).length ? `?${formEncode(params)}` : "";
  const headers: Record<string, string> = {
    Authorization: `Bearer ${KEY}`,
    "Stripe-Version": STRIPE_API_VERSION,
  };
  if (method === "POST") headers["Content-Type"] = "application/x-www-form-urlencoded";
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  const res = await fetch(`https://api.stripe.com${path}${query}`, {
    method,
    headers,
    body: method === "POST" ? formEncode(params) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = (body as { error?: { code?: string; message?: string } }).error;
    throw new StripeError(res.status, err?.code, err?.message ?? `Stripe ${res.status}`);
  }
  return body as T;
}
