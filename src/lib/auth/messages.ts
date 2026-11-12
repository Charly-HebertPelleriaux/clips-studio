/** Messages et vérifications des comptes (testés dans tests/auth.test.ts). */
import { t } from "../../i18n";

/** Traduit les erreurs de Supabase Auth en messages clairs. */
export function authErrorMessage(error: { message?: string; status?: number; code?: string } | null): string {
  const text = `${error?.code ?? ""} ${error?.message ?? ""}`.toLowerCase();
  if (error?.status === 429 || text.includes("rate limit")) {
    return t.login.errors.rateLimit;
  }
  if (text.includes("not authorized") || text.includes("not_authorized")) {
    return t.login.errors.notAuthorized;
  }
  if (text.includes("expired") || text.includes("otp_expired")) {
    return t.login.errors.expired;
  }
  if (text.includes("email_address_invalid") || (text.includes("invalid") && text.includes("email address"))) {
    return t.login.errors.invalidEmail;
  }
  if (text.includes("fetch") || text.includes("network")) {
    return t.login.errors.network;
  }
  return t.login.errors.generic;
}

/** Vérification simple d'une adresse e-mail avant l'envoi. */
export function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());
}
