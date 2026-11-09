import type { Metadata } from "next";
import ResultsBoard from "@/components/results/ResultsBoard";
import { PRODUCT } from "@/config/product";

export const metadata: Metadata = {
  title: `Clips détectés — ${PRODUCT.name}`,
};

/** Résultats de l'analyse : ouverte à tous (montage et export demandent un compte). */
export default function ResultsPage() {
  return <ResultsBoard />;
}
