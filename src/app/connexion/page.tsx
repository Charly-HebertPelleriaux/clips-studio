import type { Metadata } from "next";
import LoginReturn from "./LoginReturn";

export const metadata: Metadata = { title: "Connexion", robots: { index: false } };

/** Page où mène le lien reçu par e-mail. */
export default function ConnexionPage() {
  return <LoginReturn />;
}
