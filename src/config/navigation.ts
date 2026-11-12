/**
 * Parcours de l'application, affiché dans l'en-tête sous forme d'étapes :
 * Résultats (ouverte à tous) › Monter (comptes : le clip choisi, exporté depuis le studio).
 * L'import se fait depuis l'accueil.
 * Réorganiser ou ajouter une étape se fait ici (nom affiché : t.nav, dans i18n/) ; les verrous
 * sont dans lib/journey.ts.
 */
import { t } from "@/i18n";
import type { StepKey } from "@/lib/journey";

export type { StepKey };

export interface AppStep {
  key: StepKey;
  href: string;
  /** Nom affiché, dans la langue choisie. */
  readonly label: string;
}

export const APP_STEPS: AppStep[] = [
  {
    key: "results",
    href: "/resultats",
    get label() {
      return t.nav.results;
    },
  },
  {
    key: "edit",
    href: "/studio",
    get label() {
      return t.nav.edit;
    },
  },
];
