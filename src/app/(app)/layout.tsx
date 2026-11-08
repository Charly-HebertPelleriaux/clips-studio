import AppShell from "@/components/layout/AppShell";

/** Mise en page commune aux pages de travail : Importer, Monter, Exporter. */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
