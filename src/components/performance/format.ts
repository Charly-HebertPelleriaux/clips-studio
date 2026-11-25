/** Affichage des chiffres de la page Performances, dans la langue choisie. */
import { t, uiLocale } from "@/i18n";

/** 12 400 → « 12 400 » ; 1 250 000 → « 1,3 M » (format compact au-delà de 100 000). */
export function formatCount(v: number): string {
  return new Intl.NumberFormat(uiLocale(), v >= 100_000 ? { notation: "compact", maximumFractionDigits: 1 } : {}).format(v);
}

/** « ×2,3 » : valeur rapportée à la médiane du créateur. */
export function formatRatio(r: number): string {
  return `×${(r >= 10 ? Math.round(r).toString() : r.toFixed(1)).replace(".", t.units.decimal)}`;
}
