import type { Metadata } from "next";
import Settings from "./Settings";

export const metadata: Metadata = { title: "Paramètres" };

export default function ParametresPage() {
  return <Settings />;
}
