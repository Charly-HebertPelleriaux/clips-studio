"use client";

/**
 * Image 9:16 d'un plan, telle qu'elle sera exportée : la miniature de la vidéo redessinée avec le
 * cadrage du plan, par la même fonction que l'aperçu et l'export (lib/montage/render.ts). Tant que
 * la miniature n'est pas lue : le pictogramme du cadrage.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { CompositionMode, CompositionSegment } from "@/lib/edit-plan";
import { createScratch, drawSegment } from "@/lib/montage/render";

/**
 * Pictogramme d'un cadrage : l'écran 9:16 du téléphone et ce qu'il montre (plein = la vidéo nette,
 * pâle = le fond flouté).
 */
export function FramingIcon({ mode, className = "h-[18px] w-[11px]" }: { mode: CompositionMode; className?: string }) {
  return (
    <svg viewBox="0 0 12 20" className={className} aria-hidden="true">
      {(mode === "square" || mode === "fit") && <rect x="0.5" y="0.5" width="11" height="19" rx="1.6" fill="currentColor" opacity="0.22" />}
      {mode === "full" && <rect x="0.5" y="0.5" width="11" height="19" rx="1.6" fill="currentColor" />}
      {mode === "square" && <rect x="0.5" y="4.5" width="11" height="11" fill="currentColor" />}
      {mode === "fit" && <rect x="0.5" y="6.9" width="11" height="6.2" fill="currentColor" />}
      {/* Gameplay : webcam en haut (un tiers), jeu en bas. */}
      {mode === "split" && (
        <>
          <path d="M0.5 2.1a1.6 1.6 0 0 1 1.6-1.6h7.8a1.6 1.6 0 0 1 1.6 1.6V6.5H0.5z" fill="currentColor" />
          <path d="M0.5 7.5h11v10.4a1.6 1.6 0 0 1-1.6 1.6H2.1a1.6 1.6 0 0 1-1.6-1.6z" fill="currentColor" opacity="0.6" />
        </>
      )}
      {/* Screen Share : streamer en haut (bande plus haute), écran en bas. */}
      {mode === "screen" && (
        <>
          <path d="M0.5 2.1a1.6 1.6 0 0 1 1.6-1.6h7.8a1.6 1.6 0 0 1 1.6 1.6V8.9H0.5z" fill="currentColor" />
          <path d="M0.5 9.9h11v8a1.6 1.6 0 0 1-1.6 1.6H2.1a1.6 1.6 0 0 1-1.6-1.6z" fill="currentColor" opacity="0.6" />
        </>
      )}
      {/* Plusieurs personnes : une case par personne. */}
      {mode === "duo" && (
        <>
          <rect x="0.5" y="0.5" width="11" height="9" rx="1.6" fill="currentColor" />
          <rect x="0.5" y="10.5" width="11" height="9" rx="1.6" fill="currentColor" opacity="0.6" />
        </>
      )}
      {mode === "trio" && (
        <>
          <rect x="0.5" y="0.5" width="11" height="9" rx="1.6" fill="currentColor" />
          <rect x="0.5" y="10.5" width="5" height="9" rx="1.2" fill="currentColor" opacity="0.6" />
          <rect x="6.5" y="10.5" width="5" height="9" rx="1.2" fill="currentColor" opacity="0.6" />
        </>
      )}
      {mode === "quad" && (
        <>
          <rect x="0.5" y="0.5" width="5" height="9" rx="1.2" fill="currentColor" />
          <rect x="6.5" y="0.5" width="5" height="9" rx="1.2" fill="currentColor" opacity="0.8" />
          <rect x="0.5" y="10.5" width="5" height="9" rx="1.2" fill="currentColor" opacity="0.6" />
          <rect x="6.5" y="10.5" width="5" height="9" rx="1.2" fill="currentColor" opacity="0.45" />
        </>
      )}
      <rect x="0.5" y="0.5" width="11" height="19" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1" />
    </svg>
  );
}

/** Miniatures déjà décodées (une même image sert à plusieurs vignettes). */
const images = new Map<string, Promise<HTMLImageElement>>();
function imageOf(url: string): Promise<HTMLImageElement> {
  let p = images.get(url);
  if (!p) {
    p = new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = url;
    });
    images.set(url, p);
    if (images.size > 400) images.delete(images.keys().next().value as string);
  }
  return p;
}

export default function VerticalFrame({
  url,
  segment,
  time,
  srcW,
  srcH,
  width,
  className = "",
  children,
}: {
  /** Miniature de la vidéo (proportions de la vidéo), ou null tant qu'elle n'est pas lue. */
  url: string | null | undefined;
  segment: CompositionSegment | null | undefined;
  /** Instant dessiné (secondes de la vidéo source) : le cadre suivi y est pris. */
  time: number;
  srcW: number;
  srcH: number;
  /** Largeur affichée, en pixels CSS (hauteur : 16/9 de la largeur). */
  width: number;
  className?: string;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [drawn, setDrawn] = useState(false);
  const height = Math.round((width * 16) / 9);
  const scale = 2;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !url || !segment || !(srcW > 0 && srcH > 0)) {
      setDrawn(false);
      return;
    }
    let live = true;
    imageOf(url)
      .then((img) => {
        const ctx = canvas.getContext("2d");
        if (!live || !ctx || !img.naturalWidth) return;
        const W = canvas.width;
        const H = canvas.height;
        const kx = img.naturalWidth / srcW;
        const ky = img.naturalHeight / srcH;
        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, W, H);
        drawSegment(
          ctx,
          W,
          H,
          (c, sx, sy, sw, sh, dx, dy, dw, dh) => c.drawImage(img, sx * kx, sy * ky, sw * kx, sh * ky, dx, dy, dw, dh),
          srcW,
          srcH,
          segment,
          time,
          createScratch(W, H),
        );
        setDrawn(true);
      })
      .catch(() => live && setDrawn(false));
    return () => {
      live = false;
    };
  }, [url, segment, time, srcW, srcH]);

  return (
    <span className={`relative block shrink-0 overflow-hidden bg-raised ${className}`} style={{ width, height }}>
      <canvas ref={ref} width={width * scale} height={height * scale} className={`absolute inset-0 h-full w-full ${drawn ? "" : "invisible"}`} />
      {!drawn && segment && (
        <span className="absolute inset-0 grid place-items-center text-subtle">
          <FramingIcon mode={segment.mode} className="h-1/2 w-1/2" />
        </span>
      )}
      {children}
    </span>
  );
}
