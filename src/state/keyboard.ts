/**
 * Clavier : un seul écouteur pour toute l'application, qui décide qui reçoit chaque touche
 * (audit du 15 novembre 2026). Avant, chaque écran, menu et fenêtre posait son propre écouteur :
 * Échap fermait deux choses à la fois, Espace refaisait le dernier clic ou faisait défiler la
 * page, les flèches ne marchaient plus après un clic sur un bouton…
 *
 * Ordre de priorité, du plus fort au plus faible :
 * 1. L'élément qui a le focus, s'il gère la touche lui-même (il appelle preventDefault) :
 *    champ de renommage, menu du profil, timeline, poignée de l'accroche…
 * 2. Échap : la couche ouverte la plus récente se ferme (fenêtre de connexion, puis tiroir du
 *    menu, puis panneau « Pourquoi cette note ? »…), une seule à la fois.
 * 3. Fenêtre modale ouverte : rien d'autre (elle a la main sur le clavier).
 * 4. Raccourcis des écrans (lib/shortcuts.ts), selon l'endroit où est le focus ; à priorité
 *    égale, le dernier écran monté passe d'abord. Une action qui renvoie `false` n'a rien fait :
 *    la touche passe au suivant, puis garde son effet normal dans le navigateur.
 *
 * Module sans React (testable tel quel dans un navigateur) ; les crochets sont dans
 * state/useShortcuts.ts.
 */
import { describeFocus, detectMac, repeatAllowed, SHORTCUTS, allowedHere, type ShortcutId } from "@/lib/shortcuts";

export type ShortcutHandler = (e: KeyboardEvent) => void | boolean;
export type ShortcutHandlers = Partial<Record<ShortcutId, ShortcutHandler>>;

interface ShortcutLayer {
  order: number;
  priority: number;
  /** Lu au moment de la frappe (les fonctions de l'écran changent à chaque rendu). */
  get: () => ShortcutHandlers;
}

interface DismissLayer {
  order: number;
  /** Fenêtre modale : les raccourcis des écrans sont suspendus tant qu'elle est ouverte. */
  modal: boolean;
  dismiss: () => void;
}

const shortcutLayers: ShortcutLayer[] = [];
const dismissLayers: DismissLayer[] = [];
let counter = 0;
let installed = false;

/**
 * Comment le focus est arrivé sur chaque élément : clic/toucher ou clavier. Sert à rendre Espace
 * au lecteur après un clic sur un bouton, sans gêner la navigation au clavier.
 */
let modality: "pointer" | "keyboard" = "keyboard";
const focusOrigin = new WeakMap<EventTarget, "pointer" | "keyboard">();
const onPointerDown = () => {
  modality = "pointer";
};
const onAnyKey = () => {
  modality = "keyboard";
};
const onFocusIn = (e: FocusEvent) => {
  if (e.target) focusOrigin.set(e.target, modality);
};

function onKeyDown(e: KeyboardEvent) {
  // 1. L'élément qui a le focus s'en est déjà servi, ou une saisie (accents, IME) est en cours.
  if (e.defaultPrevented || e.isComposing) return;

  // 2. Échap : seulement la couche du dessus.
  if (e.key === "Escape" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && dismissLayers.length > 0) {
    const top = dismissLayers.reduce((a, b) => (b.order > a.order ? b : a));
    e.preventDefault();
    top.dismiss();
    return;
  }

  // 3. Fenêtre modale ouverte (déclarée ici, ou marquée aria-modal par un autre composant).
  if (dismissLayers.some((l) => l.modal) || document.querySelector('[aria-modal="true"]')) return;

  // 4. Raccourcis des écrans.
  if (shortcutLayers.length === 0) return;
  const mac = detectMac();
  const target = e.target instanceof Element ? (e.target as HTMLElement) : null;
  const focus = describeFocus(target, target !== null && focusOrigin.get(target) === "pointer");
  const layers = [...shortcutLayers].sort((a, b) => b.priority - a.priority || b.order - a.order);
  for (const layer of layers) {
    const handlers = layer.get();
    for (const [id, handler] of Object.entries(handlers) as [ShortcutId, ShortcutHandler | undefined][]) {
      if (!handler || !SHORTCUTS[id].match(e, mac) || !allowedHere(id, focus)) continue;
      // Touche maintenue sur une action qui ne se répète pas : avalée (pas de défilement de la
      // page avec Espace maintenu, pas de second export avec Ctrl+Entrée maintenu).
      if (!repeatAllowed(id, e)) {
        e.preventDefault();
        return;
      }
      if (handler(e) !== false) {
        e.preventDefault();
        return;
      }
    }
  }
}

function install() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  // Phase de capture : notées avant tout le reste (même si un composant arrête l'événement).
  window.addEventListener("pointerdown", onPointerDown, true);
  window.addEventListener("keydown", onAnyKey, true);
  window.addEventListener("focusin", onFocusIn, true);
  window.addEventListener("keydown", onKeyDown);
}

/**
 * Branche des raccourcis ; renvoie la fonction qui les retire.
 * `priority` : plus grand = consulté d'abord (par défaut 0 ; comportements de base : négatif).
 */
export function addShortcuts(get: () => ShortcutHandlers, priority = 0): () => void {
  install();
  const layer: ShortcutLayer = { order: ++counter, priority, get };
  shortcutLayers.push(layer);
  return () => {
    const i = shortcutLayers.indexOf(layer);
    if (i >= 0) shortcutLayers.splice(i, 1);
  };
}

/** Ouvre une couche qu'Échap referme (la plus récente d'abord) ; renvoie la fonction qui la retire. */
export function addDismissLayer(dismiss: () => void, modal = false): () => void {
  install();
  const layer: DismissLayer = { order: ++counter, modal, dismiss };
  dismissLayers.push(layer);
  return () => {
    const i = dismissLayers.indexOf(layer);
    if (i >= 0) dismissLayers.splice(i, 1);
  };
}

/** Une fenêtre modale (connexion, tiroir du menu) est-elle ouverte ? */
export function modalOpen(): boolean {
  return dismissLayers.some((l) => l.modal);
}
