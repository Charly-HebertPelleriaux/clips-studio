"use client";

import { useEffect, useState } from "react";

/**
 * Durée des disparitions (menus, fenêtres, tiroir), en millisecondes.
 * Identique aux animations « *-out » de app/globals.css (--animate-fade-out, pop-out, slide-out).
 */
export const EXIT_MS = 140;

/**
 * Garde un élément affiché le temps de son animation de sortie.
 * - `mounted` : l'élément doit être rendu ;
 * - `leaving` : il est en train de disparaître (classe « *-out », et plus aucun clic accepté).
 * Rouvert pendant sa sortie, il reprend directement son animation d'entrée.
 */
export function usePresence(open: boolean): { mounted: boolean; leaving: boolean } {
  const [mounted, setMounted] = useState(open);

  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    const timer = setTimeout(() => setMounted(false), EXIT_MS);
    return () => clearTimeout(timer);
  }, [open]);

  return { mounted: open || mounted, leaving: !open && mounted };
}
