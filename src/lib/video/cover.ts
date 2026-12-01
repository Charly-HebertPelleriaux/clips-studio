/**
 * Image de couverture d'un clip (Reels et TikTok permettent d'en choisir une) : l'instant le plus
 * expressif du clip, avec l'accroche, au format exporté. Idée vue dans AutoClip (MIT) et OpenShorts ;
 * ici sans IA ni appel réseau : les réactions visibles déjà mesurées pendant l'analyse
 * (lib/ai/reactions.ts) désignent l'instant. Rendu : exportCover (export-clip.ts).
 */
import type { Clip } from "../edit-plan";
import type { ReactionCue } from "../ai/reactions";
import { activeCuts } from "../tighten";

/** Sans réaction mesurée : un peu après le début (la première image est souvent un mouvement). */
const DEFAULT_OFFSET = 1;

/**
 * Instant de la couverture, en secondes de la vidéo source : la réaction de visage la plus marquée
 * (rire, surprise, sourire… pas un simple mouvement), sinon 1 s après le début ; jamais dans un
 * passage retiré (silence, hésitation), ni hors du clip.
 */
export function coverTime(clip: Pick<Clip, "start" | "end" | "tighten" | "composition">, cues: readonly ReactionCue[] | null): number {
  const faces = (cues ?? []).filter((c) => c.kind !== "motion");
  const best = faces.reduce<ReactionCue | null>((a, c) => (!a || c.points > a.points ? c : a), null);
  let t = clip.start + (best ? best.at : Math.min(DEFAULT_OFFSET, (clip.end - clip.start) / 3));
  for (const cut of activeCuts(clip)) if (t >= cut.start && t < cut.end) t = cut.end;
  return Math.min(Math.max(t, clip.start), clip.end - 0.05);
}
