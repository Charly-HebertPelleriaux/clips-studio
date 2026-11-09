"use client";

import Link from "next/link";
import { usedMinutes } from "@/lib/offer";
import { useAuth } from "@/state/auth";

/** Crédits d'IA du mois : « 12 / 60 min », avec une jauge. Rien sans compte. */
export default function CreditMeter({ onNavigate }: { onNavigate?: () => void }) {
  const { offer } = useAuth();
  if (!offer) return null;
  const used = Math.min(usedMinutes(offer), offer.monthlyMinutes);
  const ratio = offer.monthlyMinutes > 0 ? used / offer.monthlyMinutes : 1;
  const tone = ratio >= 1 ? "bg-danger" : ratio >= 0.8 ? "bg-warning" : "bg-accent";
  const reset = new Date(offer.resetsAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
  return (
    <Link
      href="/offres"
      onClick={onNavigate}
      className="mx-3 mb-2 block rounded-xl border border-line px-3 py-2.5 transition-colors hover:bg-raised"
      title={`Crédits remis à zéro le ${reset}`}
    >
      <span className="flex items-baseline justify-between gap-2 text-[12px]">
        <span className="font-semibold text-fg">Offre {offer.planName}</span>
        <span className="tabular-nums text-muted">
          {used} / {offer.monthlyMinutes} min d&apos;IA
        </span>
      </span>
      <span className="mt-2 block h-1 overflow-hidden rounded-full bg-raised">
        <span className={`block h-full rounded-full ${tone}`} style={{ width: `${Math.max(2, ratio * 100)}%` }} />
      </span>
      <span className="mt-1.5 block text-[11px] text-subtle">Remis à zéro le {reset}</span>
    </Link>
  );
}
