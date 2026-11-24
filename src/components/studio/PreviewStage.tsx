"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { ASPECT_RATIOS, clamp, type Clip } from "@/lib/edit-plan";
import { computeCrop, cropFractions } from "@/lib/video/crop";
import { drawOverlays, loadOverlayFont } from "@/lib/video/overlays";
import { useBrandMark } from "@/state/useBrandMark";
import type { VideoInfo } from "@/lib/video/probe";
import OverlayHandle, { withPlaces, type OverlayTarget, type Place, type PlacePreview } from "./OverlayHandle";
import { t as ui } from "@/i18n";

type Position = { x: number; y: number };

interface Props {
  url: string;
  info: VideoInfo;
  clip: Clip;
  /** Position du cadre à l'instant affiché (cadrage animé compris). */
  position: Position;
  /**
   * Recadrage à la souris. Masqué depuis le 12 novembre 2026 (tous les clips en 9:16, montage
   * automatique) : sans cette fonction, le cadre ne se déplace pas. Gardé pour plus tard.
   */
  onPositionChange?: (position: Position) => void;
  time: number;
  videoRef: RefObject<HTMLVideoElement | null>;
  onPlayingChange: (playing: boolean) => void;
  /** Accroche ou sous-titres déplacés à la souris (centre du bloc, fractions de l'image exportée). */
  onPlace: (target: OverlayTarget, place: Place) => void;
  /** Clic sur l'image (hors accroche et sous-titres) : lecture / pause. */
  onTogglePlay?: () => void;
}

/**
 * Lecteur vidéo + zone gardée à l'export (recadrage simple, sans montage automatique).
 * La partie claire est ce qui sera gardé. L'accroche et les sous-titres y sont dessinés comme à
 * l'export et se déplacent à la souris.
 */
export default function PreviewStage({
  url,
  info,
  clip,
  position,
  onPositionChange,
  time,
  videoRef,
  onPlayingChange,
  onPlace,
  onTogglePlay,
}: Props) {
  const aspect = clip.aspect;
  const [preview, setPreview] = useState<PlacePreview | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; start: Position; moved: boolean } | null>(null);
  /** Le dernier geste a déplacé le cadre : son clic ne lance pas la lecture. */
  const dragged = useRef(false);

  const crop = cropFractions(
    info.width,
    info.height,
    computeCrop(info.width, info.height, aspect, position.x, position.y),
  );
  const freeX = 1 - crop.width;
  const freeY = 1 - crop.height;
  const movable = Boolean(onPositionChange) && (freeX > 0.001 || freeY > 0.001);

  return (
    <div
      ref={stageRef}
      className="relative mx-auto overflow-hidden rounded-2xl bg-black ring-1 ring-line"
      style={{
        aspectRatio: `${info.width} / ${info.height}`,
        width: `min(100%, calc(62vh * ${info.width / info.height}))`,
      }}
      onClick={() => {
        if (dragged.current) {
          dragged.current = false;
          return;
        }
        onTogglePlay?.();
      }}
    >
      <video
        ref={videoRef}
        src={url}
        playsInline
        preload="auto"
        className="absolute inset-0 h-full w-full"
        onPlay={() => onPlayingChange(true)}
        onPause={() => onPlayingChange(false)}
        onEnded={() => onPlayingChange(false)}
      />
      <div
        aria-label={movable ? ui.stage.keptZoneMovable : ui.stage.keptZone}
        className={`absolute rounded-sm outline-2 outline-white/90 ${movable ? "cursor-grab active:cursor-grabbing" : ""}`}
        style={{
          left: `${crop.left * 100}%`,
          top: `${crop.top * 100}%`,
          width: `${crop.width * 100}%`,
          height: `${crop.height * 100}%`,
          boxShadow: "0 0 0 9999px rgba(8, 8, 10, 0.66)",
          outlineStyle: "solid",
          touchAction: "none",
        }}
        onPointerDown={(e) => {
          if (!movable) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, start: position, moved: false };
          dragged.current = false;
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          const stage = stageRef.current;
          if (!d || !stage || !onPositionChange) return;
          const rect = stage.getBoundingClientRect();
          const dx = (e.clientX - d.x) / rect.width;
          const dy = (e.clientY - d.y) / rect.height;
          if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 3) {
            d.moved = true;
            dragged.current = true;
          }
          onPositionChange({
            x: freeX > 0.001 ? clamp(d.start.x + dx / freeX, 0, 1) : d.start.x,
            y: freeY > 0.001 ? clamp(d.start.y + dy / freeY, 0, 1) : d.start.y,
          });
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        {/* Repères des tiers : aident à placer le sujet. */}
        <span aria-hidden="true" className="pointer-events-none absolute inset-0">
          <span className="absolute inset-y-0 left-1/3 w-px bg-white/15" />
          <span className="absolute inset-y-0 left-2/3 w-px bg-white/15" />
          <span className="absolute inset-x-0 top-1/3 h-px bg-white/15" />
          <span className="absolute inset-x-0 top-2/3 h-px bg-white/15" />
        </span>
        <OverlayCanvas clip={withPlaces(clip, preview)} time={time} />
        {(["subtitles", "hook"] as const).map((target) => (
          <OverlayHandle
            key={target}
            target={target}
            clip={clip}
            time={time}
            frameW={exportSize(aspect).w}
            frameH={exportSize(aspect).h}
            onPreview={(place) => setPreview(place ? { [target]: place } : null)}
            onCommit={(place) => onPlace(target, place)}
          />
        ))}
        <span className="pointer-events-none absolute left-2 top-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-sm">
          {aspect}
        </span>
      </div>
    </div>
  );
}

/** Taille de l'image exportée pour ce format (le grand côté à 1920 pixels) : accroche et sous-titres y sont placés au pixel près. */
function exportSize(aspect: Clip["aspect"]): { w: number; h: number } {
  const r = ASPECT_RATIOS[aspect];
  const ratio = r.w / r.h;
  return ratio >= 1 ? { w: 1920, h: Math.round(1920 / ratio) } : { w: Math.round(1920 * ratio), h: 1920 };
}

/** Calque de l'aperçu : accroche et sous-titres, dessinés par la même fonction que l'export. */
function OverlayCanvas({ clip, time }: { clip: Clip; time: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const brand = useBrandMark();
  const [family, setFamily] = useState<string | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    loadOverlayFont().then(setFamily);
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const dpr = window.devicePixelRatio || 1;
      setSize({
        w: Math.round(entry.contentRect.width * dpr),
        h: Math.round(entry.contentRect.height * dpr),
      });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el || !family || !size.w || !size.h) return;
    if (el.width !== size.w) el.width = size.w;
    if (el.height !== size.h) el.height = size.h;
    const ctx = el.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, size.w, size.h);
    // Hors de l'extrait, rien à afficher.
    if (time < clip.start - 0.05 || time > clip.end + 0.05) return;
    drawOverlays(ctx, size.w, size.h, clip, Math.max(time, clip.start), family, brand);
  }, [clip, time, family, size, brand]);

  return <canvas ref={ref} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />;
}
