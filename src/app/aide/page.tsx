import type { Metadata } from "next";
import Help from "./Help";

export const metadata: Metadata = { title: "Aide" };

/** Manuel d'utilisation (menu du profil › Aide). */
export default function AidePage() {
  return <Help />;
}
