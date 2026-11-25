"use client";

/**
 * Aperçu d'un clip monté automatiquement : l'image 9:16 telle qu'elle sera exportée
 * (compositions, transitions, accroche, sous-titres), dessinée par les fonctions de l'export.
 * La vidéo d'origine reste dessous (invisible) : lecture, timeline et raccourcis inchangés.
 *
 * B-Roll automatiques (Pro, Ultra) : pendant un passage illustré, la vidéo Pixabay (fichier léger)
 * remplit l'image 9:16 à la place de la composition, avec son propre montage intelligent (recadrage
 * centré tant qu'il n'est pas calculé), synchronisée avec la lecture ; l'accroche et les sous-titres
 * restent par-dessus. Les vidéos d'illustration sont muettes (le son reste celui du clip).
 */
import { useEffect, useRef, useState, type RefObject } from "react";
import { activeBroll, brollComposition, brollMediaTime } from "@/lib/broll/plan";
import type { BrollSlot, Clip } from "@/lib/edit-plan";
import { segmentIndexAt } from "@/lib/montage/geometry";
import { MODE_LABELS } from "@/lib/montage/labels";
import { createScratch, drawComposition, videoDraw, type Scratch } from "@/lib/montage/render";
import { drawOverlays } from "@/lib/video/overlays";
import { useActiveOverlayFace, useBrandOverlay } from "@/state/useBrandMark";
import type { VideoInfo } from "@/lib/video/probe";
import OverlayHandle, { withPlaces, type OverlayTarget, type Place, type PlacePreview } from "./OverlayHandle";
import { t as ui } from "@/i18n";

/** Taille de dessin de l'aperçu (moitié de l'export 1080 × 1920 ; tout est proportionnel). */
const W = 540;
const H = 960;
/** Écart toléré entre la vidéo d'illustration et la lecture avant de la recaler (secondes). */
const BROLL_DRIFT = 0.35;

/** Dessine `media` pour remplir tout le cadre (recadrage centré, sans bandes). */
function drawCover(ctx: CanvasRenderingContext2D, media: HTMLVideoElement, w: number, h: number) {
  const mw = media.videoWidth;
  const mh = media.videoHeight;
  if (!mw || !mh) return false;
  const scale = Math.max(w / mw, h / mh);
  const sw = w / scale;
  const sh = h / scale;
  ctx.drawImage(media, (mw - sw) / 2, (mh - sh) / 2, sw, sh, 0, 0, w, h);
  return true;
}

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
  /** Vidéos d'illustration du clip (une par passage illustré), par identifiant de passage. */
  const brollMedia = useRef(new Map<string, HTMLVideoElement>());
  const brollSlots = shown.broll?.status === "ready" ? shown.broll.slots.filter((x): x is BrollSlot & { choice: NonNullable<BrollSlot["choice"]> } => Boolean(x.choice)) : [];
  const family = useActiveOverlayFace();
  const brand = useBrandOverlay();
  useEffect(() => {
    scratch.current = createScratch(W, H);
  }, []);

  const draw = () => {
    const v = videoRef.current;
    const ctx = canvasRef.current?.getContext("2d");
    if (!v || !ctx || !family || !shown.composition || v.readyState < 2) return;
    const t = Math.min(Math.max(v.currentTime, shown.start), shown.end);
    drawComposition(ctx, W, H, videoDraw(v), info.width, info.height, shown.composition, t, scratch.current);
    drawBroll(ctx, v, t);
    drawOverlays(ctx, W, H, shown, t, family, brand);
  };

  /** Passage illustré : la vidéo d'illustration, recalée sur la lecture, remplit le cadre. */
  const drawBroll = (ctx: CanvasRenderingContext2D, v: HTMLVideoElement, t: number) => {
    const slot = activeBroll(shown, t);
    for (const [id, media] of brollMedia.current) if (id !== slot?.id && !media.paused) media.pause();
    if (!slot) return;
    const media = brollMedia.current.get(slot.id);
    if (!media || media.readyState < 2) return;
    const target = brollMediaTime(shown, slot, t);
    if (v.paused) {
      if (!media.paused) media.pause();
      if (Math.abs(media.currentTime - target) > 0.05) media.currentTime = target;
    } else {
      if (Math.abs(media.currentTime - target) > BROLL_DRIFT) media.currentTime = target;
      if (media.paused) void media.play().catch(() => {});
    }
    const montage = brollComposition(slot);
    if (!montage || !drawComposition(ctx, W, H, videoDraw(media), media.videoWidth, media.videoHeight, montage, target, scratch.current)) drawCover(ctx, media, W, H);
  };
  const drawRef = useRef(draw);
  drawRef.current = draw;

  // Redessin à chaque position (lecture : la tête avance à chaque image) et après un saut.
  useEffect(() => drawRef.current(), [time, shown, family, brand]);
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
  const brollShown = activeBroll(shown, Math.max(time, clip.start));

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
        onPause={() => {
          onPlayingChange(false);
          for (const media of brollMedia.current.values()) media.pause();
        }}
        onEnded={() => onPlayingChange(false)}
      />
      {/* Vidéos d'illustration (fichiers légers, muets), dessinées dans l'aperçu pendant leur passage. */}
      {brollSlots.map((slot) => (
        <video
          key={`${slot.id}|${slot.choice.id}`}
          ref={(el) => {
            if (el) brollMedia.current.set(slot.id, el);
            else brollMedia.current.delete(slot.id);
          }}
          src={slot.choice.preview.url}
          muted
          playsInline
          preload="auto"
          aria-hidden="true"
          onLoadedData={() => drawRef.current()}
          onSeeked={() => drawRef.current()}
          className="pointer-events-none absolute left-0 top-0 h-px w-px opacity-0"
        />
      ))}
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
      {brollShown && (
        <a
          href={brollShown.choice?.page}
          target="_blank"
          rel="noreferrer"
          onClick={(e) => e.stopPropagation()}
          title={ui.broll.credit(brollShown.choice?.author ?? "Pixabay")}
          className="absolute right-2 top-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-sm hover:bg-black/85"
        >
          {ui.broll.badge}
        </a>
      )}
      {seg && (
        <span className="pointer-events-none absolute left-2 top-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-sm">
          9:16 · {MODE_LABELS[seg.mode].label}
        </span>
      )}
    </div>
  );
}
