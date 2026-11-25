import type { Metadata } from "next";
import ResultsBoard from "@/components/results/ResultsBoard";

export const metadata: Metadata = { title: "Clips détectés" };

/** Résultats de l'analyse : ouverte à tous (montage et export demandent un compte). */
export default function ResultsPage() {
  return <ResultsBoard />;
}
