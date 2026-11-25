import type { Metadata } from "next";
import ProfilePage from "@/components/profile/Profile";

export const metadata: Metadata = { title: "Profil", robots: { index: false } };

/** Espace personnel : identité, statistiques, distinctions, compte (menu du compte › Profil). */
export default function ProfilRoute() {
  return <ProfilePage />;
}
