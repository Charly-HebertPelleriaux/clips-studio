"use client";

/**
 * Branche des raccourcis (définis dans lib/shortcuts.ts) sur les actions d'un écran.
 *
 *   useShortcuts({ playPause: togglePlay, exportClip: exportActive });
 *
 * Une action qui renvoie `false` n'a rien fait (ex. bouton désactivé) : la touche garde alors
 * son effet normal dans le navigateur. L'arbitrage entre écrans, menus et fenêtres est fait par
 * un seul écouteur (state/keyboard.ts).
 *
 *   useDismiss(open, close, { modal: true });
 *
 * Échap ferme la couche ouverte la plus récente, une seule à la fois (fenêtre, tiroir, panneau).
 */
import { useEffect, useRef, useSyncExternalStore } from "react";
import { detectMac } from "@/lib/shortcuts";
import { addDismissLayer, addShortcuts, type ShortcutHandlers } from "./keyboard";

export type { ShortcutHandlers } from "./keyboard";

export function useShortcuts(handlers: ShortcutHandlers, enabled = true, priority = 0) {
  const ref = useRef(handlers);
  ref.current = handlers;

  useEffect(() => {
    if (!enabled) return;
    return addShortcuts(() => ref.current, priority);
  }, [enabled, priority]);
}

/**
 * Tant que `open` est vrai, Échap appelle `onDismiss` (si aucune couche plus récente n'est
 * ouverte). `modal` : les raccourcis des écrans sont suspendus pendant ce temps.
 */
export function useDismiss(open: boolean, onDismiss: () => void, { modal = false }: { modal?: boolean } = {}) {
  const ref = useRef(onDismiss);
  ref.current = onDismiss;

  useEffect(() => {
    if (!open) return;
    return addDismissLayer(() => ref.current(), modal);
  }, [open, modal]);
}

const noSubscribe = () => () => {};

/**
 * Système de l'utilisateur, pour afficher « Ctrl » ou « ⌘ » dans les infobulles.
 * Rendu côté serveur : Windows par défaut, puis corrigé dès l'affichage dans le navigateur.
 */
export function useIsMac(): boolean {
  return useSyncExternalStore(noSubscribe, detectMac, () => false);
}
