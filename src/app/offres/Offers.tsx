"use client";

import { useEffect, useState } from "react";
import Logo from "@/components/Logo";
import SidebarFrame, { MenuButton } from "@/components/layout/SidebarFrame";
import { IconCheck, IconClose } from "@/components/ui/icons";
import { getSupabase } from "@/lib/auth/client";
import { useAuth } from "@/state/auth";
import { t } from "@/i18n";

/**
 * Page « Offres » : Gratuit et Premium, avec les chiffres de la table « plans » (Supabase).
 * Aucun paiement : Premium n'est pas encore en vente (attente de la structure juridique).
 */

interface PlanRow {
  id: string;
  name: string;
  monthly_minutes: number;
  max_video_minutes: number;
  moments_per_analysis: number;
  auto_framing: boolean;
  /** Absent tant que la migration du 10 novembre n'est pas appliquée. */
  karaoke?: boolean;
}

/**
 * Valeurs des offres connues au moment de la mise en ligne (table « plans ») : la page s'affiche
 * entière tout de suite, sans attendre la base, puis les chiffres de la base les remplacent
 * (identiques en temps normal : rien ne bouge à l'écran).
 */
const KNOWN_PLANS: PlanRow[] = [
  { id: "free", name: "Gratuit", monthly_minutes: 60, max_video_minutes: 30, moments_per_analysis: 3, auto_framing: false, karaoke: false },
  { id: "premium", name: "Premium", monthly_minutes: 600, max_video_minutes: 180, moments_per_analysis: 10, auto_framing: true, karaoke: true },
];

const hours = (minutes: number) => (minutes >= 60 && minutes % 60 === 0 ? t.offers.hours(minutes / 60) : t.offers.minutes(minutes));

export default function Offers() {
  const { status, offer, requireAccount } = useAuth();
  const [plans, setPlans] = useState<PlanRow[]>(KNOWN_PLANS);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) {
      setFailed(true);
      return;
    }
    supabase
      .from("plans")
      // « * » : la page fonctionne avant comme après l'ajout de la colonne karaoke.
      .select("*")
      .order("monthly_minutes")
      .then(({ data, error }) => {
        if (error || !data?.length) setFailed(true);
        else setPlans(data as PlanRow[]);
      });
  }, []);

  const header = (
    <header className="flex h-14 items-center gap-2 px-3 sm:px-5 lg:hidden">
      <MenuButton />
      <Logo small />
    </header>
  );

  const rows: { label: string; value: (p: PlanRow) => string | boolean }[] = [
    { label: t.offers.rows.minutes, value: (p) => t.offers.minutes(p.monthly_minutes) },
    { label: t.offers.rows.maxVideo, value: (p) => hours(p.max_video_minutes) },
    {
      label: t.offers.rows.moments,
      value: (p) => (p.moments_per_analysis === 1 ? "1" : t.offers.upTo(p.moments_per_analysis)),
    },
    { label: t.offers.rows.framing, value: (p) => p.auto_framing },
    { label: t.offers.rows.classic, value: () => true },
    { label: t.offers.rows.karaoke, value: (p) => p.karaoke ?? p.id === "premium" },
    { label: t.offers.rows.export, value: () => true },
    { label: t.offers.rows.history, value: () => true },
    { label: t.offers.rows.watermark, value: () => t.offers.none },
  ];

  return (
    <SidebarFrame header={header}>
      {/* Ordinateur et tablette : tout sur un écran (défilement seulement si l'écran est trop bas). */}
      <main className="flex flex-1 flex-col px-4 pb-10 pt-8 sm:h-[calc(100dvh-3.5rem)] sm:flex-none sm:overflow-y-auto sm:px-6 sm:py-[clamp(12px,3vh,40px)] lg:h-dvh">
        <div className="mx-auto my-auto w-full max-w-3xl">
          <h1 className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">{t.offers.title}</h1>

          {failed && (
            <p role="alert" className="mt-6 text-sm text-danger">
              {t.offers.unavailable}
            </p>
          )}

          <div className="mt-[clamp(14px,3vh,32px)] grid gap-4 sm:grid-cols-2">
            {plans.map((p) => {
              const premium = p.id === "premium";
              const current = offer?.plan === p.id;
              return (
                <section
                  key={p.id}
                  aria-labelledby={`plan-${p.id}`}
                  className={`rounded-2xl border bg-surface p-[clamp(14px,2.4vh,20px)] ${premium ? "border-accent/60" : "border-line"}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 id={`plan-${p.id}`} className="font-display text-xl font-bold tracking-tight">
                      {t.offers.planName(p.id, p.name)}
                    </h2>
                    {current && (
                      <span className="rounded-full bg-raised px-2.5 py-0.5 text-[11px] font-semibold text-muted">
                        {t.offers.yourPlan}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-sm text-muted">{premium ? t.offers.premiumSoon : t.offers.freePrice}</p>
                  <ul className="mt-[clamp(10px,2vh,20px)] space-y-[clamp(5px,1.2vh,12px)]">
                    {rows.map((r) => {
                      const v = r.value(p);
                      return (
                        <li key={r.label} className="flex items-start justify-between gap-3 text-[13px]">
                          <span className="text-muted">{r.label}</span>
                          {typeof v === "boolean" ? (
                            <span className="mt-0.5 shrink-0">
                              {v ? (
                                <IconCheck className="h-4 w-4 text-success" />
                              ) : (
                                <IconClose className="h-3.5 w-3.5 text-subtle" />
                              )}
                              <span className="sr-only">{v ? t.common.included : t.common.notIncluded}</span>
                            </span>
                          ) : (
                            <span className="shrink-0 text-right font-medium text-fg">{v}</span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  {!premium && status === "signed-out" && (
                    <button
                      type="button"
                      onClick={() => requireAccount()}
                      className="mt-[clamp(12px,2.4vh,24px)] h-10 w-full rounded-full bg-fg text-sm font-semibold text-canvas transition-opacity hover:opacity-90"
                    >
                      {t.offers.createFree}
                    </button>
                  )}
                  {premium && status === "signed-in" && !current && (
                    // Bouton visible mais inactif : Premium n'est pas encore en vente.
                    <button
                      type="button"
                      disabled
                      title={t.offers.upgradeText}
                      className="mt-[clamp(12px,2.4vh,24px)] h-10 w-full rounded-full border border-accent/40 text-sm font-semibold text-accent/80 disabled:cursor-not-allowed"
                    >
                      {t.offers.upgradeTitle} · {t.common.soon}
                    </button>
                  )}
                </section>
              );
            })}
          </div>

          <p className="mt-[clamp(12px,2.6vh,32px)] text-[13px] text-subtle">
            {t.offers.footnote}
          </p>
        </div>
      </main>
    </SidebarFrame>
  );
}
