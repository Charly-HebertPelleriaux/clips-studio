"use client";

import { useRef, useState } from "react";
import { PRODUCT } from "@/config/product";
import { fileKey } from "@/lib/video-files";
import { destinationAfterImport } from "@/lib/journey";
import { probeVideo, VideoReadError } from "@/lib/video/probe";
import { useProject, type ImportedVideo } from "./project";

const SAMPLE_URL = "/samples/demo.mp4";

/** Télécharge la vidéo de test fournie avec le site (1 min) sous forme de fichier. */
export async function loadSampleFile(): Promise<File> {
  const res = await fetch(SAMPLE_URL);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  return new File([blob], `video-test-${PRODUCT.fileSlug}.mp4`, { type: "video/mp4", lastModified: 0 });
}

export type AnalysisResult =
  | { status: "error"; message: string }
  /** Une vidéo est ouverte : on va aux résultats (ou au montage pour reprendre un projet). */
  | { status: "done"; destination: "/studio" | "/resultats" };

function newId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/**
 * « Analyser les vidéos » : lit chaque fichier dans le navigateur (durée, image, son)
 * et écarte ceux qui ne sont pas lisibles. Rien n'est envoyé à ce stade.
 * Ensuite, la page Résultats lance la détection des clips par l'IA (avec un compte).
 */
export function useVideoAnalysis() {
  const { open, pendingResume, addImports } = useProject();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const runningRef = useRef(false);

  /**
   * `titles` : nom à donner au projet pour certains fichiers (clé : fileKey), par exemple
   * le titre YouTube d'une vidéo téléchargée depuis YouTube Studio.
   */
  const analyze = async (files: File[], titles?: Map<string, string>): Promise<AnalysisResult | null> => {
    if (runningRef.current || files.length === 0) return null; // pas de double envoi ni d'envoi vide

    const matchesResume = (f: File) =>
      pendingResume !== null && f.name === pendingResume.name && f.size === pendingResume.size;
    if (pendingResume && !files.some(matchesResume)) {
      return {
        status: "error",
        message: `Aucun fichier ne correspond à « ${pendingResume.name} ». Ajoutez la vidéo d'origine, ou annulez la reprise pour démarrer un nouveau projet.`,
      };
    }

    runningRef.current = true;
    const results: ImportedVideo[] = [];
    try {
      for (const [i, file] of files.entries()) {
        setProgress({ done: i, total: files.length });
        const key = fileKey(file);
        const base = { id: newId(), key, file, title: titles?.get(key) };
        try {
          results.push({ ...base, status: "ok", info: await probeVideo(file) });
        } catch (e) {
          // Fichier illisible = cas prévu (message affiché) ; on ne journalise que l'inattendu.
          if (!(e instanceof VideoReadError)) console.error(e);
          const message = e instanceof VideoReadError ? e.message : "Impossible de lire ce fichier vidéo.";
          results.push({ ...base, status: "error", message });
        }
      }
    } finally {
      runningRef.current = false;
      setProgress(null);
    }

    const ok = results.filter((r): r is Extract<ImportedVideo, { status: "ok" }> => r.status === "ok");
    if (ok.length === 0) {
      const first = results[0];
      return {
        status: "error",
        message:
          results.length === 1 && first.status === "error"
            ? `« ${first.file.name} » : ${first.message}`
            : "Aucune de ces vidéos n'a pu être lue. Formats conseillés : MP4, MOV ou WebM.",
      };
    }

    addImports(results);
    // On ouvre la vidéo du projet à reprendre, sinon la première lisible. Les autres (et les
    // fichiers illisibles, avec la raison) sont dans la barre latérale, « Importées pendant cette visite ».
    const direct = ok.find((v) => matchesResume(v.file)) ?? ok[0];
    open({ file: direct.file, info: direct.info });
    return { status: "done", destination: destinationAfterImport(matchesResume(direct.file)) };
  };

  return { analyze, running: progress !== null, progress };
}
