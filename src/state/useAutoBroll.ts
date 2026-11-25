"use client";

/**
 * B-Roll automatiques (offres Pro et Ultra) pour les clips créés avec l'option activée
 * (`broll.status === "pending"`, posé par useMomentClips) : leurs textes partent ensemble (10 clips
 * au plus par demande) vers la fonction serveur « broll », qui choisit les passages à illustrer et
 * les vidéos Pixabay candidates ; la meilleure vidéo de chaque passage est choisie ici, jamais deux
 * fois la même dans la vidéo (lib/broll/plan.ts).
 *
 * Une seule demande à la fois ; en cas d'échec, le clip passe en « failed » (avec le message, affiché
 * dans le panneau B-Roll du studio), sans nouvel essai automatique (pas de coût caché) : seul le
 * bouton « Réessayer » le remet en attente.
 * Un résultat arrivé en retard n'écrase rien : il n'est appliqué que si le clip attend toujours.
 *
 * Montage intelligent de chaque B-Roll (useBrollMontage) : chaque vidéo montrée passe par le même
 * moteur que les clips (lib/montage/engine.ts, sur son fichier léger), pour un cadrage 9:16 adapté
 * à chacun de ses plans au lieu d'un simple recadrage centré. Gratuit, calculé sur l'ordinateur.
 */
import { useEffect, useMemo, useRef } from "react";
import { getUiLanguage, t } from "@/i18n";
import { newId, type Clip } from "@/lib/edit-plan";
import { BROLL_MAX_SECONDS, brollClipRequest, brollComposition, brollPending, chooseBroll, usedBrollMedia } from "@/lib/broll/plan";
import { framingOf } from "@/lib/preferences";
import { useEditingPreferences } from "./useEditingPreferences";
import { BROLL_MAX_CLIPS, requestBroll } from "@/lib/broll/search";
import { brollAllowed } from "@/lib/offer";
import { useAuth } from "./auth";
import { useProject } from "./project";
import { useTranscript } from "./transcript";

/** Attente après le dernier changement : les clips créés ensemble partent dans la même demande. */
const SETTLE_MS = 1200;

export function useAutoBroll() {
  const { state, setBroll } = useProject();
  const { state: transcript } = useTranscript();
  const { status: account, offer } = useAuth();
  const words = transcript.status === "done" ? transcript.transcript.words : null;
  const clipsRef = useRef<Clip[]>(state.clips);
  clipsRef.current = state.clips;
  /** Clips déjà envoyés pendant cette visite (pour cette vidéo). */
  const sent = useRef(new Set<string>());
  const running = useRef(false);
  const file = state.source?.file ?? null;

  useEffect(() => {
    sent.current = new Set();
  }, [file]);

  useEffect(() => {
    if (!file || !words || account === "loading" || running.current) return;
    const pending = state.clips.filter((c) => brollPending(c.broll) && !sent.current.has(c.id));
    if (!pending.length) return;

    // Offre sans B-Roll (changement d'offre, compte déconnecté) : rien n'est envoyé.
    if (account !== "signed-in" || (offer && !brollAllowed(offer))) {
      for (const c of pending) setBroll(c.id, { status: "failed", slots: [], message: t.settings.editing.brollLocked });
      return;
    }
    if (!offer) return; // offre pas encore connue

    const timer = setTimeout(() => {
      const batch = pending.slice(0, BROLL_MAX_CLIPS);
      const requests = batch.map((c) => ({ clip: c, req: brollClipRequest(c, words) }));
      // Clip sans parole : rien à illustrer d'après le texte.
      for (const { clip, req } of requests) if (!req) setBroll(clip.id, { status: "ready", slots: [] });
      const ready = requests.filter((r) => r.req);
      if (!ready.length) return;
      for (const { clip } of ready) sent.current.add(clip.id);
      running.current = true;
      requestBroll(
        ready.map((r) => r.req!),
        { ui: getUiLanguage() },
      )
        .then((result) => {
          // Vidéos déjà montrées ailleurs dans la vidéo : jamais deux fois la même.
          const used = usedBrollMedia(clipsRef.current);
          for (const { clip } of ready) {
            const now = clipsRef.current.find((c) => c.id === clip.id);
            if (!now || !brollPending(now.broll)) continue;
            const slots = chooseBroll(result.get(clip.id) ?? [], used, newId);
            setBroll(clip.id, { status: "ready", slots });
          }
        })
        .catch((e) => {
          console.warn("B-Roll impossibles :", e);
          const message = e instanceof Error && e.message ? e.message : t.broll.failed(0);
          for (const { clip } of ready) {
            const now = clipsRef.current.find((c) => c.id === clip.id);
            if (now && brollPending(now.broll)) setBroll(clip.id, { status: "failed", slots: [], message });
          }
        })
        .finally(() => {
          running.current = false;
          // Réponse reçue : le clip n'est plus « en attente » ; s'il le redevient (bouton Réessayer
          // ou Relancer du studio), il pourra être renvoyé.
          for (const { clip } of ready) sent.current.delete(clip.id);
        });
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [file, words, account, offer, state.clips, setBroll]);
}

/** Montage intelligent de chaque vidéo d'illustration choisie (ou changée dans le studio). */
export function useBrollMontage() {
  const { state, setBroll, busy } = useProject();
  const editing = useEditingPreferences();
  const framing = useMemo(() => framingOf(editing), [editing]);
  const clipsRef = useRef<Clip[]>(state.clips);
  clipsRef.current = state.clips;
  /** Vidéos (passage | vidéo) déjà confiées au moteur pendant cette visite. */
  const started = useRef(new Set<string>());

  useEffect(() => {
    // Pendant un export, le processeur est occupé : on attend.
    if (busy) return;
    for (const clip of state.clips) {
      if (clip.broll?.status !== "ready") continue;
      for (const slot of clip.broll.slots) {
        const media = slot.choice;
        if (!media || brollComposition(slot)) continue;
        const key = `${slot.id}|${media.id}`;
        if (started.current.has(key)) continue;
        started.current.add(key);
        // Seul le début de la vidéo est montré (8 s au plus) : seul lui est analysé.
        const end = Math.min(media.duration, BROLL_MAX_SECONDS);
        fetch(media.preview.url)
          .then((res) => (res.ok ? res.blob() : Promise.reject(new Error(`HTTP ${res.status}`))))
          .then(async (blob) => {
            const file = new File([blob], `pixabay-${media.id}-${media.preview.width}x${media.preview.height}.mp4`, { type: "video/mp4" });
            const { autoMontage } = await import("@/lib/montage/engine");
            return autoMontage(file, 0, end, { framing });
          })
          .then((r) => {
            // Appliqué seulement si le passage montre toujours cette vidéo.
            const now = clipsRef.current.find((c) => c.id === clip.id);
            if (now?.broll?.status !== "ready" || !now.broll.slots.some((s) => s.id === slot.id && s.choice?.id === media.id)) return;
            setBroll(clip.id, {
              ...now.broll,
              slots: now.broll.slots.map((s) => (s.id === slot.id ? { ...s, framing: { media: media.id, composition: r.composition } } : s)),
            });
          })
          .catch((e) => {
            // Échec : le B-Roll reste recadré au centre ; nouvel essai au prochain changement.
            started.current.delete(key);
            console.warn("B-Roll : montage impossible", media.id, e);
          });
      }
    }
  }, [state.clips, busy, framing, setBroll]);
}

/** Composant sans affichage qui fait tourner useAutoBroll (placé dans le cadre des pages de travail). */
export function AutoBroll() {
  useAutoBroll();
  useBrollMontage();
  return null;
}
