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
 *
 * Volume harmonisé (lib/audio/level.ts) : mesuré pendant la même lecture du son que les silences.
 * Un clip dont le volume reste à mesurer sans calcul de silences à faire (clip sans transcription,
 * projet rouvert, bornes changées…) est lu une fois, à part.
 */
import { useCallback, useEffect, useRef } from "react";
import type { Clip, Tighten } from "@/lib/edit-plan";
import { needsLevel, unreadableLevel } from "@/lib/audio/level";
import { needsTightening, normalizeSettings, withUserChoices } from "@/lib/tighten";
import { useProject } from "./project";
import { useTranscript } from "./transcript";

/** Attente après le dernier changement (régler un curseur ne lance pas dix calculs). */
const SETTLE_MS = 400;

const levelKeyOf = (c: Clip) => `${c.id}|${c.start.toFixed(3)}|${c.end.toFixed(3)}`;
const keyOf = (c: Clip) => `${c.id}|${c.start.toFixed(3)}|${c.end.toFixed(3)}|${JSON.stringify(normalizeSettings(c.tighten?.settings))}`;

export function useAutoTighten() {
  const { state, setTighten, setLevelMeasure, registerTightenPreparer } = useProject();
  const { state: transcript } = useTranscript();
  const file = state.source?.file ?? null;
  const done = transcript.status === "done" ? transcript.transcript : null;
  const clipsRef = useRef(state.clips);
  clipsRef.current = state.clips;
  const started = useRef(new Set<string>());
  const measuring = useRef(new Set<string>());

  useEffect(() => {
    started.current = new Set();
  }, [file, done]);
  useEffect(() => {
    measuring.current = new Set();
  }, [file]);

  /** Volume du clip (mesure déjà faite par le calcul des silences, sinon lecture du son) puis enregistré. */
  const measureLevel = useCallback(
    (clip: Clip) => {
      if (!file) return;
      const key = levelKeyOf(clip);
      if (measuring.current.has(key)) return;
      measuring.current.add(key);
      import("@/lib/speech/engine")
        .then(({ clipLevel }) => clipLevel(file, clip.start, clip.end))
        .then((measure) => {
          const now = clipsRef.current.find((c) => c.id === clip.id);
          if (!now || levelKeyOf(now) !== key || !needsLevel(now)) return;
          // Son illisible : noté (le clip garde son volume d'origine, sans mesure en boucle).
          setLevelMeasure(clip.id, measure ?? unreadableLevel([clip.start, clip.end]));
        })
        .catch((e) => {
          measuring.current.delete(key);
          if (!(e instanceof DOMException && e.name === "AbortError")) console.error(e);
        });
    },
    [file, setLevelMeasure],
  );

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
            // L'interrupteur et les choix sur les prises ratées ont pu changer pendant le calcul : on garde ceux de l'utilisateur.
            setTighten(clip.id, withUserChoices(tighten, now.tighten));
            // Volume mesuré pendant la même lecture du son : enregistré sans rien relire.
            if (needsLevel(now)) measureLevel(now);
          })
          .catch((e) => {
            started.current.delete(key);
            if (!(e instanceof DOMException && e.name === "AbortError")) console.error(e);
          });
      }
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [file, done, state.clips, prepare, setTighten, measureLevel]);

  // Volume à mesurer sans calcul de silences en attente (sinon c'est ce calcul qui le fournit).
  useEffect(() => {
    if (!file) return;
    const timer = setTimeout(() => {
      for (const clip of clipsRef.current) {
        if (!needsLevel(clip)) continue;
        if (done && clip.tighten && needsTightening(clip)) continue;
        measureLevel(clip);
      }
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [file, done, state.clips, measureLevel]);
}

/** Composant sans affichage qui fait tourner useAutoTighten (placé dans le cadre des pages de travail). */
export function AutoTighten() {
  useAutoTighten();
  return null;
}
