/**
 * Offre du compte (Gratuit ou Premium) et crédits d'IA du mois.
 * 1 crédit = 1 minute de son transcrite ; remis à zéro le 1er du mois.
 * Les chiffres viennent de la table « plans » de Supabase (fonction mon_offre).
 */
export interface Offer {
  plan: "free" | "premium" | string;
  planName: string;
  monthlyMinutes: number;
  usedSeconds: number;
  maxVideoMinutes: number;
  momentsPerAnalysis: number;
  autoFraming: boolean;
  resetsAt: number;
}

export function offerFromRow(row: Record<string, unknown>): Offer {
  return {
    plan: String(row.plan),
    planName: String(row.plan_name ?? row.plan),
    monthlyMinutes: Number(row.monthly_minutes),
    usedSeconds: Number(row.used_seconds),
    maxVideoMinutes: Number(row.max_video_minutes),
    momentsPerAnalysis: Number(row.moments_per_analysis),
    autoFraming: Boolean(row.auto_framing),
    resetsAt: Date.parse(String(row.resets_at)),
  };
}

/**
 * Refus lié à l'offre (crédits du mois épuisés, vidéo trop longue pour l'offre) :
 * l'écran affiche alors le message avec un lien vers la page des offres.
 */
export class OfferLimitError extends Error {}

/** Codes renvoyés par les fonctions serveur quand l'offre bloque la demande. */
export const OFFER_LIMIT_CODES = new Set(["credits", "video-too-long"]);

/** Minutes d'IA consommées ce mois-ci, arrondies à la minute supérieure. */
export const usedMinutes = (o: Offer) => Math.ceil(o.usedSeconds / 60);
export const remainingSeconds = (o: Offer) => Math.max(0, o.monthlyMinutes * 60 - o.usedSeconds);

/**
 * Peut-on transcrire cette vidéo ? Renvoie null si oui, sinon le message à afficher.
 * (Le serveur refait ces vérifications ; ici, on évite de commencer pour rien.)
 */
export function transcriptionBlocker(o: Offer, videoSeconds: number): string | null {
  if (videoSeconds > o.maxVideoMinutes * 60 + 1) {
    return `Vidéo trop longue pour l'offre ${o.planName} : l'IA accepte ${o.maxVideoMinutes} min au maximum.`;
  }
  const left = remainingSeconds(o);
  if (videoSeconds > left + 30) {
    const need = Math.ceil(videoSeconds / 60);
    const have = Math.floor(left / 60);
    return have <= 0
      ? `Crédits d'IA épuisés pour ce mois-ci (${o.monthlyMinutes} min avec l'offre ${o.planName}). Ils reviennent le 1er du mois.`
      : `Il vous reste ${have} min d'IA ce mois-ci ; cette vidéo en demande ${need}.`;
  }
  return null;
}
