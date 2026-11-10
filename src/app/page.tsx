import Composer from "@/components/composer/Composer";
import ResumeBanner from "@/components/composer/ResumeBanner";
import FeatureShowcase from "@/components/home/FeatureShowcase";
import Greeting from "@/components/home/Greeting";
import HeroVisual from "@/components/home/HeroVisual";
import Logo from "@/components/Logo";
import SidebarFrame, { MenuButton } from "@/components/layout/SidebarFrame";
import { IconCheck } from "@/components/ui/icons";
import { PRODUCT } from "@/config/product";

/** Ce que l'utilisateur doit savoir avant d'importer (affiché sous la barre d'import). */
const PROMISES = ["Vos vidéos restent sur votre ordinateur", "Seul le son est envoyé, pour l'IA", "Sans filigrane"];

/**
 * Page d'accueil : on y dépose ses vidéos.
 *
 * Composition : à gauche, le message et la barre d'import (l'action principale) ; à droite, sur
 * les écrans assez larges, l'illustration « vidéo longue → clips » ; en bas, les trois étapes.
 * Ordinateur et tablette : tout tient dans la hauteur de l'écran (tailles et marges suivent la
 * hauteur disponible) ; la page ne défile que si son contenu grandit (beaucoup de vidéos
 * ajoutées). Téléphone : défilement normal.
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
      <main className="@container flex flex-1 animate-page-in flex-col sm:h-[calc(100dvh-3.5rem)] sm:flex-none sm:overflow-y-auto lg:h-dvh">
        <section className="flex flex-1 items-center px-5 py-8 [--decalage-titre:calc(0.081_*_clamp(2rem,min(4.3vw,6vh),3.9rem))] sm:shrink-0 sm:px-8 sm:py-[clamp(12px,3vh,56px)] @6xl:px-14">
          <div className="mx-auto grid w-full max-w-6xl items-center gap-x-14 gap-y-10 @4xl:grid-cols-[minmax(0,1fr)_minmax(240px,380px)] @6xl:grid-cols-[minmax(0,1fr)_minmax(240px,440px)] @6xl:gap-x-20">
            <div className="min-w-0">
              <Greeting />
              <h1 className="font-display text-[clamp(2rem,min(4.3vw,6vh),3.9rem)] font-extrabold leading-[1.02] tracking-[-0.04em] text-balance">
                Une vidéo longue.
                <br />
                Des clips courts
                <br />
                prêts à publier.
              </h1>

              <div id="importer" className="mt-[clamp(14px,3vh,36px)] max-w-[640px] scroll-mt-6">
                <ResumeBanner />
                <Composer />
              </div>

              <ul className="mt-[clamp(10px,1.8vh,18px)] flex max-w-[640px] flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-muted">
                {PROMISES.map((p) => (
                  <li key={p} className="flex items-center gap-1.5">
                    <IconCheck className="h-3.5 w-3.5 shrink-0 text-accent" />
                    {p}
                  </li>
                ))}
              </ul>
            </div>

            <div className="hidden justify-end @4xl:flex">
              <HeroVisual />
            </div>
          </div>
        </section>

        <FeatureShowcase
          aside={
            <footer className="text-[12px] text-subtle">
              © {new Date().getFullYear()} {PRODUCT.name}, nom provisoire
            </footer>
          }
        />
      </main>
    </SidebarFrame>
  );
}
