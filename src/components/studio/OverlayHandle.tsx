"use client";

/**
 * Déplacement de l'accroche ou des sous-titres à la souris, directement sur l'aperçu, avec des
 * repères qui aimantent le bloc (comme dans Canva) :
 * - centre de l'image (vertical et horizontal), marges de sécurité des réseaux ;
 * - accroche : haut habituel ; en écran partagé, jonction webcam / écran, juste sous la webcam,
 *   sous le visage ; au-dessus des sous-titres ;
 * - sous-titres : position habituelle, limite basse de la zone sûre, sous l'accroche ; en écran
 *   partagé, jonction webcam / écran.
 * Alt (⌥) maintenu : déplacement libre, sans aimantation. Flèches : 1 pixel de l'export
 * (Maj : 10 pixels). Échap pendant le déplacement : annule.
 *
 * Tout est calculé à la taille de l'export (`frameW` × `frameH`), puis affiché à l'échelle de
 * l'aperçu : la position choisie est exactement celle de la vidéo exportée.
 * Les sous-titres se déplacent quand l'un d'eux est affiché (mettre en pause pendant qu'il parle).
 */
import { useEffect, useRef, useState } from "react";
import type { Clip } from "@/lib/edit-plan";
import {
  captionRectAt,
  hookGuides,
  hookRectAt,
  snapHook,
  subtitleGuides,
  type HookGuide,
} from "@/lib/video/overlays";
import { useActiveOverlayFace } from "@/state/useBrandMark";
import { t as ui } from "@/i18n";

export type OverlayTarget = "hook" | "subtitles";
export type Place = { x: number; y: number };
type Box = { x: number; y: number; w: number; h: number };

/** Positions affichées pendant un déplacement (avant de l'enregistrer). */
export type PlacePreview = Partial<Record<OverlayTarget, Place>>;

/** Le clip avec l'accroche et les sous-titres aux positions en cours de déplacement. */
export function withPlaces(clip: Clip, preview: PlacePreview | null): Clip {
  if (!preview) return clip;
  let next = clip;
  if (preview.hook && clip.hook) next = { ...next, hook: { ...clip.hook, place: preview.hook } };
  if (preview.subtitles && clip.subtitles) next = { ...next, subtitles: { ...clip.subtitles, place: preview.subtitles } };
  return next;
}

/** Distance d'aimantation, en pixels de l'écran. */
const SNAP_PX = 6;
/** Mouvement minimal avant de commencer à déplacer (un simple clic sélectionne). */
const DRAG_START_PX = 3;

const NAMES: Record<OverlayTarget, { readonly aria: string; readonly title: string }> = {
  hook: {
    get aria() {
      return ui.stage.hookAria;
    },
    get title() {
      return ui.stage.hookTitle;
    },
  },
  subtitles: {
    get aria() {
      return ui.stage.subtitlesAria;
    },
    get title() {
      return ui.stage.subtitlesTitle;
    },
  },
};

export default function OverlayHandle({
  target,
  clip,
  time,
  frameW,
  frameH,
  onPreview,
  onCommit,
}: {
  target: OverlayTarget;
  clip: Clip;
  time: number;
  /** Taille de l'image exportée (pixels). */
  frameW: number;
  frameH: number;
  /** Position affichée pendant le déplacement (null : position enregistrée). */
  onPreview: (place: Place | null) => void;
  /** Position définitive (fin du déplacement, flèches). */
  onCommit: (place: Place) => void;
}) {
  const layerRef = useRef<HTMLDivElement>(null);
  // Même police que le dessin (celle du Brand Kit s'il y en a une) : le cadre colle au texte.
  const family = useActiveOverlayFace();
  const [scale, setScale] = useState(0);
  const measure = useRef<CanvasRenderingContext2D | null>(null);
  const drag = useRef<{ id: number; x: number; y: number; box: Box; moved: boolean } | null>(null);
  const [live, setLive] = useState<{ box: Box; x: HookGuide | null; y: HookGuide | null } | null>(null);

  useEffect(() => {
    measure.current = document.createElement("canvas").getContext("2d");
  }, []);

  // Échelle de l'aperçu par rapport à l'export.
  useEffect(() => {
    const el = layerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setScale(entry.contentRect.width / frameW));
    ro.observe(el);
    return () => ro.disconnect();
  }, [frameW]);

  const t = Math.min(Math.max(time, clip.start), clip.end);
  const ctx = measure.current;
  const rectAt = (c: Clip) =>
    ctx && family ? (target === "hook" ? hookRectAt : captionRectAt)(ctx, frameW, frameH, c, t, family) : null;
  const box = live?.box ?? rectAt(clip);
  const placeOf = (b: Box): Place => ({ x: (b.x + b.w / 2) / frameW, y: (b.y + b.h / 2) / frameH });

  const guides = () =>
    target === "hook"
      ? hookGuides(clip, t, frameW, frameH)
      : subtitleGuides(clip, t, frameW, frameH, ctx && family ? hookRectAt(ctx, frameW, frameH, clip, t, family) : null);

  const moveTo = (b: Box, free: boolean) => {
    const snap = free ? { dx: 0, dy: 0, x: null, y: null } : snapHook(b, guides(), SNAP_PX / Math.max(scale, 1e-3));
    // Le bloc reste dans l'image.
    const next = {
      ...b,
      x: Math.min(frameW - b.w, Math.max(0, b.x + snap.dx)),
      y: Math.min(frameH - b.h, Math.max(0, b.y + snap.dy)),
    };
    setLive({ box: next, x: snap.x, y: snap.y });
    onPreview(placeOf(next));
    return next;
  };

  const end = (commit: boolean) => {
    const d = drag.current;
    drag.current = null;
    if (commit && d?.moved && live) onCommit(placeOf(live.box));
    setLive(null);
    onPreview(null);
  };

  const css = (b: Box) => ({ left: b.x * scale, top: b.y * scale, width: b.w * scale, height: b.h * scale });
  const pct = (v: number) => `${(v * 100).toFixed(1).replace(".", ",")} %`;

  return (
    <div ref={layerRef} className="pointer-events-none absolute inset-0 z-10">
      {/* Repères retenus : lignes sur toute l'image (leur nom s'affiche au-dessus du bloc). */}
      {live?.x && <span aria-hidden="true" className="absolute inset-y-0 w-px bg-accent" style={{ left: live.x.at * scale }} />}
      {live?.y && <span aria-hidden="true" className="absolute inset-x-0 h-px bg-accent" style={{ top: live.y.at * scale }} />}

      {box && scale > 0 && (
        <div
          role="button"
          tabIndex={0}
          aria-label={NAMES[target].aria}
          title={NAMES[target].title}
          className={`group pointer-events-auto absolute cursor-move rounded-[10px] outline-offset-4 transition-[outline-color] ${
            live ? "outline-2 outline-accent" : "outline-1 outline-transparent hover:outline-white/80 focus-visible:outline-2 focus-visible:outline-accent"
          }`}
          style={{ ...css(box), outlineStyle: live ? "solid" : "dashed", touchAction: "none" }}
          onPointerDown={(e) => {
            if (e.button !== 0 || !box) return;
            // Ne déplace pas le cadrage de la vidéo en dessous.
            e.stopPropagation();
            e.currentTarget.setPointerCapture(e.pointerId);
            e.currentTarget.focus();
            drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, box, moved: false };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d || d.id !== e.pointerId) return;
            const dx = e.clientX - d.x;
            const dy = e.clientY - d.y;
            if (!d.moved && Math.hypot(dx, dy) < DRAG_START_PX) return;
            d.moved = true;
            moveTo({ ...d.box, x: d.box.x + dx / scale, y: d.box.y + dy / scale }, e.altKey);
          }}
          onPointerUp={(e) => {
            if (drag.current?.id === e.pointerId) end(true);
          }}
          onPointerCancel={() => end(false)}
          // Un clic (ou la fin d'un déplacement) sur l'accroche ne lance pas la lecture de l'aperçu.
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            // Échap pendant un déplacement : il est annulé (le bloc a le focus depuis le clic).
            if (e.key === "Escape" && drag.current) {
              e.preventDefault();
              end(false);
              return;
            }
            const step = e.shiftKey ? 10 : 1;
            const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
            if (!delta || !box) return;
            // Les flèches déplacent le bloc, pas la tête de lecture.
            e.preventDefault();
            e.stopPropagation();
            const next = {
              ...box,
              x: Math.min(frameW - box.w, Math.max(0, box.x + delta[0])),
              y: Math.min(frameH - box.h, Math.max(0, box.y + delta[1])),
            };
            onCommit(placeOf(next));
          }}
        >
          {live && (
            <span
              role="status"
              className={`pointer-events-none absolute left-1/2 -translate-x-1/2 whitespace-nowrap rounded-control bg-black/80 px-1.5 py-0.5 text-micro font-semibold tabular-nums text-white ${
                // Sous-titres en haut de l'image : l'étiquette passe en dessous.
                live.box.y < 40 / Math.max(scale, 1e-3) ? "-bottom-7" : "-top-7"
              }`}
            >
              {pct(placeOf(live.box).x)} · {pct(placeOf(live.box).y)}
              {[live.y?.label, live.x?.label].filter(Boolean).map((label) => (
                <span key={label} className="ml-1.5 rounded bg-accent px-1 text-on-accent">
                  {label}
                </span>
              ))}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
