"use client";

/**
 * Aperçu du studio avec le volume harmonisé (lib/audio/preview.ts) : pendant la lecture, le gain du
 * clip (gain fixe + correction lente à l'instant joué) est appliqué au son du lecteur. Couper la
 * normalisation pendant la lecture rend aussitôt le son d'origine : on compare à l'oreille.
 * « Améliorer la voix » actif et diagnostiqué : le lecteur joue le son traité (celui de l'export,
 * déjà en mémoire), le couper rend aussitôt le son d'origine.
 *
 * Le lecteur n'est branché sur la Web Audio API qu'au lancement d'une lecture (geste de
 * l'utilisateur) d'un clip normalisé ou à voix améliorée. Coût : une mise à jour par image affichée.
 */
import { useEffect, useRef, type RefObject } from "react";
import { levelGainAt } from "@/lib/audio/level";
import { activeVoice, effectiveLevel } from "@/lib/audio/voice";
import type { VoiceAudio } from "@/lib/audio/voice-audio";
import type { Clip } from "@/lib/edit-plan";

type Preview = typeof import("@/lib/audio/preview");

export function useLevelPreview(videoRef: RefObject<HTMLVideoElement | null>, clip: Clip | null, playing: boolean, elementKey: string, file: File | null) {
  // Même gain qu'à l'export (réglé sur la voix débruitée si « Améliorer la voix » est actif).
  const level = clip ? effectiveLevel(clip) : null;
  const levelRef = useRef(level);
  levelRef.current = level;

  // Son traité du clip (même calcul que le panneau et l'export : gardé en mémoire, pas refait).
  const voice = clip ? activeVoice(clip) : null;
  const voiceRef = useRef<VoiceAudio | null>(null);
  const voiceKey = voice && clip && file ? JSON.stringify([file.name, file.size, clip.start, clip.end, voice.strength]) : null;
  useEffect(() => {
    voiceRef.current = null;
    if (!voiceKey || !voice || !clip || !file) return;
    let live = true;
    import("@/lib/audio/voice-audio")
      .then(({ processedClipAudio }) => processedClipAudio(file, clip.start, clip.end, voice.strength))
      .then((audio) => {
        if (live) voiceRef.current = audio;
      })
      .catch(console.error);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `voiceKey` résume tout ce qui compte.
  }, [voiceKey]);

  /** Gain voulu à l'instant `t` (dB), ou null : son d'origine. */
  const gainAt = (t: number) => {
    const l = levelRef.current;
    return l ? levelGainAt(l.measure, l.plan, t) : null;
  };

  // Pendant la lecture : gain mis à jour et son traité recalé à chaque image.
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !playing) return;
    let raf = 0;
    let stopped = false;
    let preview: Preview | null = null;
    void import("@/lib/audio/preview").then((p: Preview) => {
      preview = p;
      const tick = () => {
        if (stopped) return;
        const g = gainAt(v.currentTime);
        const audio = voiceRef.current;
        if (g !== null || audio || p.previewAttached(v)) void p.setPreviewLevel(v, g, audio);
        raf = requestAnimationFrame(tick);
      };
      tick();
    });
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      preview?.stopPreviewVoice(v);
    };
    // gainAt lit la mesure à jour (levelRef) : la boucle n'a pas à être relancée quand elle change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoRef, playing, elementKey]);

  // À l'arrêt, normalisation ou voix coupée ou rétablie : un lecteur déjà branché suit tout de suite.
  const enabled = Boolean(level);
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    void import("@/lib/audio/preview").then((p: Preview) => {
      if (p.previewAttached(v)) void p.setPreviewLevel(v, gainAt(v.currentTime), voiceRef.current);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoRef, enabled, voiceKey, elementKey]);
}
