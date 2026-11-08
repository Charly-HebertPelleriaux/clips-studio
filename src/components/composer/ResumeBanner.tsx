"use client";

import { IconClock } from "@/components/ui/icons";
import { useProject } from "@/state/project";

/**
 * Affiché au-dessus de la barre d'import quand on rouvre un projet de l'historique :
 * la vidéo n'est jamais stockée, il faut donc la sélectionner à nouveau.
 */
export default function ResumeBanner() {
  const { pendingResume, setPendingResume } = useProject();
  if (!pendingResume) return null;
  const n = pendingResume.clips.length;

  return (
    <div className="mb-4 flex gap-3 rounded-2xl border border-accent/30 bg-accent/[0.07] px-4 py-3.5 text-left animate-fade-in" role="status">
      <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-accent/15 text-accent">
        <IconClock className="h-4 w-4" />
      </span>
      <div className="min-w-0">
      <p className="truncate text-sm font-semibold text-fg">Reprendre « {pendingResume.name} »</p>
      <p className="mt-0.5 text-[13px] leading-relaxed text-muted">
        {n} extrait{n > 1 ? "s" : ""} enregistré{n > 1 ? "s" : ""}. La vidéo n&apos;est jamais stockée :
        ajoutez à nouveau ce fichier avec + pour retrouver votre montage.
      </p>
      <button
        type="button"
        onClick={() => setPendingResume(null)}
        className="mt-1.5 rounded text-[13px] font-semibold text-muted underline decoration-line-strong underline-offset-4 hover:text-fg"
      >
        Annuler la reprise
      </button>
      </div>
    </div>
  );
}
