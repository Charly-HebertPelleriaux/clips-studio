"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { button } from "@/components/ui/button";
import { IconAlert, IconClock } from "@/components/ui/icons";
import { canPickFiles, pickVideoFiles } from "@/lib/storage/file-handles";
import { useProject } from "@/state/project";
import { useVideoAnalysis } from "@/state/useVideoAnalysis";

/**
 * Projet de l'historique dont la vidéo n'a pas pu être rouverte toute seule (fichier déplacé,
 * accès non autorisé, autre navigateur…) : on dit pourquoi et on propose de la resélectionner.
 * La vidéo choisie doit être la même (nom et taille) : le montage est alors restauré.
 */
export default function ResumeBanner() {
  const router = useRouter();
  const { pendingResume, pendingResumeReason, setPendingResume } = useProject();
  const { analyze, running } = useVideoAnalysis();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  if (!pendingResume) return null;
  const n = pendingResume.clips.length;

  const resumeWith = async (files: File[]) => {
    setError(null);
    const result = await analyze(files);
    if (!result) return;
    if (result.status === "error") setError(result.message);
    else router.push(result.destination);
  };

  const choose = async () => {
    if (!canPickFiles()) return input.current?.click();
    try {
      const picked = await pickVideoFiles(false);
      if (picked) await resumeWith(picked);
    } catch (e) {
      console.error(e);
      input.current?.click();
    }
  };

  return (
    <div
      className="mb-4 flex gap-3 rounded-2xl border border-accent/30 bg-accent/[0.07] px-4 py-3.5 text-left animate-fade-in"
      role="status"
    >
      <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-accent/15 text-accent">
        <IconClock className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-fg">Reprendre « {pendingResume.name} »</p>
        <p className="mt-0.5 text-[13px] leading-relaxed text-muted">
          {pendingResumeReason ?? "Sélectionnez la vidéo pour retrouver votre montage."} {n} extrait
          {n > 1 ? "s" : ""} enregistré{n > 1 ? "s" : ""} : ils reviendront avec leurs accroches, sous-titres et
          réglages.
        </p>
        {error && (
          <p role="alert" className="mt-1.5 flex items-start gap-1.5 text-xs text-danger">
            <IconAlert className="mt-px h-3.5 w-3.5 shrink-0" />
            {error}
          </p>
        )}
        <div className="mt-2.5 flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => void choose()} disabled={running} className={button("primary", "sm")}>
            {running ? "Ouverture…" : "Sélectionner la vidéo"}
          </button>
          <button
            type="button"
            onClick={() => setPendingResume(null)}
            className="rounded text-[13px] font-semibold text-muted underline decoration-line-strong underline-offset-4 hover:text-fg"
          >
            Annuler la reprise
          </button>
        </div>
        <input
          ref={input}
          type="file"
          accept="video/*,.mp4,.mov,.m4v,.webm,.mkv"
          hidden
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (files.length) void resumeWith(files);
          }}
        />
      </div>
    </div>
  );
}
