"use client";

/**
 * Page « Conditions du programme créateur » : texte de content/creator-terms.ts, avec les chiffres
 * en vigueur lus dans la base (programme_conditions ; valeurs de départ si elle ne répond pas).
 */
import { useEffect, useState } from "react";
import Logo from "@/components/Logo";
import SidebarFrame, { MenuButton } from "@/components/layout/SidebarFrame";
import { creatorTerms, termsUpdated } from "@/content/creator-terms";
import { fetchConditions } from "@/lib/cloud-creator";
import { DEFAULT_CONDITIONS, formatEuros, formatPercent, type ProgramConditions } from "@/lib/creator-program";
import { getUiLanguage, t } from "@/i18n";

export default function CreatorTerms() {
  const [c, setC] = useState<ProgramConditions>(DEFAULT_CONDITIONS);
  useEffect(() => {
    fetchConditions().then(setC).catch(() => undefined);
  }, []);
  const lang = getUiLanguage();
  const sections = creatorTerms(lang, {
    discount: formatPercent(c.discountBps),
    discountMonths: c.discountMonths,
    commission: formatPercent(c.commissionBps),
    commissionMonths: c.commissionMonths,
    holdDays: c.holdDays,
    payoutMin: formatEuros(c.payoutMinCents),
    version: c.termsVersion,
  });
  const header = (
    <header className="flex h-14 items-center gap-2 px-3 sm:px-5 lg:hidden">
      <MenuButton />
      <Logo small />
    </header>
  );
  return (
    <SidebarFrame header={header}>
      <main className="flex-1 animate-page-in px-4 pb-20 pt-6 sm:px-8 lg:pt-12">
        <article className="mx-auto w-full max-w-2xl">
          <h1 className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">{t.creator.termsTitle}</h1>
          <p className="mt-2 text-[13px] text-subtle">
            {termsUpdated[lang]} · {c.termsVersion}
          </p>
          {sections.map((s) => (
            <section key={s.h} className="mt-8">
              <h2 className="font-display text-lg font-bold tracking-tight">{s.h}</h2>
              {s.p.map((p) => (
                <p key={p} className="mt-2 text-[14.5px] leading-relaxed text-muted">
                  {p}
                </p>
              ))}
            </section>
          ))}
        </article>
      </main>
    </SidebarFrame>
  );
}
