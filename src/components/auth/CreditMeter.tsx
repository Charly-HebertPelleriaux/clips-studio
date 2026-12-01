"use client";

import Link from "next/link";
import { formatMinutes, usedMinutes } from "@/lib/offer";
import { useAuth } from "@/state/auth";
import { t, uiLocale } from "@/i18n";

/** Minutes d'IA du mois (« 12 min / 3 h 30 », avec une jauge), vidéos analysées et recherches IA. Rien sans compte. */
export default function CreditMeter({ onNavigate }: { onNavigate?: () => void }) {
  const { offer } = useAuth();
  if (!offer) return null;
  const used = Math.min(usedMinutes(offer), offer.monthlyMinutes);
  const ratio = offer.monthlyMinutes > 0 ? used / offer.monthlyMinutes : 1;
  const tone = ratio >= 1 ? "bg-danger" : ratio >= 0.8 ? "bg-warning" : "bg-accent";
  const reset = new Date(offer.resetsAt).toLocaleDateString(uiLocale(), { day: "numeric", month: "long" });
  return (
    <Link
      href="/offres"
      onClick={onNavigate}
      className="mx-3 mb-2 block rounded-field border border-line px-3 py-2.5 transition-colors hover:bg-raised"
      title={t.credits.resets(reset)}
    >
      <span className="flex items-baseline justify-between gap-2 text-caption">
        <span className="font-semibold text-fg">{t.credits.label}</span>
        <span className="tabular-nums text-muted">
          {t.credits.usage(formatMinutes(used), formatMinutes(offer.monthlyMinutes))}
        </span>
      </span>
      <span className="mt-2 block h-1 overflow-hidden rounded-full bg-raised">
        <span className={`block h-full rounded-full ${tone}`} style={{ width: `${Math.max(2, ratio * 100)}%` }} />
      </span>
      {(offer.analysesPerMonth > 0 || offer.aiSearchesPerMonth > 0) && (
        <span className="mt-1.5 flex justify-end gap-x-2 text-micro tabular-nums text-subtle">
          {offer.analysesPerMonth > 0 && (
            <span>{t.credits.videos(Math.min(offer.analysesUsed, offer.analysesPerMonth), offer.analysesPerMonth)}</span>
          )}
          {offer.aiSearchesPerMonth > 0 && (
            <span>{t.credits.searches(Math.min(offer.aiSearchesUsed, offer.aiSearchesPerMonth), offer.aiSearchesPerMonth)}</span>
          )}
        </span>
      )}
    </Link>
  );
}
