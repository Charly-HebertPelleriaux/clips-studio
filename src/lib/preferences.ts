/**
 * Préférences de l'utilisateur : forme, valeurs par défaut et lecture dans le navigateur.
 * (Fichier sans React : app/layout.tsx, rendu à l'avance, y prend le script de démarrage.)
 * L'état partagé et l'application des choix sont dans state/preferences.tsx.
 *
 * Deux familles :
 * - l'affichage (langue, thème, animations, contraste, notification) : propre à chaque appareil ;
 * - le MONTAGE (EDITING_KEYS : silences, volume, sous-titres, accroche, B-Roll, analyse visuelle) :
 *   gardé aussi dans le compte (state/preferences-sync.tsx, table editing_preferences), et
 *   modifiable pour une seule vidéo sans toucher aux préférences générales (EditingOverride, gardé
 *   avec le projet).
 */
import { PRODUCT } from "@/config/product";
import { isUiLanguage, type UiLanguage } from "@/i18n";
import { DEFAULT_LEVEL, isAnalysisLevel, type AnalysisLevel } from "@/lib/ai/level";
import { NORMALIZE_DEFAULT } from "@/lib/audio/level";
import { isBrandKitId } from "@/lib/brand/kit";
import { CLIP_LENGTHS, KARAOKE_DEFAULT_COLOR, validHexColor, type ClipLength, type SubtitleStyle, type TightenMode } from "@/lib/edit-plan";
import { cleanExcluded, cleanFraming, isFramingStyle, type FramingDefault, type FramingPrefs, type FramingStyle } from "@/lib/montage/framing";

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
/** Réduction des bruits parasites des nouveaux clips (lib/audio/denoise.ts) : non, légère, normale. */
export type VoiceCleanupPreference = "off" | "light" | "normal";
/** Durée d'affichage de l'accroche des nouveaux clips : tout le clip, ou un nombre de secondes ("3", "7.5"…). */
export type HookDurationPreference = "full" | `${number}`;
export const HOOK_SECONDS_MIN = 0.5;
export const HOOK_SECONDS_MAX = 120;
export const HOOK_SECONDS_DEFAULT = 3;
/** Durée d'accroche choisie, si elle est dans les bornes (arrondie au dixième), sinon null. */
export const validHookSeconds = (n: number): number | null =>
  Number.isFinite(n) && n >= HOOK_SECONDS_MIN && n <= HOOK_SECONDS_MAX ? Math.round(n * 10) / 10 : null;
/** Analyse IA : rythme des passages favorisés (indication). */
export type ClipPacePreference = "auto" | "calm" | "dynamic";
/** Analyse IA : ton de l'accroche écrit en premier (indication, toujours fidèle au passage). */
export type HookTonePreference = "auto" | "curiosity" | "information" | "humor" | "emotion" | "punchy";
export const HOOK_TONES: readonly HookTonePreference[] = ["auto", "curiosity", "information", "humor", "emotion", "punchy"];
/**
 * Formats éditoriaux que l'IA connaît (mêmes identifiants que lib/ai/editorial.ts › FORMAT_IDS et la
 * fonction serveur analyze ; vérifié par tests/ai-preferences.test.ts).
 */
export const AI_FORMATS = ["storytelling", "debate", "reveal", "humor", "emotion", "analysis", "question", "testimony", "reaction"] as const;
export type AiFormat = (typeof AI_FORMATS)[number];
const isAiFormat = (v: unknown): v is AiFormat => (AI_FORMATS as readonly unknown[]).includes(v);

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
   * Nouveaux clips : bruits parasites réduits (« Améliorer la voix », lib/audio/voice.ts). Désactivé par
   * défaut : à activer après écoute. « Légère » garde plus d'ambiance (la voix d'origine d'abord).
   */
  voiceCleanup: VoiceCleanupPreference;
  /**
   * Nouveaux clips : style des sous-titres. Karaoké et viral : avec un compte (sinon classiques).
   * (Remplace l'ancien réglage « karaoke » oui/non, relu une fois.)
   */
  subtitleStyle: SubtitleStyle;
  /** Nouveaux clips : couleur du mot prononcé en karaoké (dernière couleur choisie dans le studio). */
  karaokeColor: string;
  /** Notification du navigateur quand un export se termine, onglet en arrière-plan. */
  notifyExport: boolean;
  /** Bouton « Réflexion » du cadre de saisie : modèles de l'analyse (lib/ai/level.ts), ramenés selon l'offre. */
  analysisLevel: AnalysisLevel;
  /** Analyse visuelle des moments forts : accord de l'utilisateur (voir VisualPreference). */
  visualAnalysis: VisualPreference;
  /**
   * B-Roll automatiques (Pro, Ultra) : vidéos d'illustration ajoutées aux nouveaux clips. Jamais
   * activé par défaut : seulement si l'utilisateur le choisit (accueil ou Paramètres › Montage).
   */
  brollAuto: boolean;
  /** Nouveaux clips : « Améliorer la qualité de l'image » activé d'emblée (lib/enhance, à l'export). */
  enhanceAuto: boolean;
  /** Nouveaux clips : accroche affichée (sinon proposée dans le studio, sans être affichée). */
  hookEnabled: boolean;
  /** Nouveaux clips : durée d'affichage de l'accroche. */
  hookDuration: HookDurationPreference;
  /** Cadrage : style favorisé par le montage intelligent (« auto » : l'IA choisit seule). Indication. */
  framingPreferred: FramingDefault;
  /** Cadrage : styles jamais utilisés par le montage intelligent. Obligatoire. */
  framingExcluded: FramingStyle[];
  /** Analyse IA : durée des clips (obligatoire, CLIP_LENGTHS). */
  clipLength: ClipLength;
  /** Analyse IA : rythme favorisé (indication). */
  clipPace: ClipPacePreference;
  /** Analyse IA : formats favoris (indication ; vide = aucun en particulier). */
  favoriteFormats: AiFormat[];
  /** Analyse IA : ton de l'accroche (indication). */
  hookTone: HookTonePreference;
  /** Émojis dans l'accroche (non : retirés par le site, à coup sûr). */
  hookEmojis: boolean;
  /** Analyse IA : note pondérée d'après les résultats publiés du compte (lib/performance-stats.ts). Désactivé par défaut. */
  learnFromResults: boolean;
  /** Brand Kit : identité utilisée (logo sur les clips) ; "" : aucune. */
  brandKit: string;
}

export const DEFAULT_PREFERENCES: Preferences = {
  language: "auto",
  theme: "dark",
  motion: "system",
  contrast: "system",
  removeSilences: true,
  tightenMode: "balanced",
  normalizeAudio: NORMALIZE_DEFAULT,
  voiceCleanup: "off",
  subtitleStyle: "karaoke",
  karaokeColor: KARAOKE_DEFAULT_COLOR,
  notifyExport: false,
  analysisLevel: DEFAULT_LEVEL,
  visualAnalysis: "ask",
  brollAuto: false,
  enhanceAuto: false,
  hookEnabled: true,
  hookDuration: "full",
  framingPreferred: "auto",
  framingExcluded: [],
  clipLength: "auto",
  clipPace: "auto",
  favoriteFormats: [],
  hookTone: "auto",
  hookEmojis: true,
  learnFromResults: false,
  brandKit: "",
};

/** Préférences de MONTAGE : gardées dans le compte et modifiables pour une seule vidéo. */
export const EDITING_KEYS = [
  "removeSilences",
  "tightenMode",
  "normalizeAudio",
  "voiceCleanup",
  "subtitleStyle",
  "karaokeColor",
  "visualAnalysis",
  "brollAuto",
  "enhanceAuto",
  "hookEnabled",
  "hookDuration",
  "framingPreferred",
  "framingExcluded",
  "clipLength",
  "clipPace",
  "favoriteFormats",
  "hookTone",
  "hookEmojis",
  "learnFromResults",
  "brandKit",
] as const satisfies readonly (keyof Preferences)[];
export type EditingKey = (typeof EDITING_KEYS)[number];
export type EditingPreferences = Pick<Preferences, EditingKey>;
/** Réglages propres à une vidéo (seulement ceux qui diffèrent des préférences générales). */
export type EditingOverride = Partial<EditingPreferences>;
/**
 * Réglages qu'une vidéo ne peut pas changer seule : l'accord pour l'analyse visuelle (envoi
 * d'images à Google) se donne une fois pour le compte.
 */
export const ACCOUNT_ONLY_KEYS: readonly EditingKey[] = ["visualAnalysis"];

/** Valeur d'un réglage de montage lue sans confiance (navigateur, compte, projet) ; undefined si invalide. */
function editingValue<K extends EditingKey>(key: K, v: unknown): EditingPreferences[K] | undefined {
  const ok = ((): boolean => {
    switch (key) {
      case "removeSilences":
      case "normalizeAudio":
      case "brollAuto":
      case "enhanceAuto":
      case "hookEnabled":
      case "hookEmojis":
      case "learnFromResults":
        return typeof v === "boolean";
      case "clipLength":
        return typeof v === "string" && Object.hasOwn(CLIP_LENGTHS, v);
      case "clipPace":
        return v === "auto" || v === "calm" || v === "dynamic";
      case "hookTone":
        return (HOOK_TONES as readonly unknown[]).includes(v);
      case "favoriteFormats":
        return Array.isArray(v);
      case "tightenMode":
        return v === "light" || v === "balanced" || v === "strong";
      case "voiceCleanup":
        return v === "off" || v === "light" || v === "normal";
      case "subtitleStyle":
        return v === "classic" || v === "karaoke" || v === "viral";
      case "karaokeColor":
        return validHexColor(v) !== null;
      case "visualAnalysis":
        return v === "ask" || v === "on" || v === "off";
      case "hookDuration":
        return v === "full" || (typeof v === "string" && v.trim() !== "" && validHookSeconds(Number(v)) !== null);
      case "framingPreferred":
        return v === "auto" || isFramingStyle(v);
      case "framingExcluded":
        return Array.isArray(v);
      case "brandKit":
        return v === "" || isBrandKitId(v);
    }
    return false;
  })();
  if (!ok) return undefined;
  if (key === "framingExcluded") return cleanExcluded(v) as EditingPreferences[K];
  // Formats connus, sans doublon, dans l'ordre de la bibliothèque.
  if (key === "favoriteFormats") return AI_FORMATS.filter((f) => (v as unknown[]).some((x) => x === f && isAiFormat(x))) as EditingPreferences[K];
  return (key === "karaokeColor" ? validHexColor(v) : v) as EditingPreferences[K];
}

/** Réglages de montage valides d'un objet quelconque (les autres clés et valeurs sont ignorées). */
export function cleanEditing(raw: unknown, options: { overrideOnly?: boolean } = {}): EditingOverride {
  const out: EditingOverride = {};
  if (!raw || typeof raw !== "object") return out;
  const r = raw as Record<string, unknown>;
  for (const key of EDITING_KEYS) {
    if (options.overrideOnly && ACCOUNT_ONLY_KEYS.includes(key)) continue;
    const v = editingValue(key, r[key]);
    if (v !== undefined) (out as Record<string, unknown>)[key] = v;
  }
  return out;
}

/** Les préférences de montage seules (envoyées au compte). */
export function editingOf(p: Preferences): EditingPreferences {
  return Object.fromEntries(EDITING_KEYS.map((k) => [k, p[k]])) as EditingPreferences;
}

/** Préférences effectives d'une vidéo : générales, puis ses propres réglages par-dessus. */
export function withOverride(p: Preferences, override: EditingOverride | null | undefined): Preferences {
  return override ? { ...p, ...cleanEditing(override, { overrideOnly: true }) } : p;
}

/**
 * À la connexion : appliquer les préférences du compte (le compte fait foi, d'un appareil à
 * l'autre), ou y envoyer celles du navigateur si le compte n'en a pas encore.
 */
export function syncOnSignIn(remote: EditingOverride | null): "apply" | "upload" {
  return remote && Object.keys(remote).length > 0 ? "apply" : "upload";
}

/** Préférences de cadrage du montage intelligent (lib/montage/framing.ts), cohérentes. */
export const framingOf = (p: Pick<Preferences, "framingPreferred" | "framingExcluded">): FramingPrefs =>
  cleanFraming({ preferred: p.framingPreferred, excluded: p.framingExcluded });

/** Bornes de durée des clips (obligatoires) choisies dans les préférences. */
export const clipSecondsOf = (p: Pick<Preferences, "clipLength">): { min: number; max: number } => CLIP_LENGTHS[p.clipLength] ?? CLIP_LENGTHS.auto;

/** Indications données à l'analyse IA (envoyées seulement si elles diffèrent du réglage automatique). */
export interface AiHints {
  pace?: Exclude<ClipPacePreference, "auto">;
  formats?: AiFormat[];
  tone?: Exclude<HookTonePreference, "auto">;
  /** false : aucune émoji dans les accroches. */
  emojis?: false;
}

/** Indications IA des préférences (objet vide = analyse exactement comme avant). */
export function aiHintsOf(p: Pick<Preferences, "clipPace" | "favoriteFormats" | "hookTone" | "hookEmojis">): AiHints {
  const out: AiHints = {};
  if (p.clipPace !== "auto") out.pace = p.clipPace;
  if (p.favoriteFormats.length) out.formats = [...p.favoriteFormats];
  if (p.hookTone !== "auto") out.tone = p.hookTone;
  if (!p.hookEmojis) out.emojis = false;
  return out;
}

/**
 * Signature des indications qui changent le CHOIX de l'IA (rythme, formats, ton), gardée avec
 * l'analyse : si elle diffère des préférences actuelles, Résultats propose de relancer l'analyse.
 * Les émojis n'y figurent pas : ils sont retirés par le site sans nouvelle analyse.
 */
export function aiHintsKey(h: AiHints): string {
  return [h.pace, h.formats?.join("+"), h.tone].filter(Boolean).join("|");
}

/** Durée d'accroche du plan de montage (null = tout le clip). */
export const hookSeconds = (d: HookDurationPreference): number | null => (d === "full" ? null : Number(d));

export const PREFERENCES_KEY = `${PRODUCT.fileSlug}:preferences`;

/** Relit les préférences enregistrées ; valeurs par défaut pour tout ce qui manque ou est illisible. */
export function readPreferences(): Preferences {
  try {
    const raw = localStorage.getItem(PREFERENCES_KEY);
    if (!raw) return { ...DEFAULT_PREFERENCES };
    const s = JSON.parse(raw) as Partial<Preferences> & { karaoke?: unknown };
    const editing = { ...DEFAULT_PREFERENCES, ...cleanEditing(s) };
    return {
      ...editing,
      language: s.language === "auto" || isUiLanguage(s.language) ? s.language : DEFAULT_PREFERENCES.language,
      theme: s.theme === "dark" || s.theme === "light" || s.theme === "system" ? s.theme : DEFAULT_PREFERENCES.theme,
      motion: s.motion === "reduce" ? "reduce" : "system",
      contrast: s.contrast === "more" ? "more" : "system",
      // Ancien réglage « karaoke » oui/non (relu une fois).
      subtitleStyle: editingValue("subtitleStyle", s.subtitleStyle) ?? (s.karaoke === false ? "classic" : DEFAULT_PREFERENCES.subtitleStyle),
      notifyExport: typeof s.notifyExport === "boolean" ? s.notifyExport : DEFAULT_PREFERENCES.notifyExport,
      analysisLevel: isAnalysisLevel(s.analysisLevel) ? s.analysisLevel : DEFAULT_PREFERENCES.analysisLevel,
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

