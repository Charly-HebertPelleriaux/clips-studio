"use client";

/**
 * Portée des réglages de montage dans la fenêtre Préférences :
 * - « Toutes mes vidéos » : les préférences générales (navigateur et compte) ;
 * - « Cette vidéo » : les réglages propres à une vidéo (fichiers en attente d'analyse, ou projet
 *   ouvert), sans toucher aux préférences générales ; seuls les réglages qui diffèrent sont gardés.
 * Les réglages (EditingSettings.tsx) lisent et écrivent par cette portée, sans savoir laquelle.
 */
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { withOverride, type EditingKey, type EditingOverride, type EditingPreferences } from "@/lib/preferences";
import { changeOverride } from "@/lib/video-preferences";
import { usePreferences } from "@/state/preferences";

export interface EditingScope {
  /** Réglages d'une vidéo (et non les préférences générales). */
  video: boolean;
  get: <K extends EditingKey>(key: K) => EditingPreferences[K];
  set: <K extends EditingKey>(key: K, value: EditingPreferences[K]) => void;
  /** Réglage propre à cette vidéo (différent de la préférence générale). */
  changed: (key: EditingKey) => boolean;
  /** La vidéo suit de nouveau la préférence générale pour ce réglage. */
  reset: (key: EditingKey) => void;
}

const ScopeContext = createContext<EditingScope | null>(null);

/** Portée des préférences générales. */
export function useGeneralScope(): EditingScope {
  const { preferences, setPreference } = usePreferences();
  return useMemo(
    () => ({
      video: false,
      get: (key) => preferences[key],
      set: (key, value) => setPreference(key, value as never),
      changed: () => false,
      reset: () => {},
    }),
    [preferences, setPreference],
  );
}

/** Portée d'une vidéo : `override` (réglages propres) et `onChange` (nouveaux réglages propres). */
export function useVideoScope(override: EditingOverride | null, onChange: (next: EditingOverride | null) => void): EditingScope {
  const { preferences } = usePreferences();
  return useMemo(() => {
    const effective = withOverride(preferences, override);
    return {
      video: true,
      get: (key) => effective[key],
      set: (key, value) => onChange(changeOverride(override, key, value, preferences[key])),
      changed: (key) => Boolean(override && key in override),
      reset: (key) => onChange(changeOverride(override, key, preferences[key], preferences[key])),
    };
  }, [preferences, override, onChange]);
}

export function ScopeProvider({ scope, children }: { scope: EditingScope; children: ReactNode }) {
  return <ScopeContext.Provider value={scope}>{children}</ScopeContext.Provider>;
}

export function useEditingScope(): EditingScope {
  const scope = useContext(ScopeContext);
  if (!scope) throw new Error("useEditingScope doit être utilisé dans <ScopeProvider>.");
  return scope;
}
