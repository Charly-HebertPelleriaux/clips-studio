/** Messages et vérifications des comptes (sans dépendance : testés dans tests/auth.test.ts). */

/** Traduit les erreurs de Supabase Auth en messages clairs. */
export function authErrorMessage(error: { message?: string; status?: number; code?: string } | null): string {
  const text = `${error?.code ?? ""} ${error?.message ?? ""}`.toLowerCase();
  if (error?.status === 429 || text.includes("rate limit")) {
    return "Trop de demandes de lien pour le moment. Réessayez dans une heure (limite du service d'e-mail de test).";
  }
  if (text.includes("not authorized") || text.includes("not_authorized")) {
    return "Pendant la phase de test, seules les adresses de l'équipe du projet peuvent recevoir un lien.";
  }
  if (text.includes("expired") || text.includes("otp_expired")) {
    return "Ce lien a expiré ou a déjà servi. Demandez-en un nouveau.";
  }
  if (text.includes("email_address_invalid") || (text.includes("invalid") && text.includes("email address"))) {
    return "Cette adresse e-mail n'est pas valide.";
  }
  if (text.includes("fetch") || text.includes("network")) {
    return "Connexion impossible au service de comptes. Vérifiez votre connexion Internet.";
  }
  return "La connexion a échoué. Réessayez dans un instant.";
}

/** Vérification simple d'une adresse e-mail avant l'envoi. */
export function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());
}
