import { t } from "../i18n";
/**
 * Offres (Gratuit, Pro, Ultra) et consommation du mois.
 * 1 minute d'IA = 1 minute de vidéo transcrite ; 1 recherche IA = 1 demande envoyée à l'IA
 * (recherche intelligente) ; minutes, vidéos analysées et recherches remises à zéro le 1er.
 *
 * Les chiffres viennent de la table « plans » de Supabase (fonction mon_offre). Le SERVEUR les
 * applique (réservation des minutes et des analyses, choix des modèles, modèle d'amélioration IA
 * servi selon l'offre) : ici, on ne fait qu'afficher et éviter de lancer une demande vouée au refus.
 */

export type PlanId = "free" | "pro" | "ultra";
export const PLAN_ORDER: readonly PlanId[] = ["free", "pro", "ultra"];

/** Une offre telle que la page Offres la présente (table « plans »). */
export interface PlanInfo {
  id: string;
  name: string;
  priceMonthCents: number;
  priceYearCents: number;
  monthlyMinutes: number;
  maxVideoMinutes: number;
  /** Plafond de clips proposés pour une vidéo. */
  momentsPerAnalysis: number;
  /** Vidéos analysées par mois. */
  analysesPerMonth: number;
  /** Sous-titres animés (karaoké, viral). */
  karaoke: boolean;
  /** Amélioration de la qualité par IA (super-résolution). */
  aiEnhance: boolean;
  /** Transcription haute précision (Whisper Large v3). */
  hqTranscription: boolean;
  /** Analyse approfondie (modèle Gemini plus puissant, avec réflexion). */
  deepAnalysis: boolean;
  /** Recherches IA par mois (recherche intelligente dans une vidéo déjà analysée). */
  aiSearchesPerMonth: number;
  /** Analyses visuelles des moments forts par mois (0 : non comprise dans l'offre). */
  visualAnalysesPerMonth: number;
}

/**
 * Offres connues à la mise en ligne (migrations 20261115120000 et 20261126090000) : la page Offres s'affiche tout de
 * suite, puis les chiffres de la base les remplacent (identiques en temps normal).
 */
export const KNOWN_PLANS: readonly PlanInfo[] = [
  {
    id: "free", name: "Gratuit", priceMonthCents: 0, priceYearCents: 0, monthlyMinutes: 210, maxVideoMinutes: 20,
    momentsPerAnalysis: 3, analysesPerMonth: 15, karaoke: true, aiEnhance: false, hqTranscription: false, deepAnalysis: false,
    aiSearchesPerMonth: 20, visualAnalysesPerMonth: 0,
  },
  {
    id: "pro", name: "Pro", priceMonthCents: 1200, priceYearCents: 12000, monthlyMinutes: 600, maxVideoMinutes: 90,
    momentsPerAnalysis: 10, analysesPerMonth: 60, karaoke: true, aiEnhance: true, hqTranscription: false, deepAnalysis: false,
    aiSearchesPerMonth: 150, visualAnalysesPerMonth: 60,
  },
  {
    id: "ultra", name: "Ultra", priceMonthCents: 2900, priceYearCents: 29000, monthlyMinutes: 2400, maxVideoMinutes: 180,
    momentsPerAnalysis: 10, analysesPerMonth: 120, karaoke: true, aiEnhance: true, hqTranscription: true, deepAnalysis: true,
    aiSearchesPerMonth: 300, visualAnalysesPerMonth: 120,
  },
];

const known = (id: string) => KNOWN_PLANS.find((p) => p.id === id);
const num = (v: unknown, fallback: number) => (v === undefined || v === null || !Number.isFinite(Number(v)) ? fallback : Number(v));
const bool = (v: unknown, fallback: boolean) => (v === undefined || v === null ? fallback : Boolean(v));

/** Ligne de la table « plans » → offre affichée (colonnes absentes : valeurs connues). */
export function planFromRow(row: Record<string, unknown>): PlanInfo {
  const id = String(row.id);
  const k = known(id);
  return {
    id,
    name: String(row.name ?? k?.name ?? id),
    priceMonthCents: num(row.price_month_cents, k?.priceMonthCents ?? 0),
    priceYearCents: num(row.price_year_cents, k?.priceYearCents ?? 0),
    monthlyMinutes: num(row.monthly_minutes, k?.monthlyMinutes ?? 0),
    maxVideoMinutes: num(row.max_video_minutes, k?.maxVideoMinutes ?? 0),
    momentsPerAnalysis: num(row.moments_per_analysis, k?.momentsPerAnalysis ?? 1),
    analysesPerMonth: num(row.analyses_per_month, k?.analysesPerMonth ?? 0),
    karaoke: bool(row.karaoke, k?.karaoke ?? true),
    aiEnhance: bool(row.ai_enhance, k?.aiEnhance ?? false),
    hqTranscription: bool(row.hq_transcription, k?.hqTranscription ?? false),
    deepAnalysis: bool(row.deep_analysis, k?.deepAnalysis ?? false),
    aiSearchesPerMonth: num(row.ai_searches_per_month, k?.aiSearchesPerMonth ?? 0),
    visualAnalysesPerMonth: num(row.visual_analyses_per_month, k?.visualAnalysesPerMonth ?? 0),
  };
}

/** Offre effective du compte connecté et consommation du mois. */
export interface Offer {
  plan: PlanId | string;
  planName: string;
  monthlyMinutes: number;
  usedSeconds: number;
  maxVideoMinutes: number;
  momentsPerAnalysis: number;
  analysesPerMonth: number;
  analysesUsed: number;
  /** Ancienne fonction (cadrage automatique), remplacée par le montage intelligent : plus proposée. */
  autoFraming: boolean;
  resetsAt: number;
  /** Sous-titres animés : karaoké et viraux (toutes les offres). */
  karaoke: boolean;
  aiEnhance: boolean;
  hqTranscription: boolean;
  deepAnalysis: boolean;
  /** Recherches IA du mois : plafond de l'offre et recherches déjà faites. */
  aiSearchesPerMonth: number;
  aiSearchesUsed: number;
  /** Analyses visuelles du mois : plafond de l'offre (0 : non comprise) et analyses déjà faites. */
  visualAnalysesPerMonth: number;
  visualAnalysesUsed: number;
  /** Compte développeur : droits de l'offre Ultra pour les tests (voir supabase/acces-developpeur.sql). */
  developer: boolean;
}

export function offerFromRow(row: Record<string, unknown>): Offer {
  const plan = String(row.plan);
  const k = known(plan);
  return {
    plan,
    planName: String(row.plan_name ?? plan),
    monthlyMinutes: num(row.monthly_minutes, k?.monthlyMinutes ?? 0),
    usedSeconds: num(row.used_seconds, 0),
    maxVideoMinutes: num(row.max_video_minutes, k?.maxVideoMinutes ?? 0),
    momentsPerAnalysis: num(row.moments_per_analysis, k?.momentsPerAnalysis ?? 1),
    analysesPerMonth: num(row.analyses_per_month, k?.analysesPerMonth ?? 0),
    analysesUsed: num(row.analyses_used, 0),
    autoFraming: Boolean(row.auto_framing),
    resetsAt: Date.parse(String(row.resets_at)),
    // Base pas encore migrée (colonne absente) : valeurs de l'offre connue.
    karaoke: bool(row.karaoke, k?.karaoke ?? true),
    aiEnhance: bool(row.ai_enhance, k?.aiEnhance ?? false),
    hqTranscription: bool(row.hq_transcription, k?.hqTranscription ?? false),
    deepAnalysis: bool(row.deep_analysis, k?.deepAnalysis ?? false),
    aiSearchesPerMonth: num(row.ai_searches_per_month, k?.aiSearchesPerMonth ?? 0),
    aiSearchesUsed: num(row.ai_searches_used, 0),
    // Base sans la migration de l'analyse visuelle : rien (le serveur refuserait de toute façon).
    visualAnalysesPerMonth: num(row.visual_analyses_per_month, 0),
    visualAnalysesUsed: num(row.visual_analyses_used, 0),
    developer: Boolean(row.developer),
  };
}

/** Rang de l'offre (Gratuit 0, Pro 1, Ultra 2 ; inconnue : 0). */
export const planRank = (plan: string | undefined) => Math.max(0, PLAN_ORDER.indexOf(plan as PlanId));
/** Offre la plus complète : plus rien à proposer au-dessus. */
export const isTopPlan = (o: Offer | null | undefined) => Boolean(o && planRank(o.plan) >= PLAN_ORDER.length - 1);

/**
 * Sous-titres animés (karaoké et viraux) permis ? Toutes les offres (calculés sur l'appareil,
 * sans coût serveur). Sans compte ou offre pas encore connue : non (style classique).
 */
export const karaokeAllowed = (o: Offer | null | undefined): boolean => Boolean(o?.karaoke);

/**
 * Amélioration de la qualité par IA permise ? Offres Pro et Ultra (ou compte développeur).
 * La netteté HD, elle, est ouverte à tous les comptes. Le serveur ne fournit le modèle IA qu'à ces
 * offres (dossier « modeles » de Supabase Storage) : ce test sert à l'affichage.
 */
export const aiEnhanceAllowed = (o: Offer | null | undefined): boolean => Boolean(o?.aiEnhance);

/** Style de sous-titres réellement utilisé : karaoké et viral deviennent classiques sans droit. */
export function allowedSubtitles<T extends { style: "classic" | "karaoke" | "viral" }>(subtitles: T | undefined, animated: boolean): T | undefined {
  if (!subtitles || animated || subtitles.style === "classic") return subtitles;
  return { ...subtitles, style: "classic" };
}

/** Message affiché quand le karaoké est verrouillé (sans compte). */
export const karaokeLockedMessage = () => t.limits.karaokeLocked;

/**
 * Refus lié à l'offre (minutes du mois épuisées, vidéos du mois analysées, vidéo trop longue) :
 * l'écran affiche alors le message avec un lien vers la page des offres.
 */
export class OfferLimitError extends Error {}

/** Codes renvoyés par les fonctions serveur quand l'offre bloque la demande. */
export const OFFER_LIMIT_CODES = new Set(["credits", "video-too-long", "analyses", "searches"]);

/** Tolérance du serveur sur les minutes (chevauchement de 2 s entre tranches de son, arrondis). */
export const CREDIT_TOLERANCE_SECONDS = 60;

/** Minutes d'IA consommées ce mois-ci, arrondies à la minute supérieure. */
export const usedMinutes = (o: Offer) => Math.ceil(o.usedSeconds / 60);
export const remainingSeconds = (o: Offer) => Math.max(0, o.monthlyMinutes * 60 - o.usedSeconds);
export const remainingAnalyses = (o: Offer) => Math.max(0, o.analysesPerMonth - o.analysesUsed);
export const remainingSearches = (o: Offer) => Math.max(0, o.aiSearchesPerMonth - o.aiSearchesUsed);
export const remainingVisual = (o: Offer) => Math.max(0, o.visualAnalysesPerMonth - o.visualAnalysesUsed);

/**
 * Analyse visuelle des moments forts comprise dans l'offre ? (Pro, Ultra, compte développeur.)
 * Le serveur le vérifie de nouveau, sous verrou, avant chaque appel.
 */
export const visualAllowed = (o: Offer | null | undefined): boolean => Boolean(o && o.visualAnalysesPerMonth > 0);

/**
 * B-Roll automatiques (vidéos d'illustration Pixabay) compris dans l'offre ? Pro, Ultra et
 * compte développeur (décision du porteur, 18/11/2026). La fonction serveur « broll » applique la
 * même règle : ce test sert à l'affichage.
 */
export const brollAllowed = (o: Offer | null | undefined): boolean => Boolean(o && (o.developer || planRank(o.plan) >= 1));

/** Réglages de l'analyse visuelle selon l'offre (Ultra : plus de passages examinés). */
export const visualTier = (o: Offer): "pro" | "ultra" => (o.plan === "ultra" || o.developer ? "ultra" : "pro");

/** « 3 h 30 », « 10 h », « 45 min ». */
export function formatMinutes(minutes: number): string {
  if (minutes < 60) return t.offers.minutes(minutes);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? t.offers.hoursMinutes(h, m) : t.offers.hours(h);
}

const planLabel = (o: Offer) => t.offers.planName(o.plan, o.planName);

/**
 * Peut-on transcrire cette vidéo ? Renvoie null si oui, sinon le message à afficher.
 * (Le serveur refait ces vérifications ; ici, on évite de commencer pour rien.)
 */
export function transcriptionBlocker(o: Offer, videoSeconds: number): string | null {
  if (videoSeconds > o.maxVideoMinutes * 60 + 1) {
    return t.limits.tooLong(formatMinutes(o.maxVideoMinutes), planLabel(o));
  }
  const left = remainingSeconds(o);
  // Comme le serveur (reserver_transcription) : rien sans minutes restantes, puis 60 s de tolérance.
  if (left <= 0 || videoSeconds > left + CREDIT_TOLERANCE_SECONDS) {
    const need = Math.ceil(videoSeconds / 60);
    const have = Math.floor(left / 60);
    return have <= 0 ? t.limits.noCredits(formatMinutes(o.monthlyMinutes), planLabel(o)) : t.limits.notEnough(have, need);
  }
  return null;
}

/**
 * Peut-on lancer une analyse (détection des moments forts) ? Vérifié AVANT la transcription :
 * sinon des minutes d'IA seraient dépensées pour une analyse refusée ensuite.
 */
export function analysisBlocker(o: Offer): string | null {
  if (o.analysesPerMonth > 0 && remainingAnalyses(o) <= 0) return t.limits.noAnalyses(o.analysesPerMonth, planLabel(o));
  return null;
}

/**
 * Peut-on lancer une recherche IA ? Renvoie null si oui, sinon le message à afficher (recherches
 * du mois épuisées). Le serveur refait la vérification, sous verrou, avant d'appeler l'IA.
 */
export function searchBlocker(o: Offer): string | null {
  if (remainingSearches(o) <= 0) return t.limits.noSearches(o.aiSearchesPerMonth, planLabel(o));
  return null;
}
