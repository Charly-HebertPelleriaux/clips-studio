/**
 * Langue de l'interface (français ou anglais).
 *
 * Tous les textes affichés viennent de `t` : `t.menu.settings`, `t.studio.noVideoTitle`…
 * `t` renvoie toujours les textes de la langue choisie : les composants comme les fonctions
 * de lib/ l'utilisent directement. Au changement de langue, les pages sont simplement
 * redessinées (voir state/preferences.tsx) ; le projet ouvert, lui, reste en mémoire.
 *
 * Ajouter une langue : un fichier de même forme que fr.ts (le type UiTexts l'impose),
 * puis une ligne dans UI_LANGUAGES et DICTIONARIES.
 */
import { en } from "./en";
import { fr, type UiTexts } from "./fr";

export type { UiTexts };
export type UiLanguage = "fr" | "en";

/** Langues proposées, chacune écrite dans sa propre langue (comme sur la plupart des sites). */
export const UI_LANGUAGES: { code: UiLanguage; label: string }[] = [
  { code: "fr", label: "Français" },
  { code: "en", label: "English" },
];

const DICTIONARIES: Record<UiLanguage, UiTexts> = { fr, en };

let current: UiLanguage = "fr";

/** Langue actuellement affichée. */
export function getUiLanguage(): UiLanguage {
  return current;
}

/** Change la langue des textes (appelé par PreferencesProvider, qui redessine ensuite les pages). */
export function setUiLanguage(lang: UiLanguage) {
  current = lang;
}

export function isUiLanguage(value: unknown): value is UiLanguage {
  return value === "fr" || value === "en";
}

/** Langue du navigateur ramenée à une langue proposée : français si elle commence par « fr », sinon anglais. */
export function browserLanguage(): UiLanguage {
  if (typeof navigator === "undefined") return "fr";
  const list = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const l of list) {
    const code = (l ?? "").slice(0, 2).toLowerCase();
    if (isUiLanguage(code)) return code;
  }
  return "en";
}

/** Code régional pour les dates et les nombres (toLocaleDateString…). */
export function uiLocale(): string {
  return current === "en" ? "en-US" : "fr-FR";
}

/** Objet qui renvoie toujours vers `target()` (lecture, `in`, Object.keys…). */
function forward<T extends object>(target: () => object): ProxyHandler<T> {
  return {
    get: (_t, prop) => Reflect.get(target(), prop),
    has: (_t, prop) => Reflect.has(target(), prop),
    ownKeys: () => Reflect.ownKeys(target()),
    getOwnPropertyDescriptor: (_t, prop) => {
      const d = Reflect.getOwnPropertyDescriptor(target(), prop);
      return d ? { ...d, configurable: true } : undefined;
    },
  };
}

/** Textes de l'interface dans la langue choisie. */
export const t: UiTexts = new Proxy({} as UiTexts, forward(() => DICTIONARIES[current]));

/**
 * Une partie des textes, qui suit elle aussi la langue choisie :
 * `const tx = section("composer")` en haut d'un fichier, puis `tx.submit`.
 */
export function section<K extends keyof UiTexts>(key: K): UiTexts[K] {
  return new Proxy({} as UiTexts[K] & object, forward(() => t[key] as object)) as UiTexts[K];
}
