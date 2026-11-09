/**
 * Client Supabase du navigateur, pour les comptes (connexion par lien envoyé par e-mail).
 * Il n'utilise que les valeurs PUBLIQUES de .env.local ; la session est gardée dans ce navigateur.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, aiConfigured } from "@/lib/ai/config";

let client: SupabaseClient | null = null;

/** Le client, créé à la première demande (null côté serveur ou si Supabase n'est pas configuré). */
export function getSupabase(): SupabaseClient | null {
  if (typeof window === "undefined" || !aiConfigured) return null;
  client ??= createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      // Lien ouvrable même dans un autre navigateur que celui de la demande.
      flowType: "implicit",
    },
  });
  return client;
}

/** Page où arrive le lien de connexion. */
export const LOGIN_RETURN_PATH = "/connexion";

export { authErrorMessage, isEmail } from "./messages";
