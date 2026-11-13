import { t } from "../i18n";
/**
 * Raccourcis clavier : la liste complète, au même endroit.
 *
 * Chaque raccourci dit quelle touche il attend et où il est permis (dans un champ de saisie,
 * sur un bouton…). Les écrans branchent leurs actions avec le crochet `useShortcuts`, qui
 * réutilise les mêmes fonctions que les boutons. Pour en ajouter un : une entrée ici, puis
 * une ligne dans l'écran concerné.
 *
 * Règles communes : Ctrl sous Windows/Linux, ⌘ sous macOS ; aucun raccourci du navigateur
 * n'est remplacé ; rien ne se déclenche pendant la frappe dans un champ (sauf mention) ni
 * quand une fenêtre (connexion) est ouverte.
 *
 * Studio (un clip à la fois, depuis le 12 novembre 2026) : lecture, déplacement, et
 * Ctrl/⌘ + Entrée pour exporter le clip. Plus de raccourcis de début, de fin ni d'ajout.
 */

export type ShortcutId = "playPause" | "seekBack" | "seekForward" | "exportClip" | "focusImport" | "leaveField";

/** Ce qu'il faut savoir d'un événement clavier (sous-ensemble de KeyboardEvent, pour les tests). */
export interface KeyInput {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat?: boolean;
}

/** Où se trouve le focus au moment de la frappe. */
export type FocusKind = "page" | "editable" | "control";

interface ShortcutDef {
  /** Touches affichées : « Mod » = Ctrl ou ⌘ selon le système ; Space, Enter, Escape = nom dans la langue choisie. */
  keys: string[];
  /** Valeur de l'attribut aria-keyshortcuts (lecteurs d'écran). */
  aria: (mac: boolean) => string;
  match: (e: KeyInput, mac: boolean) => boolean;
  /** Permis pendant la frappe dans un champ ? */
  inFields?: boolean;
  /** Seulement dans un champ (ex. Échap pour en sortir). */
  onlyInFields?: boolean;
  /** Permis quand le focus est sur un bouton, un curseur… ? (Espace et flèches y ont déjà un sens.) */
  onControls?: boolean;
  /** Touche maintenue : répéter l'action ? */
  repeat?: boolean;
}

const noModifier = (e: KeyInput) => !e.ctrlKey && !e.metaKey && !e.altKey;
/** Ctrl sous Windows/Linux, ⌘ sous macOS, sans autre modificateur. */
const mod = (e: KeyInput, mac: boolean) =>
  (mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) && !e.altKey && !e.shiftKey;

export const SHORTCUTS: Record<ShortcutId, ShortcutDef> = {
  playPause: { keys: ["Space"], aria: () => "Space", match: (e) => noModifier(e) && !e.shiftKey && e.key === " " },
  seekBack: {
    keys: ["←"],
    aria: () => "ArrowLeft Shift+ArrowLeft",
    match: (e) => noModifier(e) && e.key === "ArrowLeft",
    repeat: true,
  },
  seekForward: {
    keys: ["→"],
    aria: () => "ArrowRight Shift+ArrowRight",
    match: (e) => noModifier(e) && e.key === "ArrowRight",
    repeat: true,
  },
  // Studio : exporter le clip ouvert (même fonction que le bouton « Exporter le clip »).
  exportClip: {
    keys: ["Mod", "Enter"],
    aria: (mac) => (mac ? "Meta+Enter" : "Control+Enter"),
    match: (e, mac) => mod(e, mac) && e.key === "Enter",
    inFields: true,
    onControls: true,
  },
  // « / » : convention des sites (GitHub…) pour aller à l'action principale (bouton d'import).
  // Sur un clavier AZERTY, « / » demande Maj : Maj est donc accepté.
  focusImport: { keys: ["/"], aria: () => "/", match: (e) => noModifier(e) && e.key === "/", onControls: true },
  leaveField: { keys: ["Escape"], aria: () => "Escape", match: (e) => noModifier(e) && e.key === "Escape", onlyInFields: true },
};

/** Le raccourci est-il permis à cet endroit ? */
export function allowedHere(id: ShortcutId, focus: FocusKind, e: KeyInput): boolean {
  const def = SHORTCUTS[id];
  if (e.repeat && !def.repeat) return false;
  if (def.onlyInFields) return focus === "editable";
  if (focus === "editable") return Boolean(def.inFields);
  if (focus === "control") return Boolean(def.onControls);
  return true;
}

/** Nom affiché d'une touche, dans la langue choisie. */
function keyName(k: string): string {
  return k === "Space" ? t.keys.space : k === "Enter" ? t.keys.enter : k === "Escape" ? t.keys.escape : k;
}

/** Notation du système : « Ctrl+Entrée » sous Windows/Linux, « ⌘ Entrée » sous macOS. */
export function formatShortcut(id: ShortcutId, mac: boolean): string {
  return SHORTCUTS[id].keys.map((k) => (k === "Mod" ? (mac ? "⌘" : "Ctrl") : keyName(k))).join(mac ? " " : "+");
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
