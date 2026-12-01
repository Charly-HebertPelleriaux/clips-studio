"use client";

/**
 * Exporter un clip puis le télécharger, en un geste (studio : onglet « Exportation » et
 * « Exporter » des moments forts). Déjà exporté : simple téléchargement.
 *
 * `exportWhenReady` sert aux clips tout juste créés (depuis un moment fort) : l'export part dès
 * que le clip est dans le projet (au rendu suivant).
 */
import { useCallback, useEffect, useState } from "react";
import { reactionSignal } from "@/lib/ai/reactions";
import { brandFontOf } from "@/lib/brand/kit";
import { brandMarkOf, brandOverlayOf } from "@/lib/brand/logo";
import { clipFileStem, outputAspect, type Clip } from "@/lib/edit-plan";
import { withOverride } from "@/lib/preferences";
import { buildSrt, clipSrtCues, srtBlob } from "@/lib/srt";
import { coverTime } from "@/lib/video/cover";
import { brandKitById } from "./brand";
import { usePreferences } from "./preferences";
import { useProject, type ExportState } from "./project";
import { useTranscript } from "./transcript";

export function download(url: string, fileName: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
}

/**
 * Sous-titres du clip en .srt, téléchargés tout de suite (rien n'est envoyé ni recalculé).
 * Même nom que la vidéo exportée : les lecteurs les chargent seuls. Renvoie false s'il n'y a rien.
 */
export function downloadSubtitles(clip: Clip, sourceName: string, clipNumber: number): boolean {
  const cues = clipSrtCues(clip);
  if (!cues.length) return false;
  const url = URL.createObjectURL(srtBlob(buildSrt(cues)));
  download(url, `${clipFileStem(sourceName, clipNumber, outputAspect(clip))}.srt`);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}

/**
 * Image de couverture du clip (JPEG), téléchargée tout de suite : l'instant le plus expressif
 * (réactions visibles mesurées pendant l'analyse), avec l'accroche et le logo du Brand Kit.
 */
export function useCoverDownload() {
  const { state } = useProject();
  const { preferences } = usePreferences();
  const { state: transcript } = useTranscript();
  return useCallback(
    async (clip: Clip, clipNumber: number) => {
      const file = state.source?.file;
      if (!file) return;
      const tr = transcript.status === "done" ? transcript.transcript : null;
      const signal = tr ? reactionSignal(tr.reactions, tr.words, clip.start, clip.end, tr.sounds, tr.loudness) : null;
      const kit = await brandKitById(withOverride(preferences, state.prefsOverride).brandKit);
      const { exportCover } = await import("@/lib/video/export-clip");
      const r = await exportCover({
        file,
        clip,
        clipNumber,
        time: coverTime(clip, signal?.cues ?? null),
        brand: brandOverlayOf(kit, await brandMarkOf(kit)),
        font: kit ? brandFontOf(kit.font) : null,
      });
      const url = URL.createObjectURL(r.blob);
      download(url, r.fileName);
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    },
    [state.source, state.prefsOverride, preferences, transcript],
  );
}

export function useClipExport() {
  const { state, exportOne } = useProject();
  const exports = state.exports;

  const exportAndDownload = useCallback(
    async (id: string): Promise<ExportState | null> => {
      const known = exports[id];
      if (known?.status === "done") {
        download(known.url, known.fileName);
        return known;
      }
      if (known?.status === "running") return known;
      const r = await exportOne(id);
      if (r?.status === "done") download(r.url, r.fileName);
      return r;
    },
    [exports, exportOne],
  );

  const [pending, setPending] = useState<string | null>(null);
  useEffect(() => {
    if (!pending || !state.clips.some((c) => c.id === pending)) return;
    setPending(null);
    void exportAndDownload(pending);
  }, [pending, state.clips, exportAndDownload]);

  return { exportAndDownload, exportWhenReady: setPending };
}
