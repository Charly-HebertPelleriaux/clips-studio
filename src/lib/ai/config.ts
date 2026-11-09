/**
 * Adresse du projet Supabase et clé publique, lues dans .env.local (valeurs publiques).
 * Les clés secrètes (Groq, Gemini) ne sont jamais ici : elles restent sur le serveur.
 */
export const SUPABASE_URL = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/+$/, "");
export const SUPABASE_PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";

/** Les fonctions d'IA sont-elles utilisables (projet Supabase configuré) ? */
export const aiConfigured = Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);

export function functionUrl(name: string): string {
  return `${SUPABASE_URL}/functions/v1/${name}`;
}

/**
 * En-têtes des appels aux fonctions serveur : clé publique + jeton du compte connecté
 * (les fonctions d'IA refusent les visiteurs sans compte).
 */
export async function functionHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { apikey: SUPABASE_PUBLISHABLE_KEY };
  // Chargé à la demande : évite une dépendance circulaire et garde ce module testable seul.
  const { getSupabase } = await import("@/lib/auth/client");
  const session = (await getSupabase()?.auth.getSession())?.data.session;
  if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;
  return headers;
}

/** Messages communs aux fonctions d'IA. */
export const SESSION_EXPIRED =
  "Votre session a expiré ou vous n'êtes plus connecté : reconnectez-vous (en bas de la barre latérale).";
