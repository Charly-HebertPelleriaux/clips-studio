import type { Metadata } from "next";
import Transparency from "@/components/transparency/Transparency";

export const metadata: Metadata = { title: "Transparence" };

/** Fonctionnement réel du service, IA, données et limites (menu du compte › Transparence). */
export default function TransparencePage() {
  return <Transparency />;
}
