"use client";

import Composer from "@/components/composer/Composer";
import ResumeBanner from "@/components/composer/ResumeBanner";
import BrollToggle from "@/components/home/BrollToggle";
import Greeting from "@/components/home/Greeting";
import Logo from "@/components/Logo";
import SidebarFrame, { MenuButton } from "@/components/layout/SidebarFrame";
import { IconCheck } from "@/components/ui/icons";
import { PRODUCT } from "@/config/product";
import { t } from "@/i18n";

/**
 * Page d'accueil, sur le modèle des sites d'IA : tout est au centre de l'écran, sur un seul axe.
 * Salutation, titre, puis le cadre de saisie permanent (vidéos, consigne, « + Importer », envoi :
 * voir components/composer/Composer.tsx) et, dessous, les trois avantages. Tout en bas, centrée,
 * la mention du nom. (Composant « client » : ses textes suivent la langue sans recharger la page.)
 *
 * Ordinateur et tablette : tout tient dans la hauteur de l'écran (tailles et marges suivent la
 * hauteur disponible) ; la page ne défile que si son contenu grandit (beaucoup de vidéos
 * ajoutées). Téléphone : défilement normal.
 *
 * La place de la barre de défilement est réservée des deux côtés : quand la barre latérale
 * s'ouvre ou se ferme, tout glisse d'un seul mouvement, sans saut, et reste centré.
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
        <section className="flex flex-1 flex-col items-center justify-center px-4 py-10 [--decalage-titre:calc(0.081_*_clamp(2rem,min(4.3vw,6vh),3.6rem))] sm:shrink-0 sm:px-8 sm:py-[clamp(16px,4vh,64px)]">
          <div className="w-full max-w-[720px] text-center">
            <Greeting />
            <h1 className="font-display text-[clamp(2rem,min(4.3vw,6vh),3.6rem)] font-extrabold leading-[1.02] tracking-[-0.04em]">
              {t.home.titleLine1}
              <br />
              <span className="text-accent">{t.home.titleAccent}</span>
              <br />
              {t.home.titleLine3}
            </h1>

            <div id="importer" className="mt-[clamp(20px,4.5vh,44px)] scroll-mt-6">
              <div className="text-left">
                <ResumeBanner />
              </div>
              <Composer />
              <BrollToggle />
            </div>

            <ul className="mt-[clamp(14px,2.6vh,24px)] flex flex-wrap justify-center gap-x-5 gap-y-1.5 text-[12.5px] text-muted">
              {t.home.promises.map((p) => (
                <li key={p} className="flex items-center gap-1.5">
                  <IconCheck className="h-3.5 w-3.5 shrink-0 text-accent" />
                  {p}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <footer className="px-5 pb-3 text-center text-[11.5px] text-subtle sm:px-8">
          © {new Date().getFullYear()} {PRODUCT.name}, {t.home.provisionalName}
        </footer>
      </main>
    </SidebarFrame>
  );
}
