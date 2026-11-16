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
import OverlayHandle, { withPlaces, type OverlayTarget, type Place, type PlacePreview } from "./OverlayHandle";
import { t as ui } from "@/i18n";

/** Taille de dessin de l'aperçu (moitié de l'export 1080 × 1920 ; tout est proportionnel). */
const W = 540;
const H = 960;
/** Taille de l'export : accroche et sous-titres y sont placés au pixel près. */
const EXPORT_W = 1080;
const EXPORT_H = 1920;

export default function CompositionStage({
  url,
  info,
  clip,
  time,
  videoRef,
  onPlayingChange,
  onPlace,
  onTogglePlay,
}: {
  url: string;
  info: VideoInfo;
  clip: Clip;
  time: number;
  videoRef: RefObject<HTMLVideoElement | null>;
  onPlayingChange: (playing: boolean) => void;
  /** Accroche ou sous-titres déplacés à la souris (centre du bloc, fractions de l'image). */
  onPlace: (target: OverlayTarget, place: Place) => void;
  /** Clic sur l'image (hors accroche et sous-titres) : lecture / pause. */
  onTogglePlay?: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [preview, setPreview] = useState<PlacePreview | null>(null);
  const shown = withPlaces(clip, preview);
  const scratch = useRef<Scratch | null>(null);
  const [family, setFamily] = useState<string | null>(null);
  useEffect(() => {
    loadOverlayFont().then(setFamily);
    scratch.current = createScratch(W, H);
  }, []);

  const draw = () => {
    const v = videoRef.current;
    const ctx = canvasRef.current?.getContext("2d");
    if (!v || !ctx || !family || !shown.composition || v.readyState < 2) return;
    const t = Math.min(Math.max(v.currentTime, shown.start), shown.end);
    drawComposition(ctx, W, H, videoDraw(v), info.width, info.height, shown.composition, t, scratch.current);
    drawOverlays(ctx, W, H, shown, t, family);
  };
  const drawRef = useRef(draw);
  drawRef.current = draw;

  // Redessin à chaque position (lecture : la tête avance à chaque image) et après un saut.
  useEffect(() => drawRef.current(), [time, shown, family]);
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
      onClick={() => onTogglePlay?.()}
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
        aria-label={ui.stage.montagePreview}
        className="absolute inset-0 h-full w-full"
      />
      {(["subtitles", "hook"] as const).map((target) => (
        <OverlayHandle
          key={target}
          target={target}
          clip={clip}
          time={time}
          frameW={EXPORT_W}
          frameH={EXPORT_H}
          onPreview={(place) => setPreview(place ? { [target]: place } : null)}
          onCommit={(place) => onPlace(target, place)}
        />
      ))}
      {seg && (
        <span className="pointer-events-none absolute left-2 top-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-sm">
          9:16 · {MODE_LABELS[seg.mode].label}
        </span>
      )}
    </div>
  );
}
