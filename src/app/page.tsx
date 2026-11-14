"use client";

import Composer from "@/components/composer/Composer";
import ResumeBanner from "@/components/composer/ResumeBanner";
import FeatureShowcase from "@/components/home/FeatureShowcase";
import Greeting from "@/components/home/Greeting";
import Logo from "@/components/Logo";
import SidebarFrame, { MenuButton } from "@/components/layout/SidebarFrame";
import { IconCheck } from "@/components/ui/icons";
import { PRODUCT } from "@/config/product";
import { t } from "@/i18n";

/**
 * Page d'accueil : on y dépose ses vidéos. (Composant « client » : ses textes suivent la langue
 * choisie sans recharger la page.)
 *
 * Une seule colonne, centrée et symétrique : salutation, titre, bouton d'import (l'action
 * principale) et avantages ; en bas, les trois étapes ; tout en bas, centrée, la mention du nom.
 * Ordinateur et tablette : tout tient dans la hauteur de l'écran (tailles et marges suivent la
 * hauteur disponible) ; la page ne défile que si son contenu grandit (beaucoup de vidéos
 * ajoutées). Téléphone : défilement normal.
 *
 * Aucune mise en page ne dépend de la largeur du contenu (pas de « container queries ») et la
 * place de la barre de défilement est réservée des deux côtés : quand la barre latérale s'ouvre
 * ou se ferme, tout glisse d'un seul mouvement, sans saut.
 */
export default function Home() {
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
        <section className="flex flex-1 flex-col items-center justify-center px-5 py-10 text-center [--decalage-titre:calc(0.081_*_clamp(2rem,min(4.3vw,6vh),3.9rem))] sm:shrink-0 sm:px-8 sm:py-[clamp(16px,4vh,64px)]">
          <div className="w-full max-w-[640px]">
            <Greeting />
            <h1 className="font-display text-[clamp(2rem,min(4.3vw,6vh),3.9rem)] font-extrabold leading-[1.02] tracking-[-0.04em]">
              {t.home.titleLine1}
              <br />
              <span className="text-accent">{t.home.titleAccent}</span>
              <br />
              {t.home.titleLine3}
            </h1>

            <div id="importer" className="mt-[clamp(14px,3vh,32px)] scroll-mt-6">
              <div className="text-left">
                <ResumeBanner />
              </div>
              <Composer />
            </div>

            <ul className="mt-[clamp(12px,2.2vh,20px)] flex flex-wrap justify-center gap-x-5 gap-y-1.5 text-[12.5px] text-muted">
              {t.home.promises.map((p) => (
                <li key={p} className="flex items-center gap-1.5">
                  <IconCheck className="h-3.5 w-3.5 shrink-0 text-accent" />
                  {p}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <FeatureShowcase />

        <footer className="px-5 pb-3 text-center text-[11.5px] text-subtle sm:px-8">
          © {new Date().getFullYear()} {PRODUCT.name}, {t.home.provisionalName}
        </footer>
      </main>
    </SidebarFrame>
  );
}
