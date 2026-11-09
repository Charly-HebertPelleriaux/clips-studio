/**
 * Parcours de l'application, affiché dans l'en-tête sous forme d'étapes :
 * Résultats (ouverte à tous) › Monter › Exporter (comptes). L'import se fait depuis l'accueil.
 * Réorganiser, renommer ou ajouter une étape se fait ici ; les verrous sont dans lib/journey.ts.
 */
import type { StepKey } from "@/lib/journey";

export type { StepKey };

export interface AppStep {
  key: StepKey;
  href: string;
  label: string;
}

export const APP_STEPS: AppStep[] = [
  { key: "results", href: "/resultats", label: "Résultats" },
  { key: "edit", href: "/studio", label: "Monter" },
  { key: "export", href: "/clips", label: "Exporter" },
];
