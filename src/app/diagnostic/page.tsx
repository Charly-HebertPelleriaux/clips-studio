import type { Metadata } from "next";
import Diagnostic from "./Diagnostic";

export const metadata: Metadata = { title: "Diagnostic du navigateur" };

/** Page d'aide (non liée dans le menu) : ce que ce navigateur sait encoder. */
export default function DiagnosticPage() {
  return <Diagnostic />;
}
