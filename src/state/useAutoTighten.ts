"use client";

/**
 * Silences et hésitations de TOUS les clips, calculés d'après leur son, quel que soit leur chemin
 * de création (page Résultats, moments forts du studio, projet rouvert) — comme le montage
 * automatique (useAutoMontage).
 *
 * Règle unique (lib/tighten.ts, needsTightening) : un clip dont les coupes n'ont pas été calculées,
 * l'ont été par une version précédente, pour d'autres bornes ou d'autres réglages, est (re)calculé.
 * Le résultat n'est appliqué que si le clip existe encore avec les mêmes bornes et réglages.
 *
 * L'export d'un clip pas encore prêt attend ce calcul (préparateur enregistré auprès du projet).
 */
import { useCallback, useEffect, useRef } from "react";
import type { Clip, Tighten } from "@/lib/edit-plan";
import { needsTightening, normalizeSettings } from "@/lib/tighten";
import { useProject } from "./project";
import { useTranscript } from "./transcript";

/** Attente après le dernier changement (régler un curseur ne lance pas dix calculs). */
const SETTLE_MS = 400;

const keyOf = (c: Clip) => `${c.id}|${c.start.toFixed(3)}|${c.end.toFixed(3)}|${JSON.stringify(normalizeSettings(c.tighten?.settings))}`;

export function useAutoTighten() {
  const { state, setTighten, registerTightenPreparer } = useProject();
  const { state: transcript } = useTranscript();
  const file = state.source?.file ?? null;
  const done = transcript.status === "done" ? transcript.transcript : null;
  const clipsRef = useRef(state.clips);
  clipsRef.current = state.clips;
  const started = useRef(new Set<string>());

  useEffect(() => {
    started.current = new Set();
  }, [file, done]);

  /** Calcule les coupes d'un clip (partagé avec l'export) ; null si impossible (pas de transcription). */
  const prepare = useCallback(
    async (clip: Clip, signal?: AbortSignal): Promise<Tighten | null> => {
      if (!file || !done || !clip.tighten) return null;
      // Moteur chargé au premier calcul (il n'alourdit pas le démarrage des autres pages).
      const { autoTighten } = await import("@/lib/speech/engine");
      const r = await autoTighten({
        file,
        start: clip.start,
        end: clip.end,
        words: done.words,
        loudness: done.loudness,
        settings: clip.tighten.settings,
        enabled: clip.tighten.enabled,
        signal,
      });
      return r.tighten;
    },
    [file, done],
  );

  useEffect(() => registerTightenPreparer(prepare), [prepare, registerTightenPreparer]);

  useEffect(() => {
    if (!file || !done) return;
    const timer = setTimeout(() => {
      for (const clip of clipsRef.current) {
        if (!needsTightening(clip)) continue;
        const key = keyOf(clip);
        if (started.current.has(key)) continue;
        started.current.add(key);
        prepare(clip)
          .then((tighten) => {
            const now = clipsRef.current.find((c) => c.id === clip.id);
            if (!tighten || !now || keyOf(now) !== key || !needsTightening(now)) return;
            // L'interrupteur a pu changer pendant le calcul : on garde le choix actuel.
            setTighten(clip.id, { ...tighten, enabled: now.tighten?.enabled ?? tighten.enabled });
          })
          .catch((e) => {
            started.current.delete(key);
            if (!(e instanceof DOMException && e.name === "AbortError")) console.error(e);
          });
      }
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [file, done, state.clips, prepare, setTighten]);
}

/** Composant sans affichage qui fait tourner useAutoTighten (placé dans le cadre des pages de travail). */
export function AutoTighten() {
  useAutoTighten();
  return null;
}
