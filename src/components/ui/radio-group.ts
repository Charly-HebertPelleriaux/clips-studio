import type { KeyboardEvent } from "react";

/**
 * Groupes d'options (role="radiogroup") : comportement clavier standard (audit du 15/11/2026).
 * Avant, les flèches ne faisaient rien dans ces groupes (format, durée de l'accroche, cadrage
 * d'un plan, couleur du karaoké, thème) et chaque option était un arrêt de Tab.
 *
 * - Flèches (et Début / Fin) : option suivante ou précédente, choisie aussitôt (en boucle) ;
 *   les options désactivées sont sautées.
 * - Tab : un seul arrêt par groupe, sur l'option choisie (`radioTabIndex`).
 *
 *   <div role="radiogroup" onKeyDown={onRadioGroupKeyDown}> … <button role="radio" tabIndex={radioTabIndex(…)}>
 */
const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

export function onRadioGroupKeyDown(e: KeyboardEvent<HTMLElement>): void {
  const target = e.target as HTMLElement;
  if (e.altKey || e.ctrlKey || e.metaKey || target.getAttribute("role") !== "radio") return;
  const step = STEP[e.key];
  if (step === undefined && e.key !== "Home" && e.key !== "End") return;
  const group = e.currentTarget;
  const radios = Array.from(group.querySelectorAll<HTMLElement>('[role="radio"]')).filter(
    (el) => el.closest('[role="radiogroup"]') === group && !(el as HTMLButtonElement).disabled && el.getAttribute("aria-disabled") !== "true",
  );
  if (radios.length === 0) return;
  // Géré ici : ni défilement de la page, ni déplacement de la lecture.
  e.preventDefault();
  const i = radios.indexOf(target);
  const next =
    e.key === "Home" ? 0 : e.key === "End" ? radios.length - 1 : (Math.max(i, 0) + step + radios.length) % radios.length;
  const el = radios[next];
  if (!el || el === target) return;
  el.focus();
  el.click();
}

/** Un seul arrêt de Tab par groupe : l'option choisie, sinon la première. */
export function radioTabIndex(selected: boolean, index: number, anySelected: boolean): 0 | -1 {
  return selected || (!anySelected && index === 0) ? 0 : -1;
}
