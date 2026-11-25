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
/** Garde-fou contre les abus, toutes offres : recherches IA par compte sur 24 h glissantes. */
export const DAILY_SEARCHES = 100;
/** Garde-fou contre les abus : analyses visuelles par compte sur 24 h glissantes (comme les analyses). */
export const DAILY_VISION = 30;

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
  /** Recherches IA par mois (recherche intelligente dans une vidéo déjà analysée). */
  aiSearchesPerMonth: number;
  aiSearchesUsed: number;
  /** Analyses visuelles des moments forts par mois (0 : non comprises dans l'offre). */
  visualAnalysesPerMonth: number;
  visualAnalysesUsed: number;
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
    // Base sans la migration du 17/11 : aucune recherche (la réservation échouerait de toute façon).
    aiSearchesPerMonth: Number(row.ai_searches_per_month ?? 0),
    aiSearchesUsed: Number(row.ai_searches_used ?? 0),
    // Base sans la migration de l'analyse visuelle : aucune (la réservation échouerait de toute façon).
    visualAnalysesPerMonth: Number(row.visual_analyses_per_month ?? 0),
    visualAnalysesUsed: Number(row.visual_analyses_used ?? 0),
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

/**
 * Quota de l'offre atteint : code renvoyé à l'application (« credits », « analyses », « searches »,
 * « daily-limit »).
 */
export class LimitReached extends Error {
  constructor(readonly code: "credits" | "analyses" | "searches" | "visual" | "daily-limit") {
    super(code);
  }
}

const LIMIT_CODES = ["credits", "analyses", "searches", "visual", "daily-limit"] as const;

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

/** Réserve une recherche IA (refus « searches » au plafond du mois, « daily-limit » sur 24 h). */
export const reserveSearch = (userId: string) => reserve("reserver_recherche", { uid: userId, par_jour: DAILY_SEARCHES });

/** Réserve des clips de B-Roll sur 24 h glissantes (refus « daily-limit »), rendus par releaseBroll si la demande échoue. */
export const reserveBroll = (userId: string, clips: number, perDay: number) =>
  reserve("reserver_broll", { uid: userId, nb_clips: clips, par_jour: perDay });

/** Annule une réservation de B-Roll (Gemini n'a rien proposé). */
export async function releaseBroll(id: number, userId: string): Promise<void> {
  const { error } = await createAdminClient().from("broll_requests").delete().eq("id", id).eq("user_id", userId);
  if (error) console.error("broll_requests (annulation)", error.message);
}

/** Réserve une analyse visuelle (refus « visual » au plafond du mois, « daily-limit » sur 24 h). */
export const reserveVision = (userId: string) => reserve("reserver_vision", { uid: userId, par_jour: DAILY_VISION });

/**
 * Note le détail d'une consommation sur sa ligne : analyse visuelle (jetons image et texte, coût
 * réel, budget : supabase/couts-vision.sql) ou analyse (nombre de moments, durée de la vidéo :
 * statistiques du profil, mes_statistiques). Jamais d'image, de texte ni de nom de fichier.
 */
export async function noteUsageDetails(eventId: number, userId: string, details: Record<string, unknown>): Promise<void> {
  const { error } = await createAdminClient().from("usage_events").update({ details }).eq("id", eventId).eq("user_id", userId);
  if (error) console.error("usage_events.details", error.message);
}

/** Ajuste une réservation à la consommation réelle, ou l'annule (null) si l'IA n'a rien fait. */
export async function settleUsage(eventId: number, userId: string, amount: number | null): Promise<void> {
  const { error } = await createAdminClient().rpc("regler_consommation", { evt: eventId, uid: userId, montant: amount });
  if (error) console.error("regler_consommation", error.message);
}
