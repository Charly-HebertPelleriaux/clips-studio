import type { Metadata } from "next";
import Settings from "./Settings";

export const metadata: Metadata = { title: "Paramètres", robots: { index: false } };

export default function ParametresPage() {
  return <Settings />;
}
