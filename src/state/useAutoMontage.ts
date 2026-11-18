"use client";

/**
 * Montage automatique de TOUS les extraits, quel que soit leur chemin de création (page Résultats,
 * moments forts du studio, ajout à la main, projet rouvert) et l'ordre des événements.
 *
 * Règle unique (lib/edit-plan.ts, needsAutoMontage) : un extrait sans montage, ou dont le montage
 * automatique ne correspond plus à ses bornes, est (re)monté. Le recadrage simple choisi par
 * l'utilisateur (composition null) et un montage modifié à la main ne sont jamais remplacés.
 *
 * Le résultat n'est appliqué que si l'extrait existe encore, avec les mêmes bornes, et attend
 * toujours son montage : un calcul arrivé en retard ne peut rien écraser.
 */
import { useEffect, useMemo, useRef } from "react";
import { framingOf } from "@/lib/preferences";
import { useEditingPreferences } from "./useEditingPreferences";
import { needsAutoMontage, type Clip } from "@/lib/edit-plan";
import { useProject } from "./project";
import { useTranscript } from "./transcript";

/** Attente après le dernier changement (glisser une borne ne lance pas dix calculs). */
const SETTLE_MS = 700;

const keyOf = (c: Clip) => `${c.id}|${c.start.toFixed(2)}|${c.end.toFixed(2)}`;

export function useAutoMontage() {
  const { state, setComposition, busy } = useProject();
  const { state: transcript } = useTranscript();
  /** Préférences de cadrage de la vidéo (générales + réglages propres). */
  const editing = useEditingPreferences();
  const framing = useMemo(() => framingOf(editing), [editing]);
  const file = state.source?.file ?? null;
  const done = transcript.status === "done" ? transcript.transcript : null;
  const clipsRef = useRef(state.clips);
  clipsRef.current = state.clips;
  /** Extraits (avec leurs bornes) déjà confiés au moteur pour cette vidéo. */
  const started = useRef(new Set<string>());

  useEffect(() => {
    started.current = new Set();
  }, [file]);

  useEffect(() => {
    // Pendant un export, le processeur est occupé : on attend (l'export monte lui-même son clip).
    if (!file || busy) return;
    const timer = setTimeout(() => {
      for (const clip of clipsRef.current) {
        if (!needsAutoMontage(clip)) continue;
        const key = keyOf(clip);
        if (started.current.has(key)) continue;
        started.current.add(key);
        // Moteur chargé au premier montage (il n'alourdit pas le démarrage des autres pages).
        import("@/lib/montage/engine")
          .then(({ autoMontage }) => autoMontage(file, clip.start, clip.end, { loudness: done?.loudness, framing }))
          .then((r) => {
            const now = clipsRef.current.find((c) => c.id === clip.id);
            if (now && keyOf(now) === key && needsAutoMontage(now)) setComposition(clip.id, r.composition);
          })
          .catch((e) => {
            // Échec : on pourra réessayer (bouton du panneau Montage, ou au prochain changement).
            started.current.delete(key);
            if (!(e instanceof DOMException && e.name === "AbortError")) console.error(e);
          });
      }
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [file, busy, state.clips, done, framing, setComposition]);
}

/** Composant sans affichage qui fait tourner useAutoMontage (placé dans le cadre des pages de travail). */
export function AutoMontage() {
  useAutoMontage();
  return null;
}
