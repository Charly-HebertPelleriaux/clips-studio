import { t } from "../i18n";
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
  /** Sous-titres karaoké inclus (offre Premium). */
  karaoke: boolean;
  /** Compte développeur : droits Premium pour les tests, posés dans Supabase (voir supabase/acces-developpeur.sql). */
  developer: boolean;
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
    // Base pas encore mise à jour (colonne absente) : le karaoké suit l'offre Premium.
    karaoke: row.karaoke === undefined || row.karaoke === null ? String(row.plan) === "premium" : Boolean(row.karaoke),
    developer: Boolean(row.developer),
  };
}

/**
 * Sous-titres karaoké permis ? Offre Premium (ou compte développeur) uniquement.
 * Sans compte ou offre pas encore connue : non (affichage et export en style classique).
 */
export const karaokeAllowed = (o: Offer | null | undefined): boolean => Boolean(o?.karaoke);

/**
 * Amélioration de la qualité par IA permise ? Offre Premium (ou compte développeur).
 * L'amélioration rapide (netteté HD), elle, est ouverte à tous les comptes. Proposition du 15/11 :
 * à confirmer par le porteur (un seul endroit à changer).
 */
export const aiEnhanceAllowed = (o: Offer | null | undefined): boolean => Boolean(o && (o.plan === "premium" || o.developer));

/** Style de sous-titres réellement utilisé : le karaoké devient classique hors Premium. */
export function allowedSubtitles<T extends { style: "classic" | "karaoke" }>(subtitles: T | undefined, karaoke: boolean): T | undefined {
  if (!subtitles || karaoke || subtitles.style !== "karaoke") return subtitles;
  return { ...subtitles, style: "classic" };
}

/** Message affiché quand le karaoké est verrouillé. */
export const karaokeLockedMessage = () => t.limits.karaokeLocked;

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
    return t.limits.tooLong(t.offers.planName(o.plan, o.planName), o.maxVideoMinutes);
  }
  const left = remainingSeconds(o);
  if (videoSeconds > left + 30) {
    const need = Math.ceil(videoSeconds / 60);
    const have = Math.floor(left / 60);
    return have <= 0
      ? t.limits.noCredits(o.monthlyMinutes, t.offers.planName(o.plan, o.planName))
      : t.limits.notEnough(have, need);
  }
  return null;
}
