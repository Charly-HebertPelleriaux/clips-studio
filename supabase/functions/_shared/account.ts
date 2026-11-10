/**
 * Comptes côté serveur : seules les personnes connectées peuvent utiliser l'IA, dans la
 * limite des crédits de leur offre (1 crédit = 1 minute de son transcrite, chaque mois).
 *
 * L'identité est vérifiée ici, dans le code, avec la bibliothèque officielle de Supabase
 * (signature du jeton de connexion). La consommation est notée dans la table usage_events,
 * que seules les fonctions serveur peuvent remplir.
 */
import { createAdminClient, verifyAuth } from "npm:@supabase/server@1.9.2/core";

export type UsageKind = "transcribe" | "analyze";

/** Garde-fou contre les abus : analyses par compte sur 24 h glissantes. */
export const DAILY_ANALYSES = 30;

/** Offre du compte et consommation du mois (table plans + usage_events, voir les migrations). */
export interface Offer {
  plan: string;
  monthlyMinutes: number;
  usedSeconds: number;
  maxVideoMinutes: number;
  momentsPerAnalysis: number;
  /** Sous-titres karaoké inclus dans l'offre. */
  karaoke: boolean;
  /** Compte développeur : droits Premium pour les tests (marqueur posé dans Supabase). */
  developer: boolean;
}

export async function offerOf(userId: string): Promise<Offer> {
  const { data, error } = await createAdminClient().rpc("offre_de", { uid: userId });
  if (error) throw new Error(`offre_de : ${error.message}`);
  const row = (data as Record<string, unknown>[] | null)?.[0];
  if (!row) throw new Error("offre_de : profil introuvable");
  return {
    plan: String(row.plan),
    monthlyMinutes: Number(row.monthly_minutes),
    usedSeconds: Number(row.used_seconds),
    maxVideoMinutes: Number(row.max_video_minutes),
    momentsPerAnalysis: Number(row.moments_per_analysis),
    karaoke: Boolean(row.karaoke),
    developer: Boolean(row.developer),
  };
}

export const planLabel = (plan: string) => (plan === "premium" ? "Premium" : "Gratuite");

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
