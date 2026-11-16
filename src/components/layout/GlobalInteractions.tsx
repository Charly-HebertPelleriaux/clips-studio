"use client";

/**
 * Comportements communs à toutes les pages (audit du 15 novembre 2026), posés une seule fois
 * dans la mise en page racine :
 * - Échap dans un champ de saisie : on en sort (les raccourcis de la page reviennent). Avant,
 *   seul le studio le faisait ; c'était différent d'une page à l'autre.
 * - Fichier glissé puis lâché à côté d'une zone d'import : rien ne se passe. Avant, le
 *   navigateur ouvrait la vidéo à la place du site (et le montage en cours était perdu).
 */
import { useEffect } from "react";
import { useShortcuts } from "@/state/useShortcuts";

/** Comportements de base : consultés après ceux des écrans. */
const BASE_PRIORITY = -100;

const carriesFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");

export default function GlobalInteractions() {
  useShortcuts(
    {
      leaveField: (e) => {
        const el = e.target as HTMLElement | null;
        if (!el || typeof el.blur !== "function") return false;
        el.blur();
      },
    },
    true,
    BASE_PRIORITY,
  );

  useEffect(() => {
    // Phase de remontée : une vraie zone d'import (accueil) a déjà appelé preventDefault.
    const onDragOver = (e: DragEvent) => {
      if (e.defaultPrevented || !carriesFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "none";
    };
    const onDrop = (e: DragEvent) => {
      if (!e.defaultPrevented && carriesFiles(e)) e.preventDefault();
    };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("drop", onDrop);
    };
  }, []);

  return null;
}
