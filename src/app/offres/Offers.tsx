"use client";

import Link from "next/link";
import { Fragment, useEffect, useState } from "react";
import CheckoutDialog from "@/components/billing/CheckoutDialog";
import Logo from "@/components/Logo";
import SidebarFrame, { MenuButton } from "@/components/layout/SidebarFrame";
import { button } from "@/components/ui/button";
import { IconCheck, IconClose, IconSpinner } from "@/components/ui/icons";
import Segmented from "@/components/ui/Segmented";
import { getSupabase } from "@/lib/auth/client";
import { billingEnabled, rememberCode, rememberedCode } from "@/lib/creator-program";
import { formatMinutes, KNOWN_PLANS, PLAN_ORDER, planFromRow, type PlanInfo } from "@/lib/offer";
import { useAuth } from "@/state/auth";
import { usePresence } from "@/state/usePresence";
import { t, uiLocale } from "@/i18n";

/**
 * Page « Offres » : Gratuit, Pro et Ultra, avec les chiffres de la table « plans » (Supabase).
 * Ces chiffres sont ceux que le serveur applique (minutes et vidéos réservées avant chaque appel à
 * l'IA, modèles choisis selon l'offre) : la page ne fait que les présenter.
 * Paiement (24/11/2026) : seulement si NEXT_PUBLIC_BILLING_ENABLED vaut « true » (sinon Pro et
 * Ultra restent « Bientôt disponibles »). Le bouton ouvre la fenêtre de paiement (code créateur
 * facultatif) ; le retour de Stripe arrive ici avec ?paiement=ok ou ?paiement=annule. Un lien de
 * créateur (?code=…) préremplit le code. L'offre n'est activée qu'à la réception du paiement par
 * le serveur (fonction stripe-webhook).
 */

type Billing = "monthly" | "yearly";
type Cell = string | boolean;

/** Montant en euros, sans décimales s'il est rond (« 12 », « 24,17 »). */
function euros(cents: number): string {
  const round = cents % 100 === 0;
  return new Intl.NumberFormat(uiLocale(), {
    minimumFractionDigits: round ? 0 : 2,
    maximumFractionDigits: round ? 0 : 2,
  }).format(cents / 100);
}

/** Les trois offres dans l'ordre, ou null si la base n'a pas encore les trois. */
function fromDatabase(rows: Record<string, unknown>[]): PlanInfo[] | null {
  const plans = PLAN_ORDER.map((id) => rows.find((r) => r.id === id)).filter(Boolean) as Record<string, unknown>[];
  return plans.length === PLAN_ORDER.length ? plans.map(planFromRow) : null;
}

export default function Offers() {
  const { status, offer, requireAccount, refreshOffer } = useAuth();
  const [checkout, setCheckout] = useState<PlanInfo | null>(null);
  const presence = usePresence(checkout !== null);
  const [shown, setShown] = useState<PlanInfo | null>(null);
  /** Retour de la page de paiement Stripe. */
  const [payment, setPayment] = useState<"waiting" | "done" | "cancelled" | null>(null);

  // Garde la fenêtre affichée pendant son animation de fermeture.
  useEffect(() => {
    if (checkout) setShown(checkout);
  }, [checkout]);

  // Adresse : code d'un créateur (?code=…) et retour du paiement (?paiement=…), puis adresse nettoyée.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.has("code")) rememberCode(params.get("code"));
    const back = params.get("paiement");
    if (back === "ok") setPayment("waiting");
    else if (back === "annule") setPayment("cancelled");
    if (params.has("code") || back) history.replaceState(history.state, "", window.location.pathname);
  }, []);

  // Paiement reçu : l'offre est activée par le serveur dès que Stripe confirme (quelques secondes).
  const signedIn = status === "signed-in";
  useEffect(() => {
    if (payment !== "waiting" || !signedIn) return;
    let tries = 0;
    const timer = setInterval(async () => {
      tries += 1;
      const next = await refreshOffer();
      if ((next && next.plan !== "free") || tries >= 15) {
        clearInterval(timer);
        if (next && next.plan !== "free") setPayment("done");
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [payment, signedIn, refreshOffer]);

  const choose = (p: PlanInfo) => {
    if (status !== "signed-in") return requireAccount();
    setCheckout(p);
  };
  const [plans, setPlans] = useState<PlanInfo[]>(() => [...KNOWN_PLANS]);
  const [failed, setFailed] = useState(false);
  const [billing, setBilling] = useState<Billing>("monthly");

  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) {
      setFailed(true);
      return;
    }
    supabase
      .from("plans")
      .select("*")
      .then(({ data, error }: { data: Record<string, unknown>[] | null; error: unknown }) => {
        // Base injoignable : message. Base pas encore passée aux trois offres (migration du 15/11
        // non appliquée) : valeurs connues, sans message (ce n'est pas un problème de connexion).
        if (error || !data) return setFailed(true);
        const fresh = fromDatabase(data);
        if (fresh) setPlans(fresh);
        else console.warn("Table plans : migration 20261115120000 pas encore appliquée, valeurs connues affichées.");
      });
  }, []);

  const header = (
    <header className="flex h-14 items-center gap-2 px-3 sm:px-5 lg:hidden">
      <MenuButton />
      <Logo small />
    </header>
  );

  const name = (p: PlanInfo) => t.offers.planName(p.id, p.name);
  const quality = (p: PlanInfo) => (p.aiEnhance ? t.offers.values.sharpenAi : t.offers.values.sharpen);
  // Pas de colonne dans « plans » : mêmes règles que lib/offer.ts › brollAllowed et le programme créateur (Ultra).
  const broll = (p: PlanInfo) => p.id !== "free";
  const creator = (p: PlanInfo) => p.id === "ultra";

  const groups: { title: string; rows: { key: keyof typeof t.offers.rows; value: (p: PlanInfo) => Cell }[] }[] = [
    {
      title: t.offers.groups.usage,
      rows: [
        { key: "minutes", value: (p) => formatMinutes(p.monthlyMinutes) },
        { key: "videos", value: (p) => String(p.analysesPerMonth) },
        { key: "searches", value: (p) => String(p.aiSearchesPerMonth) },
        { key: "maxVideo", value: (p) => formatMinutes(p.maxVideoMinutes) },
        { key: "clips", value: (p) => t.offers.upTo(p.momentsPerAnalysis) },
      ],
    },
    {
      title: t.offers.groups.ai,
      rows: [
        { key: "moments", value: () => true },
        { key: "transcription", value: (p) => (p.hqTranscription ? t.offers.values.hq : t.offers.values.standard) },
        { key: "analysis", value: (p) => (p.deepAnalysis ? t.offers.values.deep : t.offers.values.standard) },
        { key: "visual", value: (p) => (p.visualAnalysesPerMonth > 0 ? t.offers.values.perMonth(p.visualAnalysesPerMonth) : false) },
        { key: "broll", value: broll },
      ],
    },
    {
      title: t.offers.groups.edit,
      rows: [
        { key: "montage", value: () => true },
        { key: "subtitles", value: (p) => p.karaoke },
        { key: "voice", value: () => true },
        { key: "brand", value: () => true },
        { key: "quality", value: quality },
        { key: "export", value: () => true },
      ],
    },
    {
      title: t.offers.groups.account,
      rows: [
        { key: "history", value: () => true },
        { key: "creator", value: creator },
      ],
    },
  ];

  /** Points forts d'une carte : tout pour Gratuit, puis seulement ce qui change d'une offre à l'autre. */
  const highlights = (p: PlanInfo, previous: PlanInfo | undefined): string[] => {
    const h = t.offers.highlights;
    const list = [h.minutes(formatMinutes(p.monthlyMinutes)), h.videos(p.analysesPerMonth)];
    if (!previous || p.maxVideoMinutes !== previous.maxVideoMinutes) list.push(h.maxVideo(formatMinutes(p.maxVideoMinutes)));
    if (!previous || p.momentsPerAnalysis !== previous.momentsPerAnalysis) list.push(h.clips(p.momentsPerAnalysis));
    if (!previous || p.aiSearchesPerMonth !== previous.aiSearchesPerMonth) list.push(h.searches(p.aiSearchesPerMonth));
    if (!previous) list.push(h.animated, h.brand, h.sharpen);
    if (p.aiEnhance && !previous?.aiEnhance) list.push(h.aiEnhance);
    if (p.hqTranscription && !previous?.hqTranscription) list.push(h.hq);
    if (p.deepAnalysis && !previous?.deepAnalysis) list.push(h.deep);
    if (p.visualAnalysesPerMonth > 0 && !previous?.visualAnalysesPerMonth) list.push(h.visual);
    if (broll(p) && !(previous && broll(previous))) list.push(h.broll);
    if (creator(p) && !(previous && creator(previous))) list.push(h.creator);
    return list;
  };

  const cell = (v: Cell) =>
    typeof v === "boolean" ? (
      <>
        {v ? <IconCheck className="mx-auto h-4 w-4 text-success" /> : <IconClose className="mx-auto h-3.5 w-3.5 text-subtle" />}
        <span className="sr-only">{v ? t.common.included : t.common.notIncluded}</span>
      </>
    ) : (
      <span className="font-medium text-fg">{v}</span>
    );

  return (
    <SidebarFrame header={header}>
      {/* relative : les textes réservés aux lecteurs d'écran (sr-only, en position absolue) restent dans
          la zone qui défile ; sans cela, ils agrandissaient la page et une 2e barre de défilement apparaissait. */}
      <main className="relative flex flex-1 flex-col px-4 pb-14 pt-6 sm:h-[calc(100dvh-3.5rem)] sm:flex-none sm:overflow-y-auto sm:px-6 sm:pt-10 lg:h-dvh">
        <div className="mx-auto w-full max-w-5xl">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
            <div className="max-w-xl">
              <h1 className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">{t.offers.title}</h1>
            </div>
            <div className="flex items-center gap-3">
              <div className="w-56">
                <Segmented<Billing>
                  label={t.offers.billing}
                  options={[
                    { value: "monthly", label: t.offers.monthly },
                    { value: "yearly", label: t.offers.yearly },
                  ]}
                  value={billing}
                  onChange={setBilling}
                />
              </div>
              <span className="rounded-full bg-success/12 px-2.5 py-1 text-[12px] font-semibold text-success">
                {t.offers.yearlySave}
              </span>
            </div>
          </div>

          {payment && (
            <p role="status" className={`mt-6 flex items-center gap-2 text-sm ${payment === "cancelled" ? "text-muted" : "text-success"}`}>
              {payment === "waiting" ? <IconSpinner className="h-4 w-4" /> : payment === "done" ? <IconCheck className="h-4 w-4" /> : null}
              {payment === "waiting"
                ? t.checkout.success
                : payment === "done"
                  ? t.checkout.successDone(offer ? t.offers.planName(offer.plan, offer.planName) : "")
                  : t.checkout.cancelled}
            </p>
          )}

          {failed && (
            <p role="alert" className="mt-6 text-sm text-danger">
              {t.offers.unavailable}
            </p>
          )}

          <div className="mt-8 grid gap-4 lg:grid-cols-3">
            {plans.map((p, i) => {
              const isPro = p.id === "pro";
              const isUltra = p.id === "ultra";
              const current = offer?.plan === p.id;
              const free = p.priceMonthCents === 0;
              const monthly = billing === "yearly" ? Math.round(p.priceYearCents / 12) : p.priceMonthCents;
              const previous = i > 0 ? plans[i - 1] : undefined;
              return (
                <section
                  key={p.id}
                  aria-labelledby={`plan-${p.id}`}
                  className={`relative flex flex-col rounded-2xl border p-5 sm:p-6 ${
                    isPro
                      ? "border-accent/70 bg-surface ring-1 ring-accent/20"
                      : isUltra
                        ? "border-fg/25 bg-linear-to-b from-raised/80 to-surface"
                        : "border-line bg-surface"
                  }`}
                >
                  <div className="flex min-h-7 items-center justify-between gap-2">
                    <h2 id={`plan-${p.id}`} className="font-display text-xl font-bold tracking-tight">
                      {name(p)}
                    </h2>
                    {current ? (
                      <span className="rounded-full bg-raised px-2.5 py-0.5 text-[11px] font-semibold text-muted">
                        {t.offers.yourPlan}
                      </span>
                    ) : isPro ? (
                      <span className="rounded-full bg-accent px-2.5 py-0.5 text-[11px] font-semibold text-on-accent">
                        {t.offers.recommended}
                      </span>
                    ) : null}
                  </div>

                  <p className="mt-4 flex items-baseline gap-1.5">
                    <span className="font-display text-4xl font-extrabold tracking-tight tabular-nums">
                      {t.offers.euros(euros(monthly))}
                    </span>
                    {!free && <span className="text-sm text-muted">{t.offers.perMonth}</span>}
                  </p>
                  <p className="mt-1 h-5 text-[13px] text-subtle">
                    {free
                      ? t.offers.freePrice
                      : billing === "yearly"
                        ? t.offers.billedYearly(euros(p.priceYearCents))
                        : t.offers.billedMonthly}
                  </p>

                  <div className="mt-5">
                    {current ? (
                      <button type="button" disabled className={button("secondary", "lg", "w-full")}>
                        {t.offers.current}
                      </button>
                    ) : free ? (
                      status === "signed-out" ? (
                        <button type="button" onClick={() => requireAccount()} className={button("inverse", "lg", "w-full")}>
                          {t.offers.createFree}
                        </button>
                      ) : (
                        <span className="block h-11" aria-hidden="true" />
                      )
                    ) : billingEnabled ? (
                      <button type="button" onClick={() => choose(p)} className={button(isPro ? "primary" : "inverse", "lg", "w-full")}>
                        {t.checkout.choose(name(p))}
                      </button>
                    ) : (
                      // Visible mais inactif : les offres payantes ne sont pas encore en vente.
                      <button
                        type="button"
                        disabled
                        className={`${button(isPro ? "primary" : "inverse", "lg", "w-full")} disabled:opacity-60`}
                      >
                        {t.offers.soon}
                      </button>
                    )}
                  </div>

                  <div className="mt-5 border-t border-line pt-5">
                    {previous && (
                      <p className="mb-3 text-[13px] font-semibold text-fg">{t.offers.everythingIn(name(previous))}</p>
                    )}
                    <ul className="space-y-2.5">
                      {highlights(p, previous).map((line) => (
                        <li key={line} className="flex items-start gap-2.5 text-[14px] leading-snug">
                          <IconCheck className={`mt-0.5 h-4 w-4 shrink-0 ${isUltra ? "text-fg" : "text-success"}`} />
                          <span>{line}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </section>
              );
            })}
          </div>

          <h2 className="mt-12 font-display text-xl font-bold tracking-tight">{t.offers.compare}</h2>
          <div className="mt-4 overflow-x-auto rounded-2xl border border-line">
            <table className="w-full min-w-[560px] border-collapse text-[13px]">
              <thead>
                <tr className="border-b border-line">
                  <th scope="col" className="w-[40%] px-4 py-3 text-left font-medium text-subtle">
                    <span className="sr-only">{t.offers.title}</span>
                  </th>
                  {plans.map((p) => (
                    <th
                      key={p.id}
                      scope="col"
                      className={`px-3 py-3 text-center font-display text-sm font-bold ${p.id === "ultra" ? "bg-raised/60" : ""}`}
                    >
                      {name(p)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => (
                  <Fragment key={g.title}>
                    <tr>
                      <th
                        scope="colgroup"
                        colSpan={plans.length + 1}
                        className="bg-raised/30 px-4 pb-2 pt-4 text-left font-display text-[13px] font-bold text-fg"
                      >
                        {g.title}
                      </th>
                    </tr>
                    {g.rows.map((r) => (
                      <tr key={r.key} className="border-t border-line/70">
                        <th scope="row" className="px-4 py-3 text-left font-normal text-muted">
                          {t.offers.rows[r.key]}
                        </th>
                        {plans.map((p) => (
                          <td key={p.id} className={`px-3 py-3 text-center align-middle ${p.id === "ultra" ? "bg-raised/60" : ""}`}>
                            {cell(r.value(p))}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="mt-5 space-y-1.5 text-[13px] leading-relaxed text-subtle">
            {t.offers.footnotes.map((line) => (
              <li key={line}>{line}</li>
            ))}
            <li>
              <Link
                href="/transparence#offres-et-couts"
                className="font-medium text-fg underline decoration-line-strong underline-offset-2 hover:decoration-fg"
              >
                {t.offers.moreInfo}
              </Link>
            </li>
          </ul>
        </div>
      </main>
      {presence.mounted && shown && (shown.id === "pro" || shown.id === "ultra") && (
        <CheckoutDialog
          plan={shown.id}
          planName={name(shown)}
          yearly={billing === "yearly"}
          priceCents={billing === "yearly" ? shown.priceYearCents : shown.priceMonthCents}
          initialCode={rememberedCode()}
          leaving={presence.leaving}
          onClose={() => setCheckout(null)}
        />
      )}
    </SidebarFrame>
  );
}
