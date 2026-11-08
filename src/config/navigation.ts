/**
 * Parcours de l'application, affiché dans l'en-tête sous forme d'étapes.
 * L'import se fait depuis la page d'accueil (barre d'import).
 * Réorganiser, renommer ou ajouter une étape se fait ici.
 */

export type StepKey = "edit" | "export";

export interface AppStep {
  key: StepKey;
  href: string;
  label: string;
}

export const APP_STEPS: AppStep[] = [
  { key: "edit", href: "/studio", label: "Monter" },
  { key: "export", href: "/clips", label: "Exporter" },
];
