/**
 * Parcours de l'application, affiché dans l'en-tête sous forme d'étapes.
 * Réorganiser, renommer ou ajouter une étape se fait ici.
 */

export type StepKey = "import" | "edit" | "export";

export interface AppStep {
  key: StepKey;
  href: string;
  label: string;
}

export const APP_STEPS: AppStep[] = [
  { key: "import", href: "/nouveau", label: "Importer" },
  { key: "edit", href: "/studio", label: "Monter" },
  { key: "export", href: "/clips", label: "Exporter" },
];
