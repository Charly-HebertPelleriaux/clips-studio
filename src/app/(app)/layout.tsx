import type { Metadata } from "next";
import AppShell from "@/components/layout/AppShell";

/** Écrans de travail, vides sans vidéo ouverte : rien à montrer aux moteurs de recherche. */
export const metadata: Metadata = { robots: { index: false } };

/** Mise en page commune aux pages de travail : Résultats, Monter, Exporter (l'import se fait depuis l'accueil). */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
