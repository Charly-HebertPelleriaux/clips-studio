import { t } from "../i18n";
/**
 * Raccourcis clavier : la liste complète, au même endroit.
 *
 * Chaque raccourci dit quelle touche il attend, et quelle touche « native » il utilise (Espace,
 * flèches) : c'est ce qui décide s'il doit laisser la main à l'élément qui a le focus. Les écrans
 * branchent leurs actions avec le crochet `useShortcuts`, qui réutilise les mêmes fonctions que
 * les boutons ; un seul écouteur (state/keyboard.ts) décide qui reçoit chaque touche.
 *
 * Règles communes (audit du 15 novembre 2026) :
 * - Ctrl sous Windows/Linux, ⌘ sous macOS ; aucun raccourci du navigateur n'est remplacé.
 * - Pendant la frappe dans un champ : rien, sauf Ctrl/⌘+Entrée (exporter) et Échap (sortir).
 * - Dans un menu ou une fenêtre ouverte : rien de global, le menu a la main.
 * - Espace : laissé au bouton qui a le focus **seulement** si on y est arrivé au clavier (Tab).
 *   Après un clic sur un bouton (Lecture, Sélectionner, une option…), Espace revient au lecteur,
 *   comme sur YouTube : avant, il « recliquait » le dernier bouton, ou faisait défiler la page.
 * - Flèches : laissées aux éléments qui s'en servent (curseurs, groupes d'options, onglets, menus,
 *   listes) ; sur un simple bouton ou lien, elles déplacent la lecture.
 * - Touche maintenue : seules les flèches se répètent ; une répétition d'Espace est avalée (sans
 *   relancer la lecture… ni faire défiler la page).
 *
 * Studio (un clip à la fois, depuis le 12 novembre 2026) : lecture, déplacement, début/fin
 * (Début, Fin), zoom de la timeline (+, −), onglets du clip (1 à 5), liste des raccourcis (?),
 * retrait du B-Roll sélectionné, annuler/rétablir, et Ctrl/⌘ + Entrée pour exporter le clip.
 */

export type ShortcutId =
  | "playPause"
  | "seekBack"
  | "seekForward"
  | "seekStart"
  | "seekEnd"
  | "zoomIn"
  | "zoomOut"
  | "openTab"
  | "showShortcuts"
  | "exportClip"
  | "focusImport"
  | "leaveField"
  | "deleteSelection"
  | "undo"
  | "redo";

/** Ce qu'il faut savoir d'un événement clavier (sous-ensemble de KeyboardEvent, pour les tests). */
export interface KeyInput {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat?: boolean;
  /** Touche physique (« Digit1 ») : les chiffres sans Maj sur un clavier AZERTY. */
  code?: string;
}

/**
 * Où se trouve le focus au moment de la frappe, et ce que l'élément fait déjà de lui-même avec
 * les touches (voir `describeFocus`).
 */
export interface FocusContext {
  /** Champ de saisie : texte, zone de texte, liste déroulante, zone éditable. */
  editable: boolean;
  /** L'élément s'active avec Espace (bouton, case à cocher, interrupteur, résumé…). */
  activatesOnSpace: boolean;
  /** L'élément (ou le groupe qui le contient) se sert des flèches : curseur, options, onglets, menu, liste. */
  usesArrows: boolean;
  /** Focus venu d'un clic ou d'un toucher (pas de Tab) : Espace n'a pas à « recliquer ». */
  pointerFocus: boolean;
  /** Dans un menu ou une fenêtre : aucun raccourci global. */
  inPopup: boolean;
}

/** Rien n'a le focus (ou un simple bloc de la page). */
export const PAGE_FOCUS: FocusContext = {
  editable: false,
  activatesOnSpace: false,
  usesArrows: false,
  pointerFocus: false,
  inPopup: false,
};

interface ShortcutDef {
  /** Touches affichées : « Mod » = Ctrl ou ⌘ selon le système ; Space, Enter, Escape = nom dans la langue choisie. */
  keys: string[];
  /** Valeur de l'attribut aria-keyshortcuts (lecteurs d'écran). */
  aria: (mac: boolean) => string;
  match: (e: KeyInput, mac: boolean) => boolean;
  /** Touche dont l'élément qui a le focus peut avoir besoin (il garde alors la priorité). */
  uses?: "space" | "arrows";
  /** Permis pendant la frappe dans un champ ? */
  inFields?: boolean;
  /** Seulement dans un champ (ex. Échap pour en sortir). */
  onlyInFields?: boolean;
  /** Touche maintenue : répéter l'action ? */
  repeat?: boolean;
}

const noModifier = (e: KeyInput) => !e.ctrlKey && !e.metaKey && !e.altKey;
/** Ctrl sous Windows/Linux, ⌘ sous macOS, sans autre modificateur. */
const mod = (e: KeyInput, mac: boolean) =>
  (mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) && !e.altKey && !e.shiftKey;

export const SHORTCUTS: Record<ShortcutId, ShortcutDef> = {
  playPause: {
    keys: ["Space"],
    aria: () => "Space",
    match: (e) => noModifier(e) && !e.shiftKey && e.key === " ",
    uses: "space",
  },
  seekBack: {
    keys: ["←"],
    aria: () => "ArrowLeft Shift+ArrowLeft",
    match: (e) => noModifier(e) && e.key === "ArrowLeft",
    uses: "arrows",
    repeat: true,
  },
  seekForward: {
    keys: ["→"],
    aria: () => "ArrowRight Shift+ArrowRight",
    match: (e) => noModifier(e) && e.key === "ArrowRight",
    uses: "arrows",
    repeat: true,
  },
  // Studio : début et fin du clip (convention des logiciels de montage).
  seekStart: { keys: ["Home"], aria: () => "Home", match: (e) => noModifier(e) && !e.shiftKey && e.key === "Home", uses: "arrows" },
  seekEnd: { keys: ["End"], aria: () => "End", match: (e) => noModifier(e) && !e.shiftKey && e.key === "End", uses: "arrows" },
  // Studio : zoom de la timeline. « + » demande Maj sur la plupart des claviers : « = » est accepté aussi.
  zoomIn: { keys: ["+"], aria: () => "+", match: (e) => noModifier(e) && (e.key === "+" || e.key === "="), repeat: true },
  zoomOut: { keys: ["−"], aria: () => "-", match: (e) => noModifier(e) && e.key === "-", repeat: true },
  // Studio : 1 à 5 ouvrent les onglets du clip, dans l'ordre affiché (AZERTY : touche physique, sans Maj).
  openTab: {
    keys: ["1–5"],
    aria: () => "1 2 3 4 5",
    match: (e) => noModifier(e) && (/^[1-9]$/.test(e.key) || /^(Digit|Numpad)[1-9]$/.test(e.code ?? "")),
  },
  // « ? » : liste des raccourcis (convention GitHub, Gmail…). AZERTY : Maj + « , ».
  showShortcuts: { keys: ["?"], aria: () => "?", match: (e) => noModifier(e) && e.key === "?" },
  // Studio : exporter le clip ouvert (même fonction que le bouton « Exporter le clip »).
  exportClip: {
    keys: ["Mod", "Enter"],
    aria: (mac) => (mac ? "Meta+Enter" : "Control+Enter"),
    match: (e, mac) => mod(e, mac) && e.key === "Enter",
    inFields: true,
  },
  // « / » : convention des sites (GitHub…) pour aller à l'action principale (bouton d'import).
  // Sur un clavier AZERTY, « / » demande Maj : Maj est donc accepté.
  focusImport: { keys: ["/"], aria: () => "/", match: (e) => noModifier(e) && e.key === "/" },
  // Studio : retirer le B-Roll sélectionné dans la timeline.
  deleteSelection: {
    keys: ["Delete"],
    aria: () => "Delete Backspace",
    match: (e) => noModifier(e) && (e.key === "Delete" || e.key === "Backspace"),
  },
  // Studio : annuler / rétablir la dernière modification (dans un champ : l'annulation du texte).
  undo: {
    keys: ["Mod", "Z"],
    aria: (mac) => (mac ? "Meta+Z" : "Control+Z"),
    match: (e, mac) => mod(e, mac) && e.key.toLowerCase() === "z",
  },
  redo: {
    keys: ["Mod", "Shift", "Z"],
    aria: (mac) => (mac ? "Meta+Shift+Z" : "Control+Shift+Z"),
    match: (e, mac) => (mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) && !e.altKey && e.shiftKey && e.key.toLowerCase() === "z",
  },
  leaveField: { keys: ["Escape"], aria: () => "Escape", match: (e) => noModifier(e) && e.key === "Escape", onlyInFields: true },
};

/** Le raccourci est-il permis à cet endroit (sans compter la touche maintenue) ? */
export function allowedHere(id: ShortcutId, focus: FocusContext): boolean {
  const def = SHORTCUTS[id];
  if (def.onlyInFields) return focus.editable;
  if (focus.editable) return Boolean(def.inFields);
  if (focus.inPopup) return false;
  // Espace : à l'élément s'il s'active avec, sauf s'il a reçu le focus par un clic.
  if (def.uses === "space" && focus.activatesOnSpace && !focus.pointerFocus) return false;
  if (def.uses === "arrows" && focus.usesArrows) return false;
  return true;
}

/** Touche maintenue : l'action se répète-t-elle ? (Sinon la répétition est avalée.) */
export function repeatAllowed(id: ShortcutId, e: KeyInput): boolean {
  return !e.repeat || Boolean(SHORTCUTS[id].repeat);
}

// ---------- Où est le focus ? ----------

/** Ce que `describeFocus` lit d'un élément (sous-ensemble de HTMLElement, pour les tests). */
export interface FocusTarget {
  tagName: string;
  type?: string;
  isContentEditable?: boolean;
  getAttribute(name: string): string | null;
  closest(selector: string): unknown;
}

/** Champs `<input>` qui ne sont pas de la saisie de texte. */
const INPUT_SPACE = ["checkbox", "radio", "button", "submit", "reset", "file", "color", "image"];
const INPUT_ARROWS = ["range", "radio"];
/** Rôles ARIA qui s'activent avec Espace (les vrais boutons le font déjà). */
const ROLE_ARROWS = ["slider", "spinbutton", "scrollbar", "radio", "tab", "menuitem", "menuitemradio", "menuitemcheckbox", "option", "treeitem", "gridcell"];
/** Groupes qui se parcourent aux flèches. */
const COMPOSITE = '[role="menu"], [role="menubar"], [role="listbox"], [role="tablist"], [role="radiogroup"], [role="tree"], [role="grid"], [role="toolbar"]';
/** Menus et fenêtres : le clavier leur appartient. */
const POPUP = '[role="menu"], [role="menubar"], [role="listbox"], [role="dialog"], [role="alertdialog"]';

/**
 * Décrit l'élément qui a le focus. Seuls les éléments natifs (bouton, case à cocher…) comptent
 * comme « s'activant avec Espace » : un bloc avec un rôle ARIA gère lui-même ses touches (et
 * appelle preventDefault quand il s'en sert), sinon Espace ferait défiler la page.
 * `pointerFocus` : l'élément a reçu le focus par un clic ou un toucher (suivi par state/keyboard.ts ;
 * `:focus-visible` ne convient pas : le navigateur le rallume dès qu'une touche est pressée).
 */
export function describeFocus(el: FocusTarget | null | undefined, pointerFocus = false): FocusContext {
  if (!el || !el.tagName) return PAGE_FOCUS;
  const tag = el.tagName.toUpperCase();
  if (tag === "BODY" || tag === "HTML") return PAGE_FOCUS;
  const type = (el.type ?? "").toLowerCase();
  const role = el.getAttribute("role") ?? "";

  const editable =
    Boolean(el.isContentEditable) ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    (tag === "INPUT" && !INPUT_SPACE.includes(type) && type !== "range");
  if (editable) return { ...PAGE_FOCUS, editable: true };

  const activatesOnSpace = tag === "BUTTON" || tag === "SUMMARY" || (tag === "INPUT" && INPUT_SPACE.includes(type));
  const usesArrows = (tag === "INPUT" && INPUT_ARROWS.includes(type)) || ROLE_ARROWS.includes(role) || Boolean(el.closest(COMPOSITE));
  const inPopup = Boolean(el.closest(POPUP));
  return { editable: false, activatesOnSpace, usesArrows, pointerFocus, inPopup };
}

// ---------- Affichage ----------

/** Nom affiché d'une touche, dans la langue choisie. */
function keyName(k: string): string {
  const names: Record<string, string> = {
    Space: t.keys.space,
    Enter: t.keys.enter,
    Escape: t.keys.escape,
    Shift: t.keys.shift,
    Home: t.keys.home,
    End: t.keys.end,
    Delete: t.keys.delete,
  };
  return names[k] ?? k;
}

/** Notation du système : « Ctrl+Entrée » sous Windows/Linux, « ⌘ Entrée » sous macOS. */
export function formatShortcut(id: ShortcutId, mac: boolean): string {
  return SHORTCUTS[id].keys.map((k) => (k === "Mod" ? (mac ? "⌘" : "Ctrl") : k === "Shift" && mac ? "⇧" : keyName(k))).join(mac ? " " : "+");
}

/** Texte d'infobulle : « Exporter le clip (Ctrl+Entrée) ». */
export function withShortcut(label: string, id: ShortcutId, mac: boolean): string {
  return `${label} (${formatShortcut(id, mac)})`;
}

/** macOS (et iPad) : ⌘ au lieu de Ctrl. */
export function detectMac(): boolean {
  if (typeof navigator === "undefined") return false;
  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.platform;
  return /mac|iphone|ipad|ipod/i.test(platform ?? "");
}
