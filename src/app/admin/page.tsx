import type { Metadata } from "next";
import CreatorAdmin from "@/components/admin/CreatorAdmin";

export const metadata: Metadata = { title: "Administration", robots: { index: false, follow: false } };

/**
 * Administration (comptes inscrits dans program_admins seulement). La page est publique comme
 * tout le site statique, mais elle n'affiche et ne modifie rien sans droits : chaque donnée et
 * chaque action passent par des fonctions de la base qui vérifient l'administrateur.
 */
export default function AdminPage() {
  return <CreatorAdmin />;
}
