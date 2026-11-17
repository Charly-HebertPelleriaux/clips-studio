"use client";

/**
 * Option « B-Roll automatiques », juste sous le cadre de saisie de l'accueil : discrète, centrée,
 * DÉSACTIVÉE par défaut (préférence `brollAuto`, aussi dans Paramètres › Montage). Offres Pro et
 * Ultra : sans compte ou en Gratuit, l'interrupteur est grisé, avec un lien vers les offres.
 * La recommandation reste visible : elle aide à décider avant d'importer.
 */
import Link from "next/link";
import Switch from "@/components/ui/Switch";
import { section } from "@/i18n";
import { brollAllowed } from "@/lib/offer";
import { useAuth } from "@/state/auth";
import { usePreferences } from "@/state/preferences";

const tx = section("composer");

export default function BrollToggle() {
  const { offer } = useAuth();
  const { preferences, setPreference } = usePreferences();
  const allowed = brollAllowed(offer);

  return (
    <div className="mt-3 flex flex-col items-center gap-1 text-center">
      <span className="inline-flex items-center gap-2.5">
        <Switch
          label={tx.broll}
          checked={allowed && preferences.brollAuto}
          disabled={!allowed}
          onChange={(on) => setPreference("brollAuto", on)}
        />
        <span className={`text-[13px] font-semibold ${allowed ? "text-fg" : "text-muted"}`}>{tx.broll}</span>
        {!allowed && (
          <Link
            href="/offres"
            title={tx.brollLockedTitle}
            className="rounded-full border border-line-strong px-2 py-0.5 text-[11px] font-semibold text-muted transition-colors hover:border-fg/30 hover:text-fg"
          >
            {tx.brollLocked}
          </Link>
        )}
      </span>
      <p className="text-[12px] leading-snug text-subtle">
        <span className="font-semibold uppercase tracking-wide text-warning">{tx.brollRecommendationLabel}</span>{" "}
        {tx.brollRecommendation}
      </p>
    </div>
  );
}
