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
 */
import { useEffect, useRef } from "react";
import { getUiLanguage, t } from "@/i18n";
import { newId, type Clip } from "@/lib/edit-plan";
import { brollClipRequest, brollPending, chooseBroll, usedBrollMedia } from "@/lib/broll/plan";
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

/** Composant sans affichage qui fait tourner useAutoBroll (placé dans le cadre des pages de travail). */
export function AutoBroll() {
  useAutoBroll();
  return null;
}
