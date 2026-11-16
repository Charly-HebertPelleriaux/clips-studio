/**
 * Comptes côté serveur : seules les personnes connectées peuvent utiliser l'IA, dans la limite
 * de leur offre (Gratuit, Pro, Ultra : table plans, voir les migrations).
 *
 * L'identité est vérifiée ici, dans le code, avec la bibliothèque officielle de Supabase
 * (signature du jeton de connexion). La consommation est notée dans la table usage_events,
 * que seules les fonctions serveur peuvent remplir, par RÉSERVATION : la part demandée est
 * vérifiée et décomptée d'un seul geste dans la base (reserver_transcription, reserver_analyse),
 * avant l'appel à l'IA, puis ajustée ou annulée (regler_consommation). Plusieurs demandes
 * envoyées en même temps ne peuvent donc pas dépasser le quota.
 */
import { createAdminClient, verifyAuth } from "npm:@supabase/server@1.9.2/core";

/** Garde-fou contre les abus, toutes offres : analyses par compte sur 24 h glissantes. */
export const DAILY_ANALYSES = 30;

/** Offre effective du compte et consommation du mois (compte développeur : droits Ultra). */
export interface Offer {
  plan: string;
  monthlyMinutes: number;
  usedSeconds: number;
  maxVideoMinutes: number;
  /** Plafond de clips proposés par vidéo. */
  momentsPerAnalysis: number;
  /** Vidéos analysées par mois. */
  analysesPerMonth: number;
  analysesUsed: number;
  /** Transcription haute précision (Whisper Large v3) : offre Ultra. */
  hqTranscription: boolean;
  /** Analyse approfondie (modèle Gemini plus puissant, avec réflexion) : offre Ultra. */
  deepAnalysis: boolean;
  /** Amélioration IA de la qualité (modèle servi par Storage) : offres Pro et Ultra. */
  aiEnhance: boolean;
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
    analysesPerMonth: Number(row.analyses_per_month ?? 0),
    analysesUsed: Number(row.analyses_used ?? 0),
    hqTranscription: row.hq_transcription === true,
    deepAnalysis: row.deep_analysis === true,
    aiEnhance: row.ai_enhance === true,
    developer: row.developer === true,
  };
}

/** Nom de l'offre dans les messages d'erreur. */
export const planLabel = (plan: string) =>
  plan === "ultra" ? "Ultra" : plan === "pro" ? "Pro" : plan === "free" ? "Gratuite" : plan;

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

/** Quota de l'offre atteint : code renvoyé à l'application (« credits », « analyses », « daily-limit »). */
export class LimitReached extends Error {
  constructor(readonly code: "credits" | "analyses" | "daily-limit") {
    super(code);
  }
}

const LIMIT_CODES = ["credits", "analyses", "daily-limit"] as const;

async function reserve(fn: string, args: Record<string, unknown>): Promise<number> {
  const { data, error } = await createAdminClient().rpc(fn, args);
  if (error) {
    const code = LIMIT_CODES.find((c) => error.message === c);
    if (code) throw new LimitReached(code);
    throw new Error(`${fn} : ${error.message}`);
  }
  return Number(data);
}

/** Réserve des secondes de transcription (refus « credits » si le quota du mois est dépassé). */
export const reserveTranscription = (userId: string, seconds: number) =>
  reserve("reserver_transcription", { uid: userId, secondes: seconds });

/** Réserve une analyse (refus « analyses » au plafond du mois, « daily-limit » sur 24 h). */
export const reserveAnalysis = (userId: string) => reserve("reserver_analyse", { uid: userId, par_jour: DAILY_ANALYSES });

/** Ajuste une réservation à la consommation réelle, ou l'annule (null) si l'IA n'a rien fait. */
export async function settleUsage(eventId: number, userId: string, amount: number | null): Promise<void> {
  const { error } = await createAdminClient().rpc("regler_consommation", { evt: eventId, uid: userId, montant: amount });
  if (error) console.error("regler_consommation", error.message);
}
