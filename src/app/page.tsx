"use client";

import Link from "next/link";
import Composer from "@/components/composer/Composer";
import ResumeBanner from "@/components/composer/ResumeBanner";
import Logo from "@/components/Logo";
import SidebarFrame, { MenuButton } from "@/components/layout/SidebarFrame";
import { IconArrowRight, IconCheck } from "@/components/ui/icons";
import { PRODUCT } from "@/config/product";
import { t } from "@/i18n";
import { useProject } from "@/state/project";

/**
 * Hauteurs fixes des barres de la frise (une vidéo longue vue comme une piste) : calculées une
 * fois, identiques côté serveur et navigateur. Les trois groupes orange sont les clips extraits.
 */
const BARS = Array.from({ length: 56 }, (_, i) => 0.3 + 0.7 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.45)));
const CLIPS = [
  [8, 15],
  [24, 29],
  [41, 49],
];
const clipOf = (i: number) => CLIPS.findIndex(([a, b]) => i >= a && i <= b);

/** Une vidéo longue (la piste) dont trois passages s'allument : ce que fait le site, en une image. */
function ClipStrip() {
  return (
    <div aria-hidden="true" className="mx-auto mb-[clamp(16px,3.2vh,32px)] flex h-8 w-[min(300px,80%)] items-center gap-[3px]">
      {BARS.map((h, i) => {
        const clip = clipOf(i);
        return (
          <span
            key={i}
            style={{ height: `${Math.round(h * 100)}%`, animationDelay: clip >= 0 ? `${250 + clip * 220}ms` : undefined }}
            className={`flex-1 rounded-full ${clip >= 0 ? "bg-accent animate-[clip-on_420ms_var(--ease-out-soft)_backwards]" : "bg-line-strong"}`}
          />
        );
      })}
    </div>
  );
}

/**
 * Page d'accueil : tout est au centre, sur un seul axe. Frise, titre, puis le cadre de saisie
 * (components/composer/Composer.tsx) et trois garanties courtes. Ordinateur : tout tient dans la
 * hauteur de l'écran ; téléphone : défilement normal. La place de la barre de défilement est
 * réservée des deux côtés pour que rien ne saute quand la barre latérale s'ouvre.
 */
export default function Home() {
  const { state } = useProject();
  const open = state.source?.file.name;

  // Sur ordinateur, menu et logo sont déjà dans la barre latérale : l'en-tête n'existe que sur mobile.
  const header = (
    <header className="flex h-14 items-center gap-2 px-3 sm:px-5 lg:hidden">
      <MenuButton />
      <Logo small />
    </header>
  );

  return (
    <SidebarFrame header={header}>
      <main className="flex flex-1 animate-page-in flex-col [scrollbar-gutter:stable_both-edges] sm:h-[calc(100dvh-3.5rem)] sm:flex-none sm:overflow-y-auto lg:h-dvh">
        <section className="flex flex-1 flex-col items-center justify-center px-4 py-10 sm:shrink-0 sm:px-8 sm:py-[clamp(16px,4vh,64px)]">
          <div className="w-full max-w-[720px] text-center">
            <ClipStrip />
            <h1 className="text-balance font-display text-[clamp(2rem,min(4.6vw,6.4vh),3.75rem)] font-extrabold leading-[1.02] tracking-[-0.04em]">
              {t.home.titleLine1}
              <br />
              <span className="text-muted">{t.home.titleLine2}</span>
            </h1>

            <div id="importer" className="mt-[clamp(20px,4.5vh,44px)] scroll-mt-6">
              <div className="text-left">
                <ResumeBanner />
              </div>
              {open && (
                <Link
                  href="/studio"
                  className="mb-3 inline-flex max-w-full items-center gap-1.5 rounded-full border border-line-strong px-3.5 py-1.5 text-[13px] font-semibold text-fg transition-colors hover:border-accent/60 hover:text-accent"
                >
                  <span className="truncate">{t.home.resume(open)}</span>
                  {state.clips.length > 0 && <span className="shrink-0 font-normal text-muted">· {t.sidebar.clipCount(state.clips.length)}</span>}
                  <IconArrowRight className="h-3.5 w-3.5 shrink-0" />
                </Link>
              )}
              <Composer />
            </div>

            <ul className="mt-[clamp(14px,2.6vh,24px)] flex flex-wrap justify-center gap-x-5 gap-y-1.5 text-[13px] text-muted">
              {t.home.promises.map((p) => (
                <li key={p} className="flex items-center gap-1.5">
                  <IconCheck className="h-3.5 w-3.5 shrink-0 text-accent" />
                  {p}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <footer className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 px-5 pb-3 text-[12px] text-subtle sm:px-8">
          <span>© {new Date().getFullYear()} {PRODUCT.name}</span>
          {/* Vrais liens : les seuls chemins vers les pages publiques que suivent les moteurs. */}
          <div className="flex gap-4">
            <Link href="/offres" className="hover:text-fg hover:underline">{t.offers.title}</Link>
            <Link href="/aide" className="hover:text-fg hover:underline">{t.menu.help}</Link>
            <Link href="/transparence" className="hover:text-fg hover:underline">{t.menu.transparency}</Link>
          </div>
        </footer>
      </main>
    </SidebarFrame>
  );
}
