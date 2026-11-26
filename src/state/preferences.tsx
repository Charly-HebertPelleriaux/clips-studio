"use client";

/**
 * Préférences de l'utilisateur (page Paramètres et menu du profil), gardées dans ce navigateur.
 *
 * - langue de l'interface : automatique (celle du navigateur), français ou anglais ;
 * - apparence : sombre (par défaut), claire ou celle du système ;
 * - animations : celles du système ou réduites ;
 * - contraste : celui du système ou renforcé (data-contrast, jetons de app/globals.css) ;
 * - montage : réglages appliqués aux nouveaux clips (silences retirés, karaoké) ;
 * - notification quand un export se termine alors que l'onglet est en arrière-plan.
 *
 * Changer de langue redessine les pages (clé `lang` sur leur contenu) sans toucher au projet
 * ouvert, qui vit dans les fournisseurs au-dessus. Pendant un export, la langue ne change pas
 * (l'export en cours serait interrompu) : voir `languageLocked`.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { browserLanguage, getUiLanguage, setUiLanguage, type UiLanguage } from "@/i18n";
import { cleanEditing, DEFAULT_PREFERENCES, PREFERENCES_KEY, readPreferences, type EditingOverride, type Preferences } from "@/lib/preferences";

export type { Preferences };

interface PreferencesContextValue {
  preferences: Preferences;
  setPreference: <K extends keyof Preferences>(key: K, value: Preferences[K]) => void;
  /** Toutes les préférences reviennent à leurs valeurs d'origine (Paramètres › Données). */
  resetPreferences: () => void;
  /** Préférences de montage relues dans le compte (state/preferences-sync.tsx) : elles remplacent celles du navigateur. */
  applyEditing: (remote: EditingOverride) => void;
  /** Le système demande un contraste renforcé (le réglage est alors appliqué d'office). */
  systemContrast: boolean;
  /** Langue réellement affichée. */
  language: UiLanguage;
  /** Thème réellement affiché. */
  theme: "dark" | "light";
  /** Changer de langue est momentanément impossible (export en cours). */
  languageLocked: boolean;
  setLanguageLocked: (locked: boolean) => void;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

function systemTheme(): "dark" | "light" {
  if (typeof window === "undefined" || !window.matchMedia) return "dark";
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

export function PreferencesProvider({ children }: { children: ReactNode }) {
  // Premier rendu identique à la page préparée à l'avance (français, sombre), puis les vraies
  // préférences sont lues dans le navigateur.
  const [preferences, setPreferences] = useState<Preferences>(DEFAULT_PREFERENCES);
  const [language, setLanguage] = useState<UiLanguage>("fr");
  const [system, setSystem] = useState<"dark" | "light">("dark");
  const [languageLocked, setLanguageLocked] = useState(false);
  const [systemContrast, setSystemContrast] = useState(false);

  // Les textes suivent la langue dès ce rendu (avant que les pages ne se redessinent).
  if (getUiLanguage() !== language) setUiLanguage(language);

  useEffect(() => {
    setPreferences(readPreferences());
    setSystem(systemTheme());
    const media = window.matchMedia?.("(prefers-color-scheme: light)");
    const onChange = () => setSystem(media.matches ? "light" : "dark");
    media?.addEventListener("change", onChange);
    const contrastMedia = window.matchMedia?.("(prefers-contrast: more)");
    setSystemContrast(Boolean(contrastMedia?.matches));
    const onContrast = () => setSystemContrast(contrastMedia.matches);
    contrastMedia?.addEventListener("change", onContrast);
    // Préférences changées dans un autre onglet : cet onglet suit.
    const onStorage = (e: StorageEvent) => e.key === PREFERENCES_KEY && setPreferences(readPreferences());
    window.addEventListener("storage", onStorage);
    return () => {
      media?.removeEventListener("change", onChange);
      contrastMedia?.removeEventListener("change", onContrast);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const wanted: UiLanguage = preferences.language === "auto" ? browserLanguage() : preferences.language;
  // Export en cours : on attend sa fin pour changer de langue.
  // Après le premier affichage (FCP) : le titre déjà peint compte pour le LCP ; sinon la page
  // remontée dans l'autre langue devient le LCP et dépend du JS (PageSpeed mobile, navigateur anglais).
  useEffect(() => {
    if (languageLocked || wanted === language) return;
    const painted = () => performance.getEntriesByName("first-contentful-paint").length > 0;
    if (!PerformanceObserver.supportedEntryTypes?.includes("paint") || painted()) {
      setLanguage(wanted);
      return;
    }
    const observer = new PerformanceObserver(() => {
      if (!painted()) return;
      observer.disconnect();
      setLanguage(wanted);
    });
    observer.observe({ type: "paint" });
    return () => observer.disconnect();
  }, [wanted, language, languageLocked]);

  const theme = preferences.theme === "system" ? system : preferences.theme;

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-theme", theme);
    if (preferences.motion === "reduce") root.setAttribute("data-motion", "reduce");
    else root.removeAttribute("data-motion");
    if (preferences.contrast === "more" || systemContrast) root.setAttribute("data-contrast", "more");
    else root.removeAttribute("data-contrast");
    root.lang = language;
  }, [theme, preferences.motion, preferences.contrast, systemContrast, language]);

  const setPreference = useCallback(<K extends keyof Preferences>(key: K, value: Preferences[K]) => {
    setPreferences((prev) => {
      const next = { ...prev, [key]: value };
      try {
        localStorage.setItem(PREFERENCES_KEY, JSON.stringify(next));
      } catch {
        /* stockage indisponible : le choix vaut pour cette visite */
      }
      return next;
    });
  }, []);

  const applyEditing = useCallback((remote: EditingOverride) => {
    setPreferences((prev) => {
      const next = { ...prev, ...cleanEditing(remote) };
      try {
        localStorage.setItem(PREFERENCES_KEY, JSON.stringify(next));
      } catch {
        /* stockage indisponible : valeurs du compte pour cette visite */
      }
      return next;
    });
  }, []);

  const resetPreferences = useCallback(() => {
    setPreferences({ ...DEFAULT_PREFERENCES });
    try {
      localStorage.removeItem(PREFERENCES_KEY);
    } catch {
      /* stockage indisponible : valeurs d'origine pour cette visite */
    }
  }, []);

  const value = useMemo(
    () => ({ preferences, setPreference, resetPreferences, applyEditing, systemContrast, language, theme, languageLocked, setLanguageLocked }),
    [preferences, setPreference, resetPreferences, applyEditing, systemContrast, language, theme, languageLocked],
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences(): PreferencesContextValue {
  const ctx = useContext(PreferencesContext);
  if (!ctx) throw new Error("usePreferences doit être utilisé dans <PreferencesProvider>.");
  return ctx;
}
