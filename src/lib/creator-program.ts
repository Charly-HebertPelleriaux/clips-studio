/**
 * Programme créateur et paiement : règles d'affichage (aucune règle de sécurité ici).
 *
 * Tout ce qui compte (statut Ultra, code valide, réduction, commission, attribution, versements)
 * est vérifié par la BASE et les fonctions serveur : le site ne fait que présenter les chiffres
 * qu'elles renvoient et éviter une demande vouée au refus. Doc : clipia-34-programme-createur.md.
 */
import { uiLocale } from "../i18n";

/**
 * Paiement et programme créateur visibles sur le site ? Interrupteur PUBLIC (.env.local et
 * Cloudflare) : tant qu'il n'est pas à « true », le site reste exactement comme avant (offres
 * payantes « Bientôt disponibles », pas de partie « Programme créateur »).
 */
export const billingEnabled = process.env.NEXT_PUBLIC_BILLING_ENABLED === "true";

/** Conditions du programme (table program_settings, lues par programme_conditions). */
export interface ProgramConditions {
  discountBps: number;
  discountMonths: number;
  commissionBps: number;
  commissionMonths: number;
  holdDays: number;
  payoutMinCents: number;
  eligiblePlans: string[];
  open: boolean;
  termsVersion: string;
}

/** Valeurs à la mise en place (migration 20261124180000), en attendant celles de la base. */
export const DEFAULT_CONDITIONS: ProgramConditions = {
  discountBps: 500,
  discountMonths: 12,
  commissionBps: 1500,
  commissionMonths: 12,
  holdDays: 30,
  payoutMinCents: 5000,
  eligiblePlans: ["pro", "ultra"],
  open: true,
  termsVersion: "2026-11-24",
};

const num = (v: unknown, fallback: number) => (v === undefined || v === null || !Number.isFinite(Number(v)) ? fallback : Number(v));

export function conditionsFromRow(row: Record<string, unknown> | null | undefined): ProgramConditions {
  const d = DEFAULT_CONDITIONS;
  if (!row) return d;
  return {
    discountBps: num(row.discount_bps, d.discountBps),
    discountMonths: num(row.discount_months, d.discountMonths),
    commissionBps: num(row.commission_bps, d.commissionBps),
    commissionMonths: num(row.commission_months, d.commissionMonths),
    holdDays: num(row.hold_days, d.holdDays),
    payoutMinCents: num(row.payout_min_cents, d.payoutMinCents),
    eligiblePlans: Array.isArray(row.eligible_plans) ? row.eligible_plans.map(String) : d.eligiblePlans,
    open: row.program_open === undefined ? d.open : Boolean(row.program_open),
    termsVersion: typeof row.terms_version === "string" ? row.terms_version : d.termsVersion,
  };
}

/** « Léa-Clips 2 » → « LEACLIPS2 » (même règle que la base : programme_normaliser_code). */
export function normalizeCode(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

/** Le code a-t-il la bonne forme ? (4 à 16 lettres ou chiffres, au moins une lettre.) Réservés : vérifiés par la base. */
export const codeShapeOk = (code: string) => /^[A-Z0-9]{4,16}$/.test(code) && /[A-Z]/.test(code);

/** 500 → « 5 % », 1250 → « 12,5 % ». */
export function formatPercent(bps: number): string {
  return new Intl.NumberFormat(uiLocale(), { style: "percent", maximumFractionDigits: 2 }).format(bps / 10000);
}

/** 2755 → « 27,55 € », 5000 → « 50 € ». */
export function formatEuros(cents: number): string {
  const round = cents % 100 === 0;
  return new Intl.NumberFormat(uiLocale(), {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: round ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

/** Lien à partager : la page des offres avec le code déjà saisi. */
export const shareLink = (origin: string, code: string) => `${origin}/offres?code=${encodeURIComponent(code)}`;

/** Code reçu par un lien (?code=…) : gardé pour cet onglet, seulement pour préremplir le paiement. */
const CODE_KEY = "clips.creatorCode";
export function rememberCode(raw: string | null | undefined): void {
  const code = normalizeCode(raw ?? "");
  if (!codeShapeOk(code)) return;
  try {
    sessionStorage.setItem(CODE_KEY, code);
  } catch {
    /* navigation privée stricte : sans effet */
  }
}
export function rememberedCode(): string {
  try {
    return sessionStorage.getItem(CODE_KEY) ?? "";
  } catch {
    return "";
  }
}

// ---------- Tableau de bord du créateur (mon_programme_createur) ----------

export type CommissionStatus = "pending" | "review" | "validated" | "available" | "paid" | "cancelled";
export type PayoutStatus = "requested" | "processing" | "paid" | "failed" | "cancelled" | "reversed";
export type CodeStatus = "active" | "pending_review" | "paused_plan" | "disabled";

export interface CommissionLine {
  createdAt: number;
  kind: "sale" | "clawback" | "adjustment";
  plan: string | null;
  interval: string | null;
  baseHtCents: number;
  amountCents: number;
  status: CommissionStatus;
  availableAt: number;
}

export interface PayoutLine {
  requestedAt: number;
  processedAt: number | null;
  amountCents: number;
  status: PayoutStatus;
}

export interface CreatorState {
  code: string;
  codeStatus: CodeStatus;
  payoutsSuspended: boolean;
  account: { connected: boolean; payoutsEnabled: boolean; detailsSubmitted: boolean; requirementsDue: number };
  customers: number;
  sales: number;
  totals: { earned: number; pending: number; validated: number; available: number; paid: number };
  canRequestPayout: boolean;
  payoutBlocker: string | null;
  commissions: CommissionLine[];
  payouts: PayoutLine[];
}

export interface ProgramDashboard {
  eligible: boolean;
  conditions: ProgramConditions;
  creator: CreatorState | null;
}

const time = (v: unknown) => (v ? Date.parse(String(v)) : NaN);

export function dashboardFromRow(row: Record<string, any>): ProgramDashboard { // eslint-disable-line @typescript-eslint/no-explicit-any
  const c = row?.creator;
  return {
    eligible: Boolean(row?.eligible),
    conditions: conditionsFromRow(row?.conditions),
    creator: c
      ? {
          code: String(c.code ?? ""),
          codeStatus: (c.code_status ?? "active") as CodeStatus,
          payoutsSuspended: Boolean(c.payouts_suspended),
          account: {
            connected: Boolean(c.payout_account?.connected),
            payoutsEnabled: Boolean(c.payout_account?.payouts_enabled),
            detailsSubmitted: Boolean(c.payout_account?.details_submitted),
            requirementsDue: num(c.payout_account?.requirements_due, 0),
          },
          customers: num(c.customers, 0),
          sales: num(c.sales, 0),
          totals: {
            earned: num(c.totals?.earned, 0),
            pending: num(c.totals?.pending, 0),
            validated: num(c.totals?.validated, 0),
            available: num(c.totals?.available, 0),
            paid: num(c.totals?.paid, 0),
          },
          canRequestPayout: Boolean(c.can_request_payout),
          payoutBlocker: c.payout_blocker ?? null,
          commissions: (Array.isArray(c.commissions) ? c.commissions : []).map((x: Record<string, unknown>) => ({
            createdAt: time(x.created_at),
            kind: (x.kind ?? "sale") as CommissionLine["kind"],
            plan: (x.plan as string) ?? null,
            interval: (x.billing_interval as string) ?? null,
            baseHtCents: num(x.base_ht_cents, 0),
            amountCents: num(x.amount_cents, 0),
            status: (x.status ?? "pending") as CommissionStatus,
            availableAt: time(x.available_at),
          })),
          payouts: (Array.isArray(c.payouts) ? c.payouts : []).map((x: Record<string, unknown>) => ({
            requestedAt: time(x.requested_at),
            processedAt: x.processed_at ? time(x.processed_at) : null,
            amountCents: num(x.amount_cents, 0),
            status: (x.status ?? "requested") as PayoutStatus,
          })),
        }
      : null,
  };
}
