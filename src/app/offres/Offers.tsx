"use client";

import { useEffect, useState } from "react";
import Logo from "@/components/Logo";
import SidebarFrame, { MenuButton } from "@/components/layout/SidebarFrame";
import { IconCheck, IconClose } from "@/components/ui/icons";
import { getSupabase } from "@/lib/auth/client";
import { usedMinutes } from "@/lib/offer";
import { useAuth } from "@/state/auth";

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
}

const hours = (minutes: number) => (minutes >= 60 && minutes % 60 === 0 ? `${minutes / 60} h` : `${minutes} min`);

export default function Offers() {
  const { status, offer, requireAccount } = useAuth();
  const [plans, setPlans] = useState<PlanRow[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) {
      setFailed(true);
      return;
    }
    supabase
      .from("plans")
      .select("id, name, monthly_minutes, max_video_minutes, moments_per_analysis, auto_framing")
      .order("monthly_minutes")
      .then(({ data, error }) => {
        if (error || !data) setFailed(true);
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
    { label: "Minutes d'IA par mois", value: (p) => `${p.monthly_minutes} min` },
    { label: "Durée maximale d'une vidéo pour l'IA", value: (p) => hours(p.max_video_minutes) },
    {
      label: "Moments forts proposés par analyse",
      value: (p) => (p.moments_per_analysis === 1 ? "1 (le meilleur)" : `jusqu'à ${p.moments_per_analysis}`),
    },
    { label: "Cadrage automatique sur les visages", value: (p) => p.auto_framing },
    { label: "Sous-titres automatiques (classique et karaoké)", value: () => true },
    { label: "Export jusqu'en 1080p, sans limite", value: () => true },
    { label: "Historique des projets", value: () => true },
    { label: "Filigrane", value: () => "aucun" },
  ];

  return (
    <SidebarFrame header={header}>
      <main className="flex-1 px-4 pb-20 pt-10 sm:px-6 md:pt-16">
        <div className="mx-auto max-w-3xl">
          <h1 className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">Offres</h1>
          <p className="mt-2 max-w-xl text-[15px] leading-relaxed text-muted">
            1 crédit = 1 minute de son transcrite par l&apos;IA. Les crédits reviennent le 1er de chaque mois.
            L&apos;analyse des moments forts et l&apos;export ne consomment pas de crédit.
          </p>

          {status === "signed-in" && offer && (
            <p className="mt-5 inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3.5 py-1.5 text-[13px]">
              Votre offre : <strong className="font-semibold">{offer.planName}</strong>
              <span className="text-subtle">
                · {Math.min(usedMinutes(offer), offer.monthlyMinutes)} / {offer.monthlyMinutes} min utilisées ce mois-ci
              </span>
            </p>
          )}

          {failed && (
            <p role="alert" className="mt-6 text-sm text-danger">
              Impossible de charger les offres. Vérifiez votre connexion Internet, puis rechargez la page.
            </p>
          )}

          {plans && (
            <div className="mt-8 grid gap-4 sm:grid-cols-2">
              {plans.map((p) => {
                const premium = p.id === "premium";
                const current = offer?.plan === p.id;
                return (
                  <section
                    key={p.id}
                    aria-labelledby={`plan-${p.id}`}
                    className={`rounded-2xl border bg-surface p-5 ${premium ? "border-accent/60" : "border-line"}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h2 id={`plan-${p.id}`} className="font-display text-xl font-bold tracking-tight">
                        {p.name}
                      </h2>
                      {current && (
                        <span className="rounded-full bg-raised px-2.5 py-0.5 text-[11px] font-semibold text-muted">
                          Votre offre
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-sm text-muted">{premium ? "Bientôt disponible" : "0 €, sans carte bancaire"}</p>
                    <ul className="mt-5 space-y-3">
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
                                <span className="sr-only">{v ? "inclus" : "non inclus"}</span>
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
                        onClick={() => requireAccount("Créez votre compte gratuit : un lien vous est envoyé par e-mail.")}
                        className="mt-6 h-10 w-full rounded-full bg-fg text-sm font-semibold text-canvas transition-opacity hover:opacity-90"
                      >
                        Créer un compte gratuit
                      </button>
                    )}
                    {premium && (
                      <p className="mt-6 rounded-xl border border-dashed border-line px-3 py-2.5 text-xs leading-relaxed text-subtle">
                        Premium n&apos;est pas encore en vente : le paiement ouvrira plus tard.
                      </p>
                    )}
                  </section>
                );
              })}
            </div>
          )}

          <p className="mt-8 text-[13px] text-subtle">
            Sans compte : montage et 1 export, sans IA ni historique des projets.
          </p>
        </div>
      </main>
    </SidebarFrame>
  );
}
