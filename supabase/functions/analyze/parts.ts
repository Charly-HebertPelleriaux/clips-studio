/**
 * Analyse d'une vidéo longue en plusieurs appels simultanés (26 nov. 2026).
 *
 * Un seul appel pour 10 passages détaillés sur 31 min dépassait l'heure limite de 130 s (Supabase
 * gratuit coupe à 150 s). La vidéo est donc découpée en tranches analysées en parallèle : chaque
 * tranche détaille moins de passages, la réponse arrive d'autant plus vite. Puis une re-vérification
 * fusionne les réponses : deux passages sur la même période (bord de tranche) ne sont jamais gardés
 * ensemble, seul le meilleur reste, et le plafond de l'offre s'applique à la liste fusionnée.
 * Jusqu'à PART_SECONDS, une seule tranche : demande envoyée à Gemini exactement comme avant.
 */

/** Durée de vidéo confiée à un appel. */
export const PART_SECONDS = 600;
/** Appels simultanés au plus (quotas de Google par minute). */
export const MAX_PARTS = 8;
/** Transcription ajoutée avant une tranche, pour comprendre ce qui précède. */
const CONTEXT_SECONDS = 30;

export interface Part {
  /** Les passages proposés par cette tranche commencent entre from et to (secondes). */
  from: number;
  to: number;
  /** Passages demandés à cette tranche. */
  count: number;
}

/**
 * Tranches de PART_SECONDS environ, de durées égales. Chacune propose un peu plus que sa part
 * (×1,5) : une tranche riche en bons passages n'est pas bridée, la fusion garde les meilleurs.
 */
export function splitParts(duration: number, count: number): Part[] {
  const n = Math.min(MAX_PARTS, Math.max(1, Math.ceil(duration / PART_SECONDS)));
  if (n === 1) return [{ from: 0, to: duration, count }];
  const size = duration / n;
  const each = Math.min(count, Math.ceil((count * 1.5) / n));
  return Array.from({ length: n }, (_, i) => ({ from: i * size, to: i === n - 1 ? duration : (i + 1) * size, count: each }));
}

/** Lignes d'une tranche : un peu de contexte avant, et assez après pour finir un passage commencé à la fin. */
export function partLines<L extends { t: number }>(lines: L[], part: Part, maxSeconds: number): L[] {
  return lines.filter((l) => l.t >= part.from - CONTEXT_SECONDS && l.t < part.to + maxSeconds);
}

/**
 * Re-vérification des passages de toutes les tranches : du meilleur au moins bon (avec une consigne,
 * ceux qui y correspondent d'abord), un passage qui chevauche un passage déjà gardé (même période)
 * est écarté ; puis le plafond.
 */
export function mergeMoments<T extends { start?: unknown; end?: unknown; score: number; focusMatch?: unknown }>(
  lists: T[][],
  count: number,
  focus: boolean,
): T[] {
  const rank = (m: T) => (focus && m.focusMatch === true ? 1000 : 0) + m.score;
  const all = lists
    .flat()
    .filter((m) => Number.isFinite(Number(m.start)) && Number.isFinite(Number(m.end)))
    .sort((a, b) => rank(b) - rank(a));
  const kept: T[] = [];
  for (const m of all) {
    if (kept.length >= count) break;
    if (kept.some((k) => Number(m.start) < Number(k.end) && Number(k.start) < Number(m.end))) continue;
    kept.push(m);
  }
  return kept;
}

/** Ce que dit la vidéo, réuni depuis les tranches : sujet de la première, résumés à la suite, références sans doublon. */
export function mergeVideo(list: unknown[]): unknown {
  const v = list.filter((x): x is Record<string, unknown> => !!x && typeof x === "object");
  if (v.length <= 1) return v[0] ?? null;
  const strings = (k: string) => [...new Set(v.flatMap((x) => (Array.isArray(x[k]) ? x[k].filter((s): s is string => typeof s === "string") : [])))];
  return {
    topic: v[0].topic,
    summary: v.map((x) => x.summary).filter((s) => typeof s === "string" && s).join(" "),
    references: strings("references"),
    recentTopics: strings("recentTopics"),
  };
}
