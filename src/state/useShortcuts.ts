"use client";

/**
 * Branche des raccourcis (définis dans lib/shortcuts.ts) sur les actions d'un écran.
 *
 *   useShortcuts({ playPause: togglePlay, exportClip: exportActive });
 *
 * Une action qui renvoie `false` n'a rien fait (ex. bouton désactivé) : la touche garde alors
 * son effet normal dans le navigateur.
 */
import { useEffect, useRef, useSyncExternalStore } from "react";
import { allowedHere, detectMac, SHORTCUTS, type FocusKind, type ShortcutId } from "@/lib/shortcuts";

type Handler = (e: KeyboardEvent) => void | boolean;
export type ShortcutHandlers = Partial<Record<ShortcutId, Handler>>;

const CONTROL_ROLES = ["button", "radio", "slider", "tab", "menuitem", "option", "checkbox", "switch", "link"];

function focusKind(target: EventTarget | null): FocusKind {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return "page";
  const tag = el.tagName;
  if (el.isContentEditable || tag === "TEXTAREA" || tag === "SELECT") return "editable";
  if (tag === "INPUT") {
    const type = (el as HTMLInputElement).type;
    // Cases à cocher, curseurs, boutons : des commandes, pas des champs de saisie.
    return ["range", "checkbox", "radio", "button", "submit", "reset", "file", "color"].includes(type)
      ? "control"
      : "editable";
  }
  if (tag === "BUTTON" || tag === "A" || tag === "SUMMARY") return "control";
  if (CONTROL_ROLES.includes(el.getAttribute("role") ?? "")) return "control";
  return "page";
}

export function useShortcuts(handlers: ShortcutHandlers, enabled = true) {
  const ref = useRef(handlers);
  ref.current = handlers;

  useEffect(() => {
    if (!enabled) return;
    const mac = detectMac();
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      // Une fenêtre est ouverte (connexion) : elle a la main sur le clavier.
      if (document.querySelector('[aria-modal="true"]')) return;
      const focus = focusKind(e.target);
      for (const [id, handler] of Object.entries(ref.current) as [ShortcutId, Handler | undefined][]) {
        if (!handler || !SHORTCUTS[id].match(e, mac) || !allowedHere(id, focus, e)) continue;
        if (handler(e) !== false) e.preventDefault();
        return;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
}

const noSubscribe = () => () => {};

/**
 * Système de l'utilisateur, pour afficher « Ctrl » ou « ⌘ » dans les infobulles.
 * Rendu côté serveur : Windows par défaut, puis corrigé dès l'affichage dans le navigateur.
 */
export function useIsMac(): boolean {
  return useSyncExternalStore(noSubscribe, detectMac, () => false);
}
