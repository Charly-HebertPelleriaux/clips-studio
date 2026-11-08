/**
 * Registre des langues prises en charge pour le CONTENU des vidéos
 * (transcription, analyse, hooks, sous-titres).
 *
 * Ajouter une langue = ajouter une entrée ici. Le reste de l'application
 * (choix à l'import, consignes envoyées à l'IA, règles des sous-titres)
 * lit ce registre.
 */

export type LanguageCode = "fr" | "en";
/** « auto » : la langue sera détectée au début de la transcription. */
export type LanguageChoice = LanguageCode | "auto";

export interface LanguageDefinition {
  code: LanguageCode;
  /** Nom affiché dans l'interface (en français). */
  label: string;
  /** Nom de la langue dans la langue elle-même. */
  nativeLabel: string;
  /** Code ISO 639-1 transmis au service de transcription. */
  transcriptionCode: string;
  /** Règles typographiques des sous-titres. */
  subtitles: {
    /** Espace avant « : ; ! ? » comme en français. */
    spaceBeforeHighPunctuation: boolean;
  };
}

export const LANGUAGES: Record<LanguageCode, LanguageDefinition> = {
  fr: {
    code: "fr",
    label: "Français",
    nativeLabel: "Français",
    transcriptionCode: "fr",
    subtitles: { spaceBeforeHighPunctuation: true },
  },
  en: {
    code: "en",
    label: "Anglais",
    nativeLabel: "English",
    transcriptionCode: "en",
    subtitles: { spaceBeforeHighPunctuation: false },
  },
};

export const LANGUAGE_CHOICES: { value: LanguageChoice; label: string }[] = [
  { value: "auto", label: "Automatique" },
  ...Object.values(LANGUAGES).map((l) => ({ value: l.code, label: l.label })),
];

export function languageLabel(choice: LanguageChoice): string {
  return choice === "auto" ? "Automatique" : LANGUAGES[choice].label;
}
