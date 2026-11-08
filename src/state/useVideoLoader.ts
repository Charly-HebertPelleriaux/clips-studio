"use client";

import { useState } from "react";
import { PRODUCT } from "@/config/product";
import { probeVideo, VideoReadError } from "@/lib/video/probe";
import { useProject } from "./project";

const SAMPLE_URL = "/samples/demo.mp4";

/** Lit une vidéo locale (ou la vidéo de test) et l'ouvre dans le projet. */
export function useVideoLoader(onLoaded?: () => void) {
  const { open } = useProject();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadFile = async (file: File) => {
    setLoading(true);
    setError(null);
    try {
      const info = await probeVideo(file);
      open({ file, info });
      onLoaded?.();
    } catch (e) {
      console.error(e);
      setError(e instanceof VideoReadError ? e.message : "Impossible de lire ce fichier vidéo.");
    } finally {
      setLoading(false);
    }
  };

  const loadSample = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(SAMPLE_URL);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      await loadFile(new File([blob], `video-test-${PRODUCT.fileSlug}.mp4`, { type: "video/mp4" }));
    } catch (e) {
      console.error(e);
      setError("La vidéo de test n'a pas pu être chargée.");
      setLoading(false);
    }
  };

  return { loading, error, loadFile, loadSample };
}
