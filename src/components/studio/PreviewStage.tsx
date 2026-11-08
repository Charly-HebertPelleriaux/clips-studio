"use client";

import { useRef, type RefObject } from "react";
import { clamp, type AspectRatio, type Framing } from "@/lib/edit-plan";
import { computeCrop, cropFractions } from "@/lib/video/crop";
import type { VideoInfo } from "@/lib/video/probe";

interface Props {
  url: string;
  info: VideoInfo;
  aspect: AspectRatio;
  framing: Framing;
  onFramingChange: (framing: Framing) => void;
  videoRef: RefObject<HTMLVideoElement | null>;
  onPlayingChange: (playing: boolean) => void;
}

/**
 * Lecteur vidéo + zone de recadrage.
 * La partie claire est ce qui sera gardé ; on la déplace à la souris.
 */
export default function PreviewStage({
  url,
  info,
  aspect,
  framing,
  onFramingChange,
  videoRef,
  onPlayingChange,
}: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; start: Framing } | null>(null);

  const crop = cropFractions(
    info.width,
    info.height,
    computeCrop(info.width, info.height, aspect, framing.x, framing.y),
  );
  const freeX = 1 - crop.width;
  const freeY = 1 - crop.height;
  const movable = freeX > 0.001 || freeY > 0.001;

  return (
    <div
      ref={stageRef}
      className="relative mx-auto overflow-hidden rounded-2xl bg-black ring-1 ring-line"
      style={{
        aspectRatio: `${info.width} / ${info.height}`,
        width: `min(100%, calc(62vh * ${info.width / info.height}))`,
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
        aria-label="Zone gardée à l'export, déplaçable à la souris"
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
          drag.current = { x: e.clientX, y: e.clientY, start: framing };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          const stage = stageRef.current;
          if (!d || !stage) return;
          const rect = stage.getBoundingClientRect();
          const dx = (e.clientX - d.x) / rect.width;
          const dy = (e.clientY - d.y) / rect.height;
          onFramingChange({
            ...d.start,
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
        <span className="pointer-events-none absolute left-2 top-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-sm">
          {aspect}
        </span>
      </div>
    </div>
  );
}
