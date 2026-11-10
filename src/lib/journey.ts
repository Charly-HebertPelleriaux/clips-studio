/**
 * Parcours de l'application : Analyse → Résultats → Montage → Export.
 *
 * Règles d'accès (décision du 9 novembre 2026, soir) :
 * - sans compte : importer et analyser une vidéo (vérification dans le navigateur), voir la page
 *   Résultats et les clips déjà détectés ; PAS de montage, PAS d'export, pas d'IA ;
 * - avec un compte : détection des clips par l'IA, montage, export, historique.
 *
 * Côté serveur, les fonctions d'IA (transcription, analyse) et l'historique (base Supabase)
 * refusent les visiteurs sans compte. Le montage et l'export, eux, tournent dans le navigateur :
 * ils sont réservés aux comptes par l'application (pages gardées, export refusé).
 *
 * Toutes les fonctions ici sont « pures » (tests/journey.test.ts).
 */
import { pickHook } from "./ai/hooks";
import { createClip, HOOK_MAX_LENGTH, overlappingClip, type AspectRatio, type Clip, type SubtitleCue } from "./edit-plan";

export type AccountStatus = "loading" | "signed-out" | "signed-in";

/** Pages du parcours. « account » : réservée aux comptes. */
export const ROUTE_ACCESS = {
  "/resultats": "public",
  "/studio": "account",
  "/clips": "account",
} as const;
export type JourneyRoute = keyof typeof ROUTE_ACCESS;

/** Peut-on afficher cette page ? « wait » tant que l'état du compte n'est pas connu. */
export function routeAccess(route: JourneyRoute, status: AccountStatus): "allow" | "wait" | "sign-in" {
  if (ROUTE_ACCESS[route] === "public") return "allow";
  if (status === "loading") return "wait";
  return status === "signed-in" ? "allow" : "sign-in";
}

export type StepKey = "results" | "edit" | "export";

/**
 * Étape verrouillée ? Renvoie la raison (affichée au survol) et si une connexion la débloque.
 * Ordre des vérifications : vidéo, compte, extraits.
 */
export function stepLock(
  step: StepKey,
  ctx: { hasVideo: boolean; clipCount: number; status: AccountStatus },
): { reason: string; signIn: boolean } | null {
  if (!ctx.hasVideo) return { reason: "Importez d'abord une vidéo", signIn: false };
  if (step === "results") return null;
  if (ctx.status !== "signed-in") return { reason: "Connectez-vous pour monter et exporter (gratuit)", signIn: true };
  if (step === "export" && ctx.clipCount === 0) return { reason: "Ajoutez d'abord un extrait", signIn: false };
  return null;
}

/** Après « Analyser » : la reprise d'un projet retourne au montage, sinon on montre les résultats. */
export function destinationAfterImport(resumingProject: boolean): "/studio" | "/resultats" {
  return resumingProject ? "/studio" : "/resultats";
}

/**
 * Lancer la détection des clips automatiquement sur la page Résultats ?
 * Une seule fois par vidéo, avec un compte, quand les résultats déjà enregistrés ont été cherchés
 * (`ready`) et qu'il n'y en a pas : jamais de nouvelle analyse inutile.
 */
export function shouldAutoDetect(ctx: {
  status: AccountStatus;
  ready: boolean;
  analysis: "idle" | "running" | "done" | "error";
  hasAudio: boolean;
  aiAvailable: boolean;
  alreadyStartedForVideo: boolean;
}): boolean {
  return (
    ctx.status === "signed-in" &&
    ctx.ready &&
    ctx.analysis === "idle" &&
    ctx.hasAudio &&
    ctx.aiAvailable &&
    !ctx.alreadyStartedForVideo
  );
}

/** Moment proposé par l'IA (le strict nécessaire pour créer un extrait). */
export interface MomentLike {
  start: number;
  end: number;
  hook: string;
  /** Accroches rédigées par l'IA (de la meilleure à la moins bonne). */
  hooks?: string[];
}

/** Même passage qu'un extrait existant (à 50 ms près). */
export const sameRange = (a: { start: number; end: number }, b: { start: number; end: number }) =>
  Math.abs(a.start - b.start) < 0.05 && Math.abs(a.end - b.end) < 0.05;

/**
 * Que faire quand on choisit un moment : rouvrir l'extrait qui existe déjà, ouvrir l'extrait qui
 * occupe ce passage (deux extraits ne se chevauchent jamais), ou créer un nouvel extrait.
 */
export function momentAction(
  m: MomentLike,
  clips: Clip[],
): { kind: "existing"; clipId: string; number: number } | { kind: "overlap"; clipId: string; number: number } | { kind: "create" } {
  const i = clips.findIndex((c) => sameRange(c, m));
  if (i >= 0) return { kind: "existing", clipId: clips[i].id, number: i + 1 };
  const overlap = overlappingClip(m, clips);
  if (overlap) return { kind: "overlap", clipId: overlap.clip.id, number: overlap.number };
  return { kind: "create" };
}

/**
 * Extrait prérempli à partir d'un moment : bornes, accroche (en haut, tout le clip) et, si la
 * transcription est là, sous-titres karaoké du passage.
 */
export function clipFromMoment(m: MomentLike, aspect: AspectRatio, cues: SubtitleCue[] | null, karaoke = false): Clip {
  const clip = createClip(m.start, m.end, aspect);
  // Accroche : celle de l'IA qui tient le mieux à l'écran dans ce format ; les autres restent
  // proposées dans l'éditeur.
  const ideas = [...new Set((m.hooks?.length ? m.hooks : [m.hook]).map((h) => h.trim().slice(0, HOOK_MAX_LENGTH)).filter(Boolean))];
  if (ideas.length) clip.hook = { text: pickHook(ideas, aspect), duration: null, ...(ideas.length > 1 ? { ideas } : {}) };
  // Karaoké : offre Premium seulement ; sinon sous-titres classiques.
  if (cues) clip.subtitles = { style: karaoke ? "karaoke" : "classic", cues: cues.filter((c) => c.end > m.start && c.start < m.end) };
  return clip;
}

/**
 * Passages proposés sans aucun chevauchement (deux extraits ne peuvent jamais se chevaucher,
 * sinon le second ne peut être ni créé ni exporté). Du mieux noté au moins bien noté : un passage
 * qui empiète sur un passage déjà gardé est raccourci à la frontière s'il reste assez long
 * (`minLength` secondes), sinon il est écarté. Au plus `max` passages.
 */
export function separateMoments<T extends { start: number; end: number; score: number }>(
  list: T[],
  minLength: number,
  max = Infinity,
): T[] {
  const kept: T[] = [];
  for (const m of [...list].sort((a, b) => b.score - a.score)) {
    let start = m.start;
    let end = m.end;
    for (let pass = 0; pass < kept.length + 1; pass++) {
      const hit = kept.find((k) => start < k.end && end > k.start);
      if (!hit) break;
      // Garder le côté le plus long de part et d'autre du passage déjà retenu.
      const before = hit.start - start;
      const after = end - hit.end;
      if (after >= before) start = hit.end;
      else end = hit.start;
    }
    if (end - start >= minLength && !kept.some((k) => start < k.end && end > k.start)) {
      kept.push(start === m.start && end === m.end ? m : { ...m, start, end });
    }
    if (kept.length >= max) break;
  }
  return kept;
}
