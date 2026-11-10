"use client";

/**
 * Aperçu d'un clip monté automatiquement : l'image 9:16 telle qu'elle sera exportée
 * (compositions, transitions, accroche, sous-titres), dessinée par les fonctions de l'export.
 * La vidéo d'origine reste dessous (invisible) : lecture, timeline et raccourcis inchangés.
 */
import { useEffect, useRef, useState, type RefObject } from "react";
import type { Clip } from "@/lib/edit-plan";
import { segmentIndexAt } from "@/lib/montage/geometry";
import { MODE_LABELS } from "@/lib/montage/labels";
import { createScratch, drawComposition, videoDraw, type Scratch } from "@/lib/montage/render";
import { drawOverlays, loadOverlayFont } from "@/lib/video/overlays";
import type { VideoInfo } from "@/lib/video/probe";

/** Taille de dessin de l'aperçu (moitié de l'export 1080 × 1920 ; tout est proportionnel). */
const W = 540;
const H = 960;

export default function CompositionStage({
  url,
  info,
  clip,
  time,
  videoRef,
  onPlayingChange,
}: {
  url: string;
  info: VideoInfo;
  clip: Clip;
  time: number;
  videoRef: RefObject<HTMLVideoElement | null>;
  onPlayingChange: (playing: boolean) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scratch = useRef<Scratch | null>(null);
  const [family, setFamily] = useState<string | null>(null);
  useEffect(() => {
    loadOverlayFont().then(setFamily);
    scratch.current = createScratch(W, H);
  }, []);

  const draw = () => {
    const v = videoRef.current;
    const ctx = canvasRef.current?.getContext("2d");
    if (!v || !ctx || !family || !clip.composition || v.readyState < 2) return;
    const t = Math.min(Math.max(v.currentTime, clip.start), clip.end);
    drawComposition(ctx, W, H, videoDraw(v), info.width, info.height, clip.composition, t, scratch.current);
    drawOverlays(ctx, W, H, clip, t, family);
  };
  const drawRef = useRef(draw);
  drawRef.current = draw;

  // Redessin à chaque position (lecture : la tête avance à chaque image) et après un saut.
  useEffect(() => drawRef.current(), [time, clip, family]);
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const redraw = () => drawRef.current();
    v.addEventListener("seeked", redraw);
    v.addEventListener("loadeddata", redraw);
    return () => {
      v.removeEventListener("seeked", redraw);
      v.removeEventListener("loadeddata", redraw);
    };
  }, [videoRef, url]);

  const seg = clip.composition ? clip.composition.segments[segmentIndexAt(clip.composition, Math.max(time, clip.start))] : null;

  return (
    <div
      className="relative mx-auto overflow-hidden rounded-2xl bg-black ring-1 ring-line"
      style={{ aspectRatio: "9 / 16", width: "min(100%, calc(62vh * 9 / 16))" }}
    >
      <video
        ref={videoRef}
        src={url}
        playsInline
        preload="auto"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
        onPlay={() => onPlayingChange(true)}
        onPause={() => onPlayingChange(false)}
        onEnded={() => onPlayingChange(false)}
      />
      <canvas
        ref={canvasRef}
        width={W}
        height={H}
        aria-label="Aperçu du montage automatique, tel qu'il sera exporté"
        className="absolute inset-0 h-full w-full"
      />
      {seg && (
        <span className="pointer-events-none absolute left-2 top-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-sm">
          9:16 · {MODE_LABELS[seg.mode].label}
        </span>
      )}
    </div>
  );
}
