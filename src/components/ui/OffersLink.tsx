"use client";

import Link from "next/link";
import { t } from "@/i18n";

/**
 * Lien discret « Voir les offres », placé à côté d'une mention d'offre (minutes d'IA, vidéos du mois, limite).
 * Un seul style partout : texte souligné finement, qui se renforce au survol.
 */
export default function OffersLink({ className = "" }: { className?: string }) {
  return (
    <Link
      href="/offres"
      className={`whitespace-nowrap font-medium text-fg underline decoration-line-strong underline-offset-2 transition-colors hover:decoration-fg ${className}`}
    >
      {t.common.seeOffers}
    </Link>
  );
}
