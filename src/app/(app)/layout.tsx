import AppShell from "@/components/layout/AppShell";

/** Mise en page commune aux pages de travail : Résultats, Monter, Exporter (l'import se fait depuis l'accueil). */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
