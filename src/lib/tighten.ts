/**
 * Silences et hésitations (« montage serré ») : quelles parties d'un clip retirer, et le temps du
 * clip une fois monté.
 *
 * Moteur 2 (13 novembre 2026) : les coupes sont choisies d'après le SON du clip et la transcription
 * (lib/speech/plan.ts) — les pauses sont raccourcies selon leur place dans la phrase et le rythme
 * de la personne (pas supprimées), les respirations gardées entières, une hésitation n'est retirée
 * que si le texte et le son le confirment, chaque raccord est vérifié (lib/speech/quality.ts) et
 * rendu en fondu enchaîné (lib/speech/junction.ts). Le calcul se fait dans le navigateur, en
 * arrière-plan, pour chaque clip (lib/speech/engine.ts, state/useAutoTighten.ts).
 *
 * Moteur 3 (16 novembre 2026) : prises ratées en plus (phrase recommencée, erreur de diction
 * corrigée, mots répétés sans le vouloir). Repérées dans la transcription, vérifiées par le son
 * (lib/speech/retakes.ts, plan.ts) ; les certaines sont coupées, les autres proposées ; chacune
 * s'annule ou s'applique dans le studio (`retakeChoices`), et le choix survit aux recalculs. Une
 * coupe d'office qui laisserait un bout de plan trop court à l'image (moins de 0,2 s) n'est pas
 * appliquée d'elle-même (continuité de l'image).
 *
 * Les instants sont ceux de la vidéo source. Fonctions pures (tests/tighten.test.ts) ; l'aperçu,
 * la timeline et l'export s'en servent pour sauter les passages retirés.
 */
import type { Clip, Cut, Retake, Tighten, TightenSettings } from "./edit-plan";
import type { Loudness } from "./video/loudness";
import { isFillerWord } from "./speech/hesitations";
import { DEFAULT_TIGHTEN_SETTINGS, mergeRetakeCuts, normalizeSettings, planCuts } from "./speech/plan";

export { DEFAULT_TIGHTEN_SETTINGS, normalizeSettings };

/**
 * Version de l'algorithme. La changer quand il s'améliore : les coupes calculées par une version
 * précédente sont recalculées (elles ne sont plus appliquées en attendant).
 * 1 (12 novembre 2026) : d'après la transcription seule (blancs > 0,45 s ramenés à 0,22 s).
 * 2 (13 novembre 2026) : d'après le son et le texte (pauses raccourcies selon le contexte et le
 *   rythme, respirations gardées, hésitations vérifiées, raccords contrôlés et en fondu enchaîné).
 * 3 (16 novembre 2026) : + prises ratées (proposées ou coupées, annulables). Les pauses et
 *   hésitations sont calculées comme en version 2.
 */
export const TIGHTEN_ENGINE = 3;

/** Le mot est-il une hésitation sonore (« euh », « hmm »…) ? Sans tenir compte du contexte. */
export const isFiller = isFillerWord;

type Word = { text: string; start: number; end: number };

/**
 * Coupes d'après la transcription seule (repli prudent, quand le son du clip ne peut pas être lu) :
 * seules les longues pauses sont raccourcies, avec de larges marges ; aucune hésitation retirée.
 */
export function findCuts(words: readonly Word[], start: number, end: number, loudness?: Loudness, settings?: Partial<TightenSettings>): Cut[] {
  return planCuts({ words, start, end, loudness, settings }).cuts;
}

/**
 * Suppression à préparer pour un nouveau clip : réglages choisis, coupes calculées ensuite (son).
 * `choices` : choix déjà faits sur les prises ratées (gardés quand un réglage change).
 */
export function pendingTighten(enabled: boolean, settings?: Partial<TightenSettings> | null, choices?: Record<string, boolean>): Tighten {
  return {
    enabled,
    cuts: [],
    settings: normalizeSettings(settings),
    engine: TIGHTEN_ENGINE,
    ...(choices && Object.keys(choices).length ? { retakeChoices: choices } : {}),
  };
}

/**
 * Coupes recalculées : l'interrupteur et les choix faits sur les prises ratées pendant le calcul
 * (ou avant) sont ceux de l'utilisateur, pas ceux du calcul.
 */
export function withUserChoices(computed: Tighten, current: Tighten | undefined): Tighten {
  const next: Tighten = { ...computed, enabled: current?.enabled ?? computed.enabled };
  delete next.retakeChoices;
  const choices = current?.retakeChoices;
  if (choices && Object.keys(choices).length) next.retakeChoices = choices;
  return next;
}

/** Les coupes de ce clip sont-elles à (re)calculer ? (jamais calculées, ancienne version, bornes changées) */
export function needsTightening(clip: Pick<Clip, "start" | "end" | "tighten">): boolean {
  const t = clip.tighten;
  if (!t) return false;
  if (t.engine !== TIGHTEN_ENGINE || !t.basis) return true;
  const r = t.range;
  return !r || Math.abs(r[0] - clip.start) > 0.02 || Math.abs(r[1] - clip.end) > 0.02;
}

/** Calcul en attente : le clip est joué sans coupe en attendant (rien n'est retiré par erreur). */
export const tighteningPending = (clip: Pick<Clip, "tighten">) => Boolean(clip.tighten && (!clip.tighten.basis || clip.tighten.engine !== TIGHTEN_ENGINE));

// ---------- Prises ratées : appliquées ou non ----------

/** Plus court bout de plan acceptable à l'image de part et d'autre d'un raccord (sinon : « flash »). */
export const MIN_SHOT_PIECE = 0.2;

type ClipCuts = Pick<Clip, "tighten"> & Partial<Pick<Clip, "start" | "end" | "composition">>;

/** Changements de plan à l'image (montage intelligent), en secondes de la vidéo source. */
function shotChanges(clip: ClipCuts): number[] {
  const c = clip.composition;
  if (!c) return [];
  if (c.structure?.shots.length) return c.structure.shots.slice(1).map((s) => s.start);
  return c.segments.filter((s, i) => i > 0 && s.cut).map((s) => s.start);
}

/**
 * Continuité de l'image : la coupe laisse-t-elle un bout de plan trop court juste avant ou juste
 * après le raccord (un « flash » de quelques images) ? null si tout va bien.
 */
export function videoJoinIssue(cut: Pick<Cut, "start" | "end">, changes: readonly number[]): "before" | "after" | null {
  for (const b of changes) {
    if (b > cut.end + 1e-6 && b - cut.end < MIN_SHOT_PIECE) return "after";
    if (b < cut.start - 1e-6 && cut.start - b < MIN_SHOT_PIECE) return "before";
  }
  return null;
}

export interface RetakeState {
  retake: Retake;
  /** Coupe appliquée (choix de l'utilisateur, sinon choix automatique). */
  applied: boolean;
  /** L'utilisateur a choisi (couper ou garder). */
  chosen: boolean;
  /** Coupe d'office retenue parce qu'elle laisserait un bout de plan trop court à l'image. */
  videoIssue: boolean;
}

/** Prises ratées du clip (calcul à jour, dans les bornes), et si chacune est coupée. */
export function retakeStates(clip: ClipCuts): RetakeState[] {
  const t = clip.tighten;
  if (!t?.retakes?.length || !t.basis || t.engine !== TIGHTEN_ENGINE) return [];
  const changes = shotChanges(clip);
  return t.retakes
    .filter((r) => clip.start === undefined || clip.end === undefined || (r.cut.start >= clip.start - 1e-6 && r.cut.end <= clip.end + 1e-6))
    .map((retake) => {
      const choice = t.retakeChoices?.[retake.id];
      const videoIssue = retake.auto && choice === undefined && videoJoinIssue(retake.cut, changes) !== null;
      return { retake, applied: choice ?? (retake.auto && !videoIssue), chosen: choice !== undefined, videoIssue };
    });
}

/** Couper (true) ou garder (false) une prise ratée ; le choix est gardé si les coupes sont recalculées. */
export function chooseRetake(t: Tighten, id: string, cut: boolean): Tighten {
  return { ...t, retakeChoices: { ...t.retakeChoices, [id]: cut } };
}

// ---------- Temps du clip monté (après coupes) ----------

const merged = new WeakMap<Tighten, { key: string; cuts: Cut[] }>();

/**
 * Coupes en vigueur pour ce clip : aucune si l'option est désactivée ou si les coupes n'ont pas
 * encore été calculées par la version actuelle (anciennes coupes d'après le texte : ignorées).
 * Les prises ratées appliquées remplacent les pauses et hésitations qu'elles touchent.
 */
export const activeCuts = (clip: ClipCuts): Cut[] => {
  const t = clip.tighten;
  if (!t?.enabled || !t.basis || t.engine !== TIGHTEN_ENGINE) return [];
  let cuts = t.cuts;
  if (t.retakes?.length) {
    const applied = retakeStates({ tighten: t, composition: clip.composition }).filter((s) => s.applied);
    if (applied.length) {
      const key = applied.map((s) => s.retake.id).join("|");
      const hit = merged.get(t);
      if (hit && hit.key === key) cuts = hit.cuts;
      else {
        cuts = mergeRetakeCuts(t.cuts, applied.map((s) => s.retake.cut));
        merged.set(t, { key, cuts });
      }
    }
  }
  if (clip.start === undefined || clip.end === undefined) return cuts;
  const { start, end } = clip;
  return cuts.filter((c) => c.start >= start - 1e-6 && c.end <= end + 1e-6);
};

/** Durée retirée avant l'instant source `t`. */
export function removedBefore(cuts: readonly Cut[], t: number): number {
  let removed = 0;
  for (const c of cuts) {
    if (c.start >= t) break;
    removed += Math.min(c.end, t) - c.start;
  }
  return removed;
}

/** Durée du clip une fois monté (coupes retirées). */
export function outputDuration(clip: Pick<Clip, "start" | "end" | "tighten">): number {
  return clip.end - clip.start - removedBefore(activeCuts(clip), clip.end);
}

/** Instant source → instant dans le clip monté (0 = début du clip). */
export function sourceToOutput(clip: Pick<Clip, "start" | "end" | "tighten">, t: number): number {
  const at = Math.min(Math.max(t, clip.start), clip.end);
  return at - clip.start - removedBefore(activeCuts(clip), at);
}

/** Instant dans le clip monté → instant source (jamais dans un passage retiré). */
export function outputToSource(clip: Pick<Clip, "start" | "end" | "tighten">, out: number): number {
  let t = clip.start + Math.max(0, out);
  for (const c of activeCuts(clip)) {
    if (c.start >= t) break;
    t += c.end - c.start;
  }
  return Math.min(t, clip.end);
}

/** Lecture : si `t` tombe dans un passage retiré (ou juste avant, `lead`), l'instant où reprendre ; sinon null. */
export function skipTarget(clip: Pick<Clip, "tighten"> & Partial<Pick<Clip, "start" | "end">>, t: number, lead = 0): number | null {
  const c = activeCuts(clip).find((c) => t >= c.start - lead && t < c.end - 0.005);
  return c ? c.end : null;
}

const displayCache = new WeakMap<Clip, Clip>();

/**
 * Le clip tel qu'il est dessiné : les mots retirés (hésitations) disparaissent aussi des
 * sous-titres. Même objet tant que le clip ne change pas (les pages de sous-titres restent en cache).
 */
export function displayClip(clip: Clip): Clip {
  const cuts = activeCuts(clip);
  if (!cuts.length || !clip.subtitles) return clip;
  const cached = displayCache.get(clip);
  if (cached) return cached;
  const removed = (w: { start: number; end: number }) => {
    const mid = (w.start + w.end) / 2;
    return cuts.some((c) => mid >= c.start && mid < c.end);
  };
  const cues = clip.subtitles.cues.map((cue) => {
    if (!cue.words?.length || !cue.words.some(removed)) return cue;
    const words = cue.words.filter((w) => !removed(w));
    return { ...cue, words, text: words.map((w) => w.text).join(" ") };
  });
  const shown = { ...clip, subtitles: { ...clip.subtitles, cues } };
  displayCache.set(clip, shown);
  return shown;
}
