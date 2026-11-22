"use client";

/**
 * Aperçu du studio avec le volume harmonisé (lib/audio/preview.ts) : pendant la lecture, le gain du
 * clip (gain fixe + correction lente à l'instant joué) est appliqué au son du lecteur. Couper la
 * normalisation pendant la lecture rend aussitôt le son d'origine : on compare à l'oreille.
 *
 * Le lecteur n'est branché sur la Web Audio API qu'au lancement d'une lecture (geste de
 * l'utilisateur) d'un clip normalisé. Coût : une mise à jour du gain par image affichée.
 */
import { useEffect, useRef, type RefObject } from "react";
import { levelGainAt } from "@/lib/audio/level";
import { effectiveLevel } from "@/lib/audio/voice";
import type { Clip } from "@/lib/edit-plan";

type Preview = typeof import("@/lib/audio/preview");

export function useLevelPreview(videoRef: RefObject<HTMLVideoElement | null>, clip: Clip | null, playing: boolean, elementKey: string) {
  // Même gain qu'à l'export (réglé sur la voix débruitée si « Améliorer la voix » est actif).
  const level = clip ? effectiveLevel(clip) : null;
  const levelRef = useRef(level);
  levelRef.current = level;

  /** Gain voulu à l'instant `t` (dB), ou null : son d'origine. */
  const gainAt = (t: number) => {
    const l = levelRef.current;
    return l ? levelGainAt(l.measure, l.plan, t) : null;
  };

  // Pendant la lecture : gain mis à jour à chaque image (la correction lente varie avec le temps).
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !playing) return;
    let raf = 0;
    let stopped = false;
    void import("@/lib/audio/preview").then((p: Preview) => {
      const tick = () => {
        if (stopped) return;
        const g = gainAt(v.currentTime);
        if (g !== null || p.previewAttached(v)) void p.setPreviewLevel(v, g);
        raf = requestAnimationFrame(tick);
      };
      tick();
    });
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
    };
    // gainAt lit la mesure à jour (levelRef) : la boucle n'a pas à être relancée quand elle change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoRef, playing, elementKey]);

  // À l'arrêt, normalisation coupée ou rétablie : un lecteur déjà branché suit tout de suite.
  const enabled = Boolean(level);
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    void import("@/lib/audio/preview").then((p: Preview) => {
      if (p.previewAttached(v)) void p.setPreviewLevel(v, gainAt(v.currentTime));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoRef, enabled, elementKey]);
}
