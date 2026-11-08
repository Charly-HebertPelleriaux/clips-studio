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

export function functionHeaders(): Record<string, string> {
  return { apikey: SUPABASE_PUBLISHABLE_KEY };
}
