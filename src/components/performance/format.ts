/** Affichage des chiffres de la page Performances, dans la langue choisie. */
import { t, uiLocale } from "@/i18n";
import type { MetricId } from "@/lib/performance";

/** 12 400 → « 12 400 » ; 1 250 000 → « 1,3 M » (format compact au-delà de 100 000). */
export function formatCount(v: number): string {
  return new Intl.NumberFormat(uiLocale(), v >= 100_000 ? { notation: "compact", maximumFractionDigits: 1 } : {}).format(v);
}

export function formatPercent(fraction: number, digits = 1): string {
  return new Intl.NumberFormat(uiLocale(), { style: "percent", maximumFractionDigits: digits }).format(fraction);
}

/** Valeur d'un indicateur, comme elle s'affiche dans le tableau. */
export function formatMetric(metric: MetricId, v: number): string {
  switch (metric) {
    case "views":
      return formatCount(v);
    case "engagement":
      return formatPercent(v, 1);
    case "watch":
      return formatPercent(v, 0);
    case "retention":
    case "completion":
      return formatPercent(v / 100, 1);
  }
}

/** Corrélation (−1 à 1) : « +0,42 ». */
export function formatRho(r: number): string {
  const s = Math.abs(r).toFixed(2).replace(".", t.units.decimal);
  return `${r >= 0 ? "+" : "−"}${s}`;
}

/** « ×2,3 » : valeur rapportée à la médiane du créateur. */
export function formatRatio(r: number): string {
  return `×${(r >= 10 ? Math.round(r).toString() : r.toFixed(1)).replace(".", t.units.decimal)}`;
}
