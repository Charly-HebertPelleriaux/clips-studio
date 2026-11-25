/**
 * Annuler / rétablir (Ctrl+Z, Ctrl+Maj+Z) les modifications faites dans le studio.
 *
 * Chaque étape garde le clip tel qu'il était avant la modification. Seules les modifications
 * de l'utilisateur comptent (pas les calculs automatiques : coupes, B-Roll, mesures du son).
 */
import { overlapError, type Clip } from "./edit-plan";

export interface ClipHistory {
  past: Clip[];
  future: Clip[];
  /** Heure de la dernière modification gardée (0 : la prochaine ouvre une nouvelle étape). */
  at: number;
}

export const EMPTY_HISTORY: ClipHistory = { past: [], future: [], at: 0 };

const LIMIT = 100;
/** Glisser une poignée ou taper un texte : une rafale de modifications = une seule étape. */
const MERGE_MS = 800;

/** Note `before` (le clip avant la modification faite à l'instant `at`). */
export function recordEdit(h: ClipHistory, before: Clip, at: number): ClipHistory {
  const last = h.past[h.past.length - 1];
  if (last?.id === before.id && at - h.at < MERGE_MS) return { ...h, future: [], at };
  return { past: [...h.past, before].slice(-LIMIT), future: [], at };
}

/**
 * Remonte (undo) ou redescend (redo) d'une étape : le clip à remettre et l'historique suivant,
 * ou null s'il n'y a rien à faire. Un clip qui n'existe plus ou qui en chevaucherait un autre
 * (ajouté entre-temps) bloque l'étape plutôt que de casser le projet.
 */
export function travel(h: ClipHistory, clips: Clip[], dir: "undo" | "redo"): { clip: Clip; history: ClipHistory } | null {
  const from = dir === "undo" ? h.past : h.future;
  const clip = from[from.length - 1];
  const current = clip && clips.find((c) => c.id === clip.id);
  if (!current || overlapError(clip, clips)) return null;
  const rest = from.slice(0, -1);
  const to = [...(dir === "undo" ? h.future : h.past), current];
  return { clip, history: dir === "undo" ? { past: rest, future: to, at: 0 } : { past: to, future: rest, at: 0 } };
}
