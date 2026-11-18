"use client";

/**
 * Préférences de montage EFFECTIVES de la vidéo ouverte : les préférences générales (compte et
 * navigateur), puis les réglages propres à cette vidéo par-dessus (fenêtre Préférences, onglet
 * « Cette vidéo »). Utilisées à la création des clips (useMomentClips) ; les préférences générales,
 * elles, ne sont jamais modifiées par les réglages d'une vidéo.
 */
import { useMemo } from "react";
import { withOverride, type Preferences } from "@/lib/preferences";
import { usePreferences } from "./preferences";
import { useProject } from "./project";

export function useEditingPreferences(): Preferences {
  const { preferences } = usePreferences();
  const { state } = useProject();
  return useMemo(() => withOverride(preferences, state.prefsOverride), [preferences, state.prefsOverride]);
}
