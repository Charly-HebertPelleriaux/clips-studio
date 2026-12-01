"use client";

import Link from "next/link";
import Composer from "@/components/composer/Composer";
import ResumeBanner from "@/components/composer/ResumeBanner";
import Greeting from "@/components/home/Greeting";
import Logo from "@/components/Logo";
import SidebarFrame, { MenuButton } from "@/components/layout/SidebarFrame";
import { IconArrowRight, IconCheck } from "@/components/ui/icons";
import { t } from "@/i18n";
import { useProject } from "@/state/project";

/**
 * Page d'accueil : tout est au centre, sur un seul axe. Phrase de connivence, titre, puis le cadre de saisie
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
        <section className="flex flex-1 flex-col items-center justify-center px-4 py-10 [--decalage-titre:calc(0.081_*_clamp(2rem,min(4.6vw,6.4vh),3.75rem))] sm:shrink-0 sm:px-8 sm:py-[clamp(16px,4vh,64px)]">
          <div className="w-full max-w-[720px] text-center">
            <Greeting />
            <h1 className="text-balance font-display text-[clamp(2rem,min(4.6vw,6.4vh),3.75rem)] font-bold leading-[1.02] tracking-[-0.04em]">
              {t.home.titleLine1}
              <br />
              {t.home.titleLine2} <span className="font-editorial font-normal italic tracking-[-0.02em]">{t.home.titleAccent}</span>
            </h1>

            <div id="importer" className="mt-[clamp(20px,4.5vh,44px)] scroll-mt-6">
              <div className="text-left">
                <ResumeBanner />
              </div>
              {open && (
                <Link
                  href="/studio"
                  className="mb-3 inline-flex max-w-full items-center gap-1.5 rounded-full border border-line-strong px-3.5 py-1.5 text-ui font-semibold text-fg transition-colors hover:border-accent/60 hover:text-accent"
                >
                  <span className="truncate">{t.home.resume(open)}</span>
                  {state.clips.length > 0 && <span className="shrink-0 font-normal text-muted">· {t.sidebar.clipCount(state.clips.length)}</span>}
                  <IconArrowRight className="h-3.5 w-3.5 shrink-0" />
                </Link>
              )}
              <Composer />
            </div>

            <ul className="mt-[clamp(14px,2.6vh,24px)] flex flex-wrap justify-center gap-x-5 gap-y-1.5 text-ui text-muted">
              {t.home.promises.map((p) => (
                <li key={p} className="flex items-center gap-1.5">
                  <IconCheck className="h-3.5 w-3.5 shrink-0 text-accent" />
                  {p}
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>
    </SidebarFrame>
  );
}
