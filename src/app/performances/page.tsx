import type { Metadata } from "next";
import Performances from "@/components/performance/Performances";

export const metadata: Metadata = { title: "Performances" };

/** Performances réelles des clips publiés (comptes seulement : la page invite à se connecter sinon). */
export default function PerformancesPage() {
  return <Performances />;
}
