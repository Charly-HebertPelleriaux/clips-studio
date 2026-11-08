/**
 * Le « plan de montage » : le contrat entre la décision et l'exécution.
 *
 * Aujourd'hui c'est l'utilisateur qui le remplit à la main dans le studio.
 * Demain l'IA produira exactement ce même format, et le moteur vidéo
 * (navigateur, puis serveur de rendu) l'exécutera sans savoir qui l'a écrit.
 */

export type AspectRatio = "9:16" | "1:1" | "16:9";
export type Resolution = "720p" | "1080p";

export const ASPECT_RATIOS: Record<
  AspectRatio,
  { w: number; h: number; label: string; hint: string }
> = {
  "9:16": { w: 9, h: 16, label: "9:16", hint: "TikTok, Reels, Shorts" },
  "1:1": { w: 1, h: 1, label: "1:1", hint: "Carré, fil Instagram" },
  "16:9": { w: 16, h: 9, label: "16:9", hint: "YouTube classique" },
};

export const RESOLUTIONS: Resolution[] = ["720p", "1080p"];

/** Durée minimale d'un extrait, en secondes. */
export const MIN_CLIP_SECONDS = 1;

export interface Framing {
  /** Pour l'instant le cadrage est réglé à la main ; "face" arrivera avec l'IA. */
  mode: "manual";
  /** Position horizontale de la zone gardée : 0 = à gauche, 1 = à droite. */
  x: number;
  /** Position verticale de la zone gardée : 0 = en haut, 1 = en bas. */
  y: number;
}

export interface Clip {
  id: string;
  /** Début, en secondes depuis le début de la vidéo source. */
  start: number;
  /** Fin, en secondes. */
  end: number;
  aspect: AspectRatio;
  framing: Framing;
}

export interface EditPlan {
  version: 1;
  sourceName: string;
  sourceDuration: number;
  clips: Clip[];
}

export function createClip(
  start: number,
  end: number,
  aspect: AspectRatio = "9:16",
): Clip {
  return {
    id: newId(),
    start,
    end,
    aspect,
    framing: { mode: "manual", x: 0.5, y: 0.5 },
  };
}

/**
 * Vérifie qu'un extrait est exécutable sur une vidéo de durée `duration`.
 * Renvoie la liste des problèmes en français (vide = tout va bien).
 */
export function validateClip(clip: Clip, duration: number): string[] {
  const errors: string[] = [];
  if (!Number.isFinite(clip.start) || !Number.isFinite(clip.end)) {
    errors.push("Le début et la fin doivent être des nombres.");
    return errors;
  }
  if (clip.start < 0) errors.push("Le début ne peut pas être négatif.");
  if (clip.end > duration + 0.001)
    errors.push("La fin dépasse la durée de la vidéo.");
  if (clip.end - clip.start < MIN_CLIP_SECONDS)
    errors.push(`Un extrait doit durer au moins ${MIN_CLIP_SECONDS} s.`);
  if (!(clip.aspect in ASPECT_RATIOS)) errors.push("Format inconnu.");
  for (const v of [clip.framing.x, clip.framing.y]) {
    if (!(v >= 0 && v <= 1)) {
      errors.push("Le cadrage doit être compris entre 0 et 1.");
      break;
    }
  }
  return errors;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID().slice(0, 8);
  }
  return Math.random().toString(36).slice(2, 10);
}
