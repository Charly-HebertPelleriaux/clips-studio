/**
 * Comptes côté serveur : seules les personnes connectées peuvent utiliser l'IA,
 * avec une limite par jour et par compte (provisoire, en attendant les offres de la phase 6).
 *
 * L'identité est vérifiée ici, dans le code, avec la bibliothèque officielle de Supabase
 * (signature du jeton de connexion). La consommation est notée dans la table usage_events,
 * que seules les fonctions serveur peuvent remplir.
 */
import { createAdminClient, verifyAuth } from "npm:@supabase/server@1.9.2/core";

export type UsageKind = "transcribe" | "analyze";

/** Limites par compte sur 24 h glissantes : secondes de son transcrites, nombre d'analyses. */
export const DAILY_LIMITS: Record<UsageKind, number> = {
  transcribe: 3 * 3600,
  analyze: 30,
};

/** Identifiant du compte connecté, ou null si le jeton manque, est faux ou a expiré. */
export async function connectedUser(req: Request): Promise<string | null> {
  try {
    const { data, error } = await verifyAuth(req, { auth: "user" });
    if (error || !data?.userClaims?.id) return null;
    return data.userClaims.id;
  } catch (e) {
    console.error("verifyAuth", e);
    return null;
  }
}

/** Consommation du compte sur les dernières 24 h. */
export async function usedToday(userId: string, kind: UsageKind): Promise<number> {
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { data, error } = await createAdminClient()
    .from("usage_events")
    .select("amount")
    .eq("user_id", userId)
    .eq("kind", kind)
    .gte("created_at", since);
  if (error) throw new Error(`usage_events : ${error.message}`);
  return (data ?? []).reduce((sum: number, row: { amount: number | string }) => sum + Number(row.amount), 0);
}

export async function recordUsage(userId: string, kind: UsageKind, amount: number): Promise<void> {
  const { error } = await createAdminClient().from("usage_events").insert({ user_id: userId, kind, amount });
  if (error) console.error("usage_events", error.message);
}
