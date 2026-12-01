"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { button } from "@/components/ui/button";
import { IconAlert, IconClock } from "@/components/ui/icons";
import { projectTitle } from "@/lib/project-history";
import { canPickFiles, pickVideoFiles } from "@/lib/storage/file-handles";
import { useProject } from "@/state/project";
import { useVideoAnalysis } from "@/state/useVideoAnalysis";
import { t } from "@/i18n";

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
      className="mb-4 flex gap-3 rounded-card border border-accent/30 bg-accent/[0.07] px-4 py-3.5 text-left animate-fade-in"
      role="status"
    >
      <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-control bg-accent/15 text-accent">
        <IconClock className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-body font-semibold text-fg">{t.resume.title(projectTitle(pendingResume))}</p>
        <p className="mt-0.5 text-ui leading-relaxed text-muted">
          {pendingResumeReason ?? t.errors.fileSelect} · {t.sidebar.clipCount(n)}
        </p>
        {error && (
          <p role="alert" className="mt-1.5 flex items-start gap-1.5 text-caption text-danger">
            <IconAlert className="mt-px h-3.5 w-3.5 shrink-0" />
            {error}
          </p>
        )}
        <div className="mt-2.5 flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => void choose()} disabled={running} className={button("primary", "sm")}>
            {running ? t.resume.opening : t.resume.selectVideo}
          </button>
          <button
            type="button"
            onClick={() => setPendingResume(null)}
            className="rounded text-ui font-semibold text-muted underline decoration-line-strong underline-offset-4 hover:text-fg"
          >
            {t.common.cancel}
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
