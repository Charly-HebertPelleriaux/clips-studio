import Link from "next/link";

/**
 * Lien discret « Voir les offres », placé à côté d'une mention d'offre (Premium, crédits, limite).
 * Un seul style partout : texte souligné finement, qui se renforce au survol.
 */
export default function OffersLink({ className = "" }: { className?: string }) {
  return (
    <Link
      href="/offres"
      className={`whitespace-nowrap font-medium text-fg underline decoration-line-strong underline-offset-2 transition-colors hover:decoration-fg ${className}`}
    >
      Voir les offres
    </Link>
  );
}
