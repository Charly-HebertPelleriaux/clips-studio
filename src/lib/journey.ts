/**
 * Parcours de l'application (refonte du 12 novembre 2026) : Analyse → Résultats → pour chaque
 * clip, « Exporter » tout de suite ou « Modifier » dans le studio (un seul clip à la fois, exporté
 * depuis le studio). Les clips durent de 15 à 45 secondes, sans choix de durée.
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
import { stripEmojis } from "./emoji";
import type { TranscriptWord } from "./ai/transcript";
import { padEnd } from "./ai/sentences";
import { pendingTighten } from "./tighten";
import { NORMALIZE_DEFAULT } from "./audio/level";
import type { Loudness } from "./video/loudness";
import {
  CLIP_SECONDS,
  createClip,
  HOOK_MAX_LENGTH,
  KARAOKE_DEFAULT_COLOR,
  overlappingClip,
  validHexColor,
  type AspectRatio,
  type Clip,
  type SubtitleCue,
  type SubtitleStyle,
  type TightenSettings,
} from "./edit-plan";
import { t } from "../i18n";

export type AccountStatus = "loading" | "signed-out" | "signed-in";

/** Pages du parcours. « account » : réservée aux comptes. */
export const ROUTE_ACCESS = {
  "/resultats": "public",
  "/studio": "account",
} as const;
export type JourneyRoute = keyof typeof ROUTE_ACCESS;

/** Peut-on afficher cette page ? « wait » tant que l'état du compte n'est pas connu. */
export function routeAccess(route: JourneyRoute, status: AccountStatus): "allow" | "wait" | "sign-in" {
  if (ROUTE_ACCESS[route] === "public") return "allow";
  if (status === "loading") return "wait";
  return status === "signed-in" ? "allow" : "sign-in";
}

export type StepKey = "results" | "edit";

/**
 * Étape verrouillée ? Renvoie la raison (affichée au survol) et si une connexion la débloque.
 * Ordre des vérifications : vidéo, compte, clip choisi (le studio monte un clip des Résultats).
 */
export function stepLock(
  step: StepKey,
  ctx: { hasVideo: boolean; clipCount: number; status: AccountStatus },
): { reason: string; signIn: boolean } | null {
  if (!ctx.hasVideo) return { reason: t.journey.importFirst, signIn: false };
  if (step === "results") return null;
  if (ctx.status !== "signed-in") return { reason: t.journey.signInToEdit, signIn: true };
  if (step === "edit" && ctx.clipCount === 0) return { reason: t.journey.pickClipFirst, signIn: false };
  return null;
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
  /** Défini : l'IA ne veut pas d'accroche à l'écran sur ce passage (Moment.hookSkip). */
  hookSkip?: string;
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
 * transcription est là, sous-titres du passage (style choisi dans les Paramètres) et suppression des hésitations et des
 * silences (activée par défaut, `speech` : mots et volume de la vidéo). Les coupes elles-mêmes sont
 * calculées ensuite d'après le son du clip (state/useAutoTighten.ts) ; en attendant, rien n'est retiré.
 */
export function clipFromMoment(
  m: MomentLike,
  aspect: AspectRatio,
  cues: SubtitleCue[] | null,
  /**
   * Sous-titres : style voulu (Paramètres › Montage, déjà limité à l'offre) et couleur du karaoké.
   * `true` / `false` : karaoké ou classique (ancienne forme).
   */
  subtitleLook: boolean | SubtitleStyle | { style: SubtitleStyle; highlight?: string } = false,
  speech?: { words: readonly TranscriptWord[]; loudness?: Loudness } | null,
  /** Silences et hésitations retirés d'emblée (Paramètres › Montage) ; les coupes sont calculées dans tous les cas. */
  removeSilences = true,
  /** Réglages par défaut (Paramètres › Montage : intensité). */
  tightenSettings?: Partial<TightenSettings> | null,
  /** Volume harmonisé (Préférences › Audio) ; mesuré ensuite d'après le son du clip. */
  normalizeAudio = NORMALIZE_DEFAULT,
  /**
   * Accroche (Préférences › Contenu) : affichée ou non, et sa durée (null = tout le clip). Désactivée,
   * les idées de l'IA restent proposées dans le studio, sans texte affiché.
   */
  hookPrefs: { enabled: boolean; duration: number | null; emojis?: boolean } = { enabled: true, duration: null },
  /** Bruits parasites réduits (Préférences › Audio) : non, ou intensité du débruitage. */
  voiceCleanup: "off" | "light" | "normal" = "off",
): Clip {
  const clip = createClip(m.start, m.end, aspect);
  // Accroche : celle de l'IA qui tient le mieux à l'écran dans ce format ; les autres restent
  // proposées dans l'éditeur.
  // Émojis refusés (Préférences › IA) : retirés ici, à coup sûr, même d'une analyse plus ancienne.
  const tidy = (h: string) => (hookPrefs.emojis === false ? stripEmojis(h) : h).trim().slice(0, HOOK_MAX_LENGTH);
  const ideas = [...new Set((m.hooks?.length ? m.hooks : [m.hook]).map(tidy).filter(Boolean))];
  // L'IA juge qu'aucun texte ne doit être affiché (`hookSkip`) : pas d'accroche, idées gardées.
  const skip = m.hookSkip !== undefined;
  if (ideas.length) {
    clip.hook =
      hookPrefs.enabled && !skip
        ? { text: pickHook(ideas, aspect), duration: hookPrefs.duration, ...(ideas.length > 1 ? { ideas } : {}) }
        : { text: "", duration: hookPrefs.duration, ideas };
  }
  // Karaoké et viral : avec un compte (vérifié par l'appelant) ; sinon sous-titres classiques.
  if (cues) {
    const look = typeof subtitleLook === "object" ? subtitleLook : { style: subtitleLook === true ? "karaoke" : subtitleLook === false ? "classic" : subtitleLook };
    clip.subtitles = { style: look.style, cues: cues.filter((c) => c.end > m.start && c.start < m.end) };
    const highlight = validHexColor(look.highlight);
    // Couleur du karaoké : gardée même en classique (elle resservira si l'on passe au karaoké).
    if (highlight && highlight !== KARAOKE_DEFAULT_COLOR) clip.subtitles.highlight = highlight;
  }
  if (speech?.words.length) clip.tighten = pendingTighten(removeSilences, tightenSettings);
  clip.level = { enabled: normalizeAudio };
  if (voiceCleanup !== "off") clip.voice = { enabled: true, strength: voiceCleanup };
  return clip;
}

/**
 * Passages proposés sans aucun chevauchement (deux extraits ne peuvent jamais se chevaucher,
 * sinon le second ne peut être ni créé ni exporté). Du mieux noté au moins bien noté : un passage
 * qui empiète sur un passage déjà gardé est raccourci à la frontière s'il reste assez long
 * (`minLength` secondes), sinon il est écarté. Au plus `max` passages.
 * `priority` (facultatif) passe avant la note : avec une consigne, les passages qui y
 * correspondent d'abord. Sans `priority`, seul l'ordre des notes compte.
 */
export function separateMoments<T extends { start: number; end: number; score: number }>(
  list: T[],
  minLength: number,
  max = Infinity,
  priority?: (m: T) => number,
): T[] {
  const kept: T[] = [];
  const order = (a: T, b: T) => (priority ? priority(b) - priority(a) : 0) || b.score - a.score;
  for (const m of [...list].sort(order)) {
    // Déjà montré en grande partie par des passages mieux classés : écarté plutôt que raccourci (le
    // reste, noté comme le passage entier, ne serait qu'un morceau). Seuils observés dans SupoClip.
    const length = m.end - m.start;
    const shared = kept.map((k) => Math.max(0, Math.min(m.end, k.end) - Math.max(m.start, k.start)));
    if (shared.some((s) => s > length / 3) || shared.reduce((a, s) => a + s, 0) > length / 2) continue;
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

// ---------- Durée des clips (15 à 45 s, imposée) ----------

/** Fin de phrase (point, point d'interrogation…), guillemet fermant compris. */
const SENTENCE_END = /[.!?…]["»”']?$/;
const QUESTION_END = /\?["»”']?$/;
/** Petite marge après le dernier mot (la voix ne s'arrête pas net). */
const TAIL = 0.25;
const round2 = (t: number) => Math.round(t * 100) / 100;

/**
 * Ramène un passage entre `length.min` et `length.max` secondes (15 à 45 par défaut), en coupant
 * de préférence à la fin d'une phrase, sinon à la fin d'un mot :
 * - trop long : la fin recule jusqu'à la dernière fin de phrase (ou de mot) avant la durée maximale ;
 * - trop court : la fin avance jusqu'à la durée minimale (mot en cours terminé) ; en fin de
 *   vidéo, c'est le début qui recule.
 * Vidéo plus courte que la durée minimale : toute la vidéo.
 */
export function fitClipBounds(
  range: { start: number; end: number },
  duration: number,
  words: readonly TranscriptWord[] = [],
  length: { min: number; max: number } = CLIP_SECONDS,
): { start: number; end: number } {
  const min = Math.min(length.min, duration);
  const max = Math.min(length.max, duration);
  let start = Math.min(Math.max(range.start, 0), duration);
  let end = Math.min(Math.max(range.end, start), duration);
  if (end - start > max) {
    const ends = words.filter((w) => w.end + TAIL >= start + min && w.end + TAIL <= start + max);
    const sentences = [...ends].reverse().filter((w) => SENTENCE_END.test(w.text.trim()));
    // Pas sur une question si une autre fin de phrase tient : sa réponse serait coupée.
    const last = sentences.find((w) => !QUESTION_END.test(w.text.trim())) ?? sentences[0] ?? ends[ends.length - 1];
    end = last ? padEnd(words, words.indexOf(last)) : start + max;
  } else if (end - start < min) {
    if (start + min > duration) start = Math.max(0, duration - min);
    const target = start + min;
    // Prolongé jusqu'à la fin de phrase qui suit, si elle tient dans la durée maximale ; sinon mot en cours terminé.
    const sentence = words.find((w) => w.end + TAIL > target && w.end + TAIL <= start + max && SENTENCE_END.test(w.text.trim()));
    const ongoing = sentence ?? words.find((w) => w.start < target && w.end + TAIL > target);
    end = Math.min(duration, start + max, ongoing ? padEnd(words, words.indexOf(ongoing)) : target);
  }
  return { start: round2(start), end: round2(Math.min(end, duration)) };
}

/**
 * Passages proposés ramenés à la durée imposée, puis séparés (jamais de chevauchement, chacun
 * garde au moins la durée minimale). Sert aux nouvelles analyses et aux analyses enregistrées.
 */
export function fitMoments<T extends { start: number; end: number; score: number }>(
  list: readonly T[],
  duration: number,
  words: readonly TranscriptWord[] = [],
  length: { min: number; max: number } = CLIP_SECONDS,
  /** Passe avant la note (voir `separateMoments`). */
  priority?: (m: T) => number,
): T[] {
  const fitted = list.map((m) => {
    const b = fitClipBounds(m, duration, words, length);
    return b.start === m.start && b.end === m.end ? m : { ...m, ...b };
  });
  // Une seconde de tolérance : un passage raccourci à la frontière d'un autre reste valable.
  return separateMoments(fitted, Math.max(1, Math.min(length.min, duration) - 1), Infinity, priority);
}
