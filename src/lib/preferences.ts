/**
 * Préférences de l'utilisateur : forme, valeurs par défaut et lecture dans le navigateur.
 * (Fichier sans React : app/layout.tsx, rendu à l'avance, y prend le script de démarrage.)
 * L'état partagé et l'application des choix sont dans state/preferences.tsx.
 */
import { PRODUCT } from "@/config/product";
import { isUiLanguage, type UiLanguage } from "@/i18n";
import { NORMALIZE_DEFAULT } from "@/lib/audio/level";
import { KARAOKE_DEFAULT_COLOR, validHexColor, type SubtitleStyle, type TightenMode } from "@/lib/edit-plan";

export type LanguagePreference = "auto" | UiLanguage;
export type ThemePreference = "dark" | "light" | "system";
export type MotionPreference = "system" | "reduce";
/** Contraste : celui du système (renforcé s'il le demande) ou toujours renforcé. */
export type ContrastPreference = "system" | "more";
/**
 * Analyse visuelle des moments forts (Pro, Ultra) : quelques images réduites des passages retenus
 * sont envoyées à Google Gemini. « ask » : pas encore de choix (la question est posée une fois,
 * sur l'accueil) ; tant que l'utilisateur n'a pas dit oui, aucune image n'est envoyée.
 */
export type VisualPreference = "ask" | "on" | "off";

export interface Preferences {
  language: LanguagePreference;
  theme: ThemePreference;
  motion: MotionPreference;
  /** Textes secondaires et bordures plus marqués (attribut data-contrast sur <html>). */
  contrast: ContrastPreference;
  /** Nouveaux clips : silences et hésitations retirés d'emblée. */
  removeSilences: boolean;
  /** Nouveaux clips : intensité du nettoyage (léger, équilibré, intensif). */
  tightenMode: TightenMode;
  /** Nouveaux clips : volume harmonisé (lib/audio/level.ts). */
  normalizeAudio: boolean;
  /**
   * Nouveaux clips : style des sous-titres. Karaoké et viral : avec un compte (sinon classiques).
   * (Remplace l'ancien réglage « karaoke » oui/non, relu une fois.)
   */
  subtitleStyle: SubtitleStyle;
  /** Nouveaux clips : couleur du mot prononcé en karaoké (dernière couleur choisie dans le studio). */
  karaokeColor: string;
  /** Notification du navigateur quand un export se termine, onglet en arrière-plan. */
  notifyExport: boolean;
  /** Analyse visuelle des moments forts : accord de l'utilisateur (voir VisualPreference). */
  visualAnalysis: VisualPreference;
  /**
   * B-Roll automatiques (Pro, Ultra) : vidéos d'illustration ajoutées aux nouveaux clips. Jamais
   * activé par défaut : seulement si l'utilisateur le choisit (accueil ou Paramètres › Montage).
   */
  brollAuto: boolean;
}

export const DEFAULT_PREFERENCES: Preferences = {
  language: "auto",
  theme: "dark",
  motion: "system",
  contrast: "system",
  removeSilences: true,
  tightenMode: "balanced",
  normalizeAudio: NORMALIZE_DEFAULT,
  subtitleStyle: "karaoke",
  karaokeColor: KARAOKE_DEFAULT_COLOR,
  notifyExport: false,
  visualAnalysis: "ask",
  brollAuto: false,
};

export const PREFERENCES_KEY = `${PRODUCT.fileSlug}:preferences`;

/** Relit les préférences enregistrées ; valeurs par défaut pour tout ce qui manque ou est illisible. */
export function readPreferences(): Preferences {
  try {
    const raw = localStorage.getItem(PREFERENCES_KEY);
    if (!raw) return { ...DEFAULT_PREFERENCES };
    const s = JSON.parse(raw) as Partial<Preferences> & { karaoke?: unknown };
    return {
      language: s.language === "auto" || isUiLanguage(s.language) ? s.language : DEFAULT_PREFERENCES.language,
      theme: s.theme === "dark" || s.theme === "light" || s.theme === "system" ? s.theme : DEFAULT_PREFERENCES.theme,
      motion: s.motion === "reduce" ? "reduce" : "system",
      contrast: s.contrast === "more" ? "more" : "system",
      removeSilences: typeof s.removeSilences === "boolean" ? s.removeSilences : DEFAULT_PREFERENCES.removeSilences,
      tightenMode: s.tightenMode === "light" || s.tightenMode === "strong" || s.tightenMode === "balanced" ? s.tightenMode : DEFAULT_PREFERENCES.tightenMode,
      normalizeAudio: typeof s.normalizeAudio === "boolean" ? s.normalizeAudio : DEFAULT_PREFERENCES.normalizeAudio,
      subtitleStyle:
        s.subtitleStyle === "classic" || s.subtitleStyle === "karaoke" || s.subtitleStyle === "viral"
          ? s.subtitleStyle
          : s.karaoke === false
            ? "classic"
            : DEFAULT_PREFERENCES.subtitleStyle,
      karaokeColor: validHexColor(s.karaokeColor) ?? DEFAULT_PREFERENCES.karaokeColor,
      notifyExport: typeof s.notifyExport === "boolean" ? s.notifyExport : DEFAULT_PREFERENCES.notifyExport,
      visualAnalysis: s.visualAnalysis === "on" || s.visualAnalysis === "off" ? s.visualAnalysis : "ask",
      brollAuto: s.brollAuto === true,
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

/**
 * Petit script placé dans <head> (app/layout.tsx) : applique le thème, les animations, le
 * contraste et la langue AVANT le premier affichage, pour éviter un éclair sombre sur une page claire.
 * Il reprend la logique de ce fichier, en version courte et sans dépendance.
 */
export const PREFERENCES_BOOT_SCRIPT = `(function(){try{var p=JSON.parse(localStorage.getItem(${JSON.stringify(
  PREFERENCES_KEY,
)})||"{}"),d=document.documentElement,th=p.theme==="light"||p.theme==="system"?p.theme:"dark";if(th==="system")th=matchMedia("(prefers-color-scheme: light)").matches?"light":"dark";d.setAttribute("data-theme",th);if(p.motion==="reduce")d.setAttribute("data-motion","reduce");if(p.contrast==="more"||matchMedia("(prefers-contrast: more)").matches)d.setAttribute("data-contrast","more");var l=p.language;if(l!=="fr"&&l!=="en"){var n=(navigator.languages&&navigator.languages[0])||navigator.language||"fr";l=n.slice(0,2).toLowerCase()==="fr"?"fr":"en";}d.lang=l;}catch(e){}})();`;

