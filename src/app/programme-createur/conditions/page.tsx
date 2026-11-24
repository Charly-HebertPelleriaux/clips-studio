import type { Metadata } from "next";
import CreatorTerms from "@/components/creator/CreatorTerms";

export const metadata: Metadata = { title: "Conditions du programme créateur" };

/** Conditions du programme créateur (lien depuis Paramètres › Programme créateur). */
export default function CreatorTermsPage() {
  return <CreatorTerms />;
}
