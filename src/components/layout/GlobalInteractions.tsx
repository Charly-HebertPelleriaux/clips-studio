"use client";

/**
 * Comportements communs à toutes les pages (audit du 15 novembre 2026), posés une seule fois
 * dans la mise en page racine :
 * - Échap dans un champ de saisie : on en sort (les raccourcis de la page reviennent). Avant,
 *   seul le studio le faisait ; c'était différent d'une page à l'autre.
 * - Fichier glissé puis lâché à côté d'une zone d'import : rien ne se passe. Avant, le
 *   navigateur ouvrait la vidéo à la place du site (et le montage en cours était perdu).
 * - Survol d'un lien à la souris : pas d'adresse affichée en bas de la fenêtre.
 * - Survol d'un bouton : pas d'infobulle.
 */
import { useEffect } from "react";
import { useShortcuts } from "@/state/useShortcuts";

/** Comportements de base : consultés après ceux des écrans. */
const BASE_PRIORITY = -100;

const CONTROLS = "button, a, label, [role='button'], [role='radio'], [role='tab'], [role='switch'], [role='menuitem'], [role='option']";

const carriesFiles =(e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");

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
    // Survol d'un lien : le navigateur affiche son adresse en bas à gauche. On retire le href le
    // temps du survol (data-href le garde) et on le remet dès qu'il sert : appui (clic, clic
    // milieu, clic droit), focus clavier ou sortie du lien.
    const restore = (a: Element | null) => {
      const href = a?.getAttribute("data-href");
      if (!a || href === null) return;
      a.removeAttribute("data-href");
      // React a pu poser un nouveau href pendant le survol : il prime.
      if (!a.hasAttribute("href")) a.setAttribute("href", href!);
    };
    const linkOf = (t: EventTarget | null) => (t instanceof Element ? t.closest("a") : null);
    // Survol d'un bouton : pas d'infobulle. On retire les title du bouton et de son contenu ; un
    // bouton sans texte ni aria-label garde son nom pour les lecteurs d'écran via aria-label.
    const stripTitles = (t: EventTarget | null) => {
      const el = t instanceof Element ? t.closest(CONTROLS) : null;
      if (!el) return;
      for (const node of [el, ...el.querySelectorAll("[title]")]) {
        const title = node.getAttribute("title");
        if (title === null) continue;
        if (node === el && title && !el.hasAttribute("aria-label") && !el.textContent?.trim()) el.setAttribute("aria-label", title);
        node.removeAttribute("title");
      }
    };
    const onOver = (e: PointerEvent) => {
      stripTitles(e.target);
      const a = linkOf(e.target);
      const href = a?.getAttribute("href");
      // Un lien focalisé perdrait son focus sans href.
      if (e.pointerType !== "mouse" || !a || !href || a === document.activeElement) return;
      a.setAttribute("data-href", href);
      a.removeAttribute("href");
    };
    const onOut = (e: PointerEvent) => {
      const a = linkOf(e.target);
      if (a && !a.contains(e.relatedTarget as Node | null)) restore(a);
    };
    const onRestore = (e: Event) => restore(linkOf(e.target));
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("drop", onDrop);
    window.addEventListener("pointerover", onOver);
    window.addEventListener("pointerout", onOut);
    window.addEventListener("pointerdown", onRestore, true);
    window.addEventListener("focusin", onRestore, true);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("pointerover", onOver);
      window.removeEventListener("pointerout", onOut);
      window.removeEventListener("pointerdown", onRestore, true);
      window.removeEventListener("focusin", onRestore, true);
    };
  }, []);

  return null;
}
