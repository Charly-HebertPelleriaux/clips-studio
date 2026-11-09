"use client";

/**
 * Reprendre un montage depuis l'historique, sans réimporter la vidéo quand c'est possible.
 *
 * Dans l'ordre :
 * 1. la vidéo est déjà ouverte → on y retourne ;
 * 2. elle a été importée pendant cette visite → on la rouvre (fichier encore en mémoire) ;
 * 3. c'est la vidéo de test du site → on la recharge ;
 * 4. le navigateur a retenu l'accès au fichier (Chrome, Edge) → on le relit, avec son accord ;
 * 5. sinon → page d'accueil avec la raison et un bouton pour resélectionner la vidéo.
 *
 * Dans les cas 1 à 4, l'ouverture restaure extraits, accroches, sous-titres et réglages
 * (voir `open` dans project.tsx). La vidéo n'est jamais copiée ni envoyée.
 */
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { PRODUCT } from "@/config/product";
import type { ProjectRecord } from "@/lib/project-history";
import { getHandle, reopenFile } from "@/lib/storage/file-handles";
import { probeVideo, VideoReadError } from "@/lib/video/probe";
import { useProject } from "./project";
import { loadSampleFile } from "./useVideoAnalysis";

const sameFile = (f: { name: string; size: number }, p: { name: string; size: number }) =>
  f.name === p.name && f.size === p.size;

export function useResume(onNavigate?: () => void) {
  const router = useRouter();
  const { state, imports, open, setPendingResume } = useProject();
  const [opening, setOpening] = useState<string | null>(null);

  const go = useCallback(
    (href: string) => {
      router.push(href);
      onNavigate?.();
    },
    [router, onNavigate],
  );

  const resume = useCallback(
    async (p: ProjectRecord) => {
      // 1. Déjà ouverte.
      if (state.source && (state.projectId === p.id || sameFile(state.source.file, p))) return go("/studio");

      // 2. Importée pendant cette visite.
      const inMemory = imports.find((v) => v.status === "ok" && sameFile(v.file, p));
      if (inMemory && inMemory.status === "ok") {
        open({ file: inMemory.file, info: inMemory.info });
        return go("/studio");
      }

      setOpening(p.id);
      try {
        let file: File | null = null;
        let reason: string | null = null;

        // 3. Vidéo de test fournie avec le site.
        if (p.name === `video-test-${PRODUCT.fileSlug}.mp4`) {
          try {
            const sample = await loadSampleFile();
            if (sameFile(sample, p)) file = sample;
          } catch (e) {
            console.error(e);
          }
        }

        // 4. Accès retenu par le navigateur.
        if (!file) {
          const handle = await getHandle(p);
          if (handle) {
            const result = await reopenFile(handle, p);
            if ("file" in result) file = result.file;
            else reason = result.message;
          } else {
            reason = `Ce navigateur n'a pas gardé l'accès à « ${p.name} ». Sélectionnez la vidéo pour reprendre le montage.`;
          }
        }

        if (file) {
          try {
            open({ file, info: await probeVideo(file) });
            return go("/studio");
          } catch (e) {
            if (!(e instanceof VideoReadError)) console.error(e);
            reason = `« ${p.name} » n'a pas pu être relue. Sélectionnez la vidéo à nouveau.`;
          }
        }

        // 5. Récupération : on explique et on propose de resélectionner le fichier.
        setPendingResume(p.id, reason);
        go("/");
      } finally {
        setOpening(null);
      }
    },
    [state.source, state.projectId, imports, open, setPendingResume, go],
  );

  return { resume, opening };
}
