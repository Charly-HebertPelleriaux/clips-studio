"use client";

/**
 * Accès des réglages de la fenêtre Préférences (EditingSettings.tsx…) aux préférences générales.
 * Elles valent pour les prochaines vidéos : un projet garde les réglages qu'il avait à son
 * ouverture (state/project.tsx, `prefsOverride`).
 */
import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { EditingKey, EditingPreferences } from "@/lib/preferences";
import { usePreferences } from "@/state/preferences";

export interface EditingScope {
  get: <K extends EditingKey>(key: K) => EditingPreferences[K];
  set: <K extends EditingKey>(key: K, value: EditingPreferences[K]) => void;
}

const ScopeContext = createContext<EditingScope | null>(null);

/** Portée des préférences générales. */
export function useGeneralScope(): EditingScope {
  const { preferences, setPreference } = usePreferences();
  return useMemo(
    () => ({
      get: (key) => preferences[key],
      set: (key, value) => setPreference(key, value as never),
    }),
    [preferences, setPreference],
  );
}

export function ScopeProvider({ scope, children }: { scope: EditingScope; children: ReactNode }) {
  return <ScopeContext.Provider value={scope}>{children}</ScopeContext.Provider>;
}

export function useEditingScope(): EditingScope {
  const scope = useContext(ScopeContext);
  if (!scope) throw new Error("useEditingScope doit être utilisé dans <ScopeProvider>.");
  return scope;
}
