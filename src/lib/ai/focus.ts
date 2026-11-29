/**
 * Consigne facultative donnée avant l'analyse : « Que souhaitez-vous retrouver dans cette vidéo ? »
 * (ex. « les moments les plus drôles », « les passages où je parle de prix »).
 *
 * - Elle est envoyée avec la transcription, dans le MÊME appel à Gemini (aucun appel en plus).
 * - Elle oriente la sélection et le classement des passages, sans remplacer les critères de
 *   qualité d'un clip (consignes de la fonction serveur « analyze »).
 * - Vide : rien n'est envoyé, l'analyse se fait exactement comme avant.
 * - Côté serveur, elle est nettoyée de la même façon et traitée comme une simple donnée : elle ne
 *   peut changer ni le format de la réponse, ni le nombre ou la durée des passages, ni les règles.
 *
 * La consigne est retenue pour chaque fichier importé pendant la visite (sans rien enregistrer) ;
 * celle qui a servi est gardée avec les résultats de l'analyse.
 * Fonctions « pures » testées dans tests/focus.test.ts.
 */

/** Longueur maximale (caractères) : une phrase ou deux suffisent. */
export const FOCUS_MAX_LENGTH = 200;

/**
 * Consigne nettoyée : caractères invisibles et de contrôle retirés, chevrons retirés (la consigne
 * est encadrée par des balises dans la demande envoyée à l'IA), espaces regroupés, longueur bornée.
 * Chaîne vide si rien d'utile.
 * Même règle que `cleanFocus` dans supabase/functions/analyze/index.ts (à garder identiques).
 */
export function normalizeFocus(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .normalize("NFKC")
    .replace(/[\u0000-\u001F\u007F-\u009F\u00AD\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF]/g, " ")
    .replace(/[<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, FOCUS_MAX_LENGTH)
    .trim();
}

/** Consigne de chaque fichier importé pendant cette visite (oubliée avec le fichier). */
const byFile = new WeakMap<File, string>();

/** Retient la consigne d'un fichier importé (vide : importé sans consigne). */
export function setAnalysisFocus(file: File, focus: string): void {
  byFile.set(file, normalizeFocus(focus));
}

/**
 * Consigne du fichier : chaîne (vide : importé sans consigne), ou undefined si le fichier n'a pas
 * été importé pendant cette visite (vidéo rouverte : on ne sait pas quelle consigne avait servi).
 */
export function analysisFocus(file: File | null | undefined): string | undefined {
  return file ? byFile.get(file) : undefined;
}

/**
 * Ordre des passages : ceux qui correspondent à la consigne d'abord, puis la note.
 * Sans consigne (`focusMatch` absent), tous ont la même priorité : seul l'ordre des notes compte,
 * comme avant.
 */
export const focusPriority = (m: { focusMatch?: boolean }): number => (m.focusMatch === false ? 0 : 1);

/**
 * « C'est vous dans la vidéo ? », demandé à chaque envoi : l'IA sait alors si les textes de
 * publication peuvent dire « je » au nom de l'utilisateur (self) ou non (other).
 */
export type Speaker = "self" | "other";
const speakerByFile = new WeakMap<File, Speaker>();
export const setAnalysisSpeaker = (file: File, speaker: Speaker): void => void speakerByFile.set(file, speaker);
export const analysisSpeaker = (file: File | null | undefined): Speaker | undefined => (file ? speakerByFile.get(file) : undefined);

// ---------- Partie de la vidéo à analyser ----------

/** Partie de la vidéo à transcrire et analyser (secondes de la source). */
export interface AnalysisRange {
  start: number;
  end: number;
}

/** Partie la plus courte acceptée (s) : de quoi faire au moins un clip. */
export const MIN_RANGE_SECONDS = 30;

/**
 * Partie gardée dans la vidéo (allongée jusqu'à MIN_RANGE_SECONDS si besoin), ou null : toute la
 * vidéo (rien de choisi, valeurs invalides, ou partie qui couvre la vidéo à une seconde près).
 */
export function cleanRange(raw: Partial<AnalysisRange> | null | undefined, duration: number): AnalysisRange | null {
  if (!raw || !(duration > 0)) return null;
  const s = Number(raw.start);
  const e = Number(raw.end);
  if (!Number.isFinite(s) || !Number.isFinite(e)) return null;
  let start = Math.min(Math.max(0, s), duration);
  let end = Math.min(Math.max(start, e), duration);
  if (end - start < MIN_RANGE_SECONDS) {
    end = Math.min(duration, start + MIN_RANGE_SECONDS);
    start = Math.max(0, end - MIN_RANGE_SECONDS);
  }
  if (start <= 1 && end >= duration - 1) return null;
  return { start: Math.round(start * 10) / 10, end: Math.round(end * 10) / 10 };
}

/** `outer` (null : toute la vidéo) contient-il `inner` (null : toute la vidéo) ? */
export function rangeCovers(outer: AnalysisRange | null | undefined, inner: AnalysisRange | null | undefined): boolean {
  if (!outer) return true;
  return Boolean(inner) && outer.start <= inner!.start + 0.05 && outer.end >= inner!.end - 0.05;
}

/** Même partie (null : toute la vidéo). */
export const sameRange = (a: AnalysisRange | null | undefined, b: AnalysisRange | null | undefined): boolean =>
  rangeCovers(a, b) && rangeCovers(b, a);

const rangeByFile = new WeakMap<File, AnalysisRange | null>();
/** Retient la partie choisie pour un fichier importé (null : toute la vidéo). */
export const setAnalysisRange = (file: File, range: AnalysisRange | null): void => void rangeByFile.set(file, range);
/** Partie choisie à l'import (null : toute la vidéo), ou undefined : vidéo rouverte, rien de choisi. */
export const analysisRange = (file: File | null | undefined): AnalysisRange | null | undefined =>
  file && rangeByFile.has(file) ? rangeByFile.get(file) : undefined;
