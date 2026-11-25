"use client";

/**
 * Préférences de montage EFFECTIVES de la vidéo ouverte : les préférences générales (compte et
 * navigateur), puis les réglages figés à l'ouverture du projet par-dessus (changer les
 * préférences ne vaut que pour les prochaines vidéos). Utilisées à la création des clips (useMomentClips).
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
