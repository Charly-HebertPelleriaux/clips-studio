/**
 * Appels du site pour le paiement et le programme créateur : fonctions de la base (RPC) et
 * fonctions serveur « billing » et « creator ». Le site n'envoie jamais de montant ni d'identifiant
 * de créateur : seulement l'offre choisie, la période et le texte du code.
 */
import { functionHeaders, functionUrl } from "@/lib/ai/config";
import { getSupabase } from "@/lib/auth/client";
import { conditionsFromRow, dashboardFromRow, type ProgramConditions, type ProgramDashboard } from "@/lib/creator-program";
import { getUiLanguage } from "@/i18n";

/** Refus expliqué par un code (« code-invalide », « seuil »…), traduit par l'écran. */
export class ProgramError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

function client() {
  const supabase = getSupabase();
  if (!supabase) throw new ProgramError("not-configured");
  return supabase;
}

/** Erreur de la base → code compréhensible (fonction absente : migration pas encore lancée). */
function toError(error: { message?: string; code?: string }): ProgramError {
  const m = error.message ?? "";
  if (error.code === "PGRST202" || error.code === "42883" || /could not find the function/i.test(m)) return new ProgramError("not-ready");
  if (m === "auth") return new ProgramError("auth");
  if (m === "admin") return new ProgramError("admin");
  if (/fetch|network|failed to/i.test(m)) return new ProgramError("network");
  return new ProgramError(m || "generic");
}

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await client().rpc(fn, args);
  if (error) throw toError(error);
  return data as T;
}

// ---------- Fonctions de la base ----------

export async function fetchConditions(): Promise<ProgramConditions> {
  return conditionsFromRow(await rpc<Record<string, unknown>>("programme_conditions"));
}

export async function fetchDashboard(): Promise<ProgramDashboard> {
  return dashboardFromRow(await rpc<Record<string, unknown>>("mon_programme_createur"));
}

/** « libre », « pris », « reserve », « invalide » ou « trop-de-tentatives ». */
export async function checkCode(code: string): Promise<string> {
  const r = await rpc<{ state: string }>("code_createur_disponible", { p_code: code });
  return r.state;
}

export async function createCode(code: string, termsVersion: string): Promise<{ code: string; status: string }> {
  const r = await rpc<{ ok: boolean; error?: string; code: string; status: string }>("creer_code_createur", { p_code: code, p_terms_version: termsVersion });
  if (!r.ok) throw new ProgramError(r.error ?? "generic");
  return r;
}

export interface CodePreview {
  code: string;
  discountBps: number;
  discountMonths: number;
  priceCents: number;
  discountedCents: number;
}

/** Aperçu de la réduction (le serveur refait toutes les vérifications au paiement). */
export async function previewCode(code: string, plan: string, interval: "month" | "year"): Promise<CodePreview> {
  const r = await rpc<Record<string, unknown>>("apercu_code_createur", { p_code: code, p_plan: plan, p_interval: interval });
  if (!r.ok) throw new ProgramError(String(r.error ?? "generic"));
  return {
    code: String(r.code),
    discountBps: Number(r.discount_bps),
    discountMonths: Number(r.discount_months),
    priceCents: Number(r.price_cents),
    discountedCents: Number(r.discounted_cents),
  };
}

export const isAdmin = async (): Promise<boolean> => (await rpc<boolean>("suis_admin")) === true;

// ---------- Fonctions serveur (Stripe) ----------

async function callFunction<T>(name: "billing" | "creator", body: Record<string, unknown>): Promise<T> {
  let res: Response;
  try {
    res = await fetch(functionUrl(name), {
      method: "POST",
      headers: { ...(await functionHeaders()), "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ProgramError("network");
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || data.ok === false) throw new ProgramError(String(data.code ?? (res.status === 401 ? "auth" : res.status === 404 ? "not-ready" : "generic")));
  return data as T;
}

/** Ouvre la page de paiement Stripe (la commande est préparée par le serveur). */
export async function startCheckout(plan: "pro" | "ultra", interval: "month" | "year", code: string): Promise<void> {
  const { url } = await callFunction<{ url: string }>("billing", { action: "checkout", plan, interval, code, locale: getUiLanguage() });
  window.location.assign(url);
}

/** Espace client Stripe : formule, carte, factures, résiliation. */
export async function openBillingPortal(): Promise<void> {
  const { url } = await callFunction<{ url: string }>("billing", { action: "portal" });
  window.location.assign(url);
}

/** Inscription Stripe Connect (identité et coordonnées bancaires saisies chez Stripe). */
export async function connectPayouts(): Promise<void> {
  const { url } = await callFunction<{ url: string }>("creator", { action: "connect" });
  window.location.assign(url);
}

export async function openPayoutDashboard(): Promise<void> {
  const { url } = await callFunction<{ url: string }>("creator", { action: "dashboard" });
  window.open(url, "_blank", "noopener");
}

export const refreshPayoutAccount = () => callFunction<{ payouts_enabled: boolean }>("creator", { action: "refresh" });

/** Demande de versement : « paid » (virement fait), « requested » (vérification par l'équipe). */
export async function requestPayout(): Promise<"paid" | "requested"> {
  const r = await callFunction<{ status: "paid" | "requested" }>("creator", { action: "payout" });
  return r.status;
}

// ---------- Administration ----------

export const adminOverview = () => rpc<Record<string, any>>("admin_programme"); // eslint-disable-line @typescript-eslint/no-explicit-any
export const adminUpdateSettings = (p: Record<string, unknown>) => rpc<Record<string, unknown>>("admin_programme_parametres", { p });
export const adminSetCodeStatus = (codeId: string, status: "active" | "disabled", reason: string) =>
  rpc<void>("admin_code_statut", { p_code: codeId, p_status: status, p_reason: reason });
export const adminSuspendPayouts = (creatorId: string, suspend: boolean, reason: string) =>
  rpc<void>("admin_suspendre_versements", { p_creator: creatorId, p_suspend: suspend, p_reason: reason });
export const adminReviewCommission = (id: number, approve: boolean, note: string) =>
  rpc<void>("admin_revoir_commission", { p_id: id, p_approve: approve, p_note: note });
export const adminResolveFlag = (id: number, status: "dismissed" | "confirmed", note: string) =>
  rpc<void>("admin_alerte", { p_id: id, p_status: status, p_note: note });
export const adminCancelPayout = (id: string, note: string) => rpc<void>("admin_annuler_versement", { p_payout: id, p_note: note });
export const adminReservedCode = (code: string, add: boolean) => rpc<void>("admin_code_reserve", { p_code: code, p_add: add });
/** Approuve (ou relance) un versement : virement Stripe fait par la fonction serveur. */
export const adminApprovePayout = (payoutId: string) => callFunction<{ ok: boolean }>("creator", { action: "admin-payout", payout_id: payoutId });
