import Composer from "@/components/composer/Composer";
import ResumeBanner from "@/components/composer/ResumeBanner";
import FeatureShowcase from "@/components/home/FeatureShowcase";
import Greeting from "@/components/home/Greeting";
import Logo from "@/components/Logo";
import SidebarFrame, { MenuButton } from "@/components/layout/SidebarFrame";
import { PRODUCT } from "@/config/product";

/** Page d'accueil : on y dépose ses vidéos. */
export default function Home() {
  // Sur ordinateur, menu et logo sont déjà dans la barre latérale : l'en-tête n'existe que sur mobile.
  const header = (
    <header className="flex h-14 items-center gap-2 px-3 sm:px-5 lg:hidden">
      <MenuButton />
      <Logo small />
    </header>
  );

  // Ordinateur et tablette : tout tient sur un écran (hauteur de la fenêtre, tailles qui suivent
  // la hauteur disponible). Défilement seulement si le contenu grandit (beaucoup de vidéos ajoutées).
  // Téléphone : défilement normal.
  return (
    <SidebarFrame header={header}>
      <main className="flex flex-1 flex-col sm:h-[calc(100dvh-3.5rem)] sm:flex-none sm:overflow-y-auto lg:h-dvh">
        <section className="flex flex-col justify-center px-4 pb-10 pt-8 [--decalage-titre:calc(0.081_*_clamp(2rem,min(5.6vw,6.3vh),4.25rem))] sm:flex-1 sm:shrink-0 sm:px-6 sm:py-[clamp(8px,2.4vh,40px)]">
          <div className="mx-auto max-w-3xl text-center">
            <Greeting />
            <h1 className="font-display text-[clamp(2rem,min(5.6vw,6.3vh),4.25rem)] font-extrabold leading-[1.03] tracking-[-0.035em] text-balance">
              Une vidéo longue.
              <br />
              <span className="text-accent">Des clips courts</span>
              <br className="hidden sm:block" /> prêts à publier.
            </h1>
          </div>

          <div id="importer" className="mx-auto mt-[clamp(14px,3vh,40px)] w-full max-w-2xl scroll-mt-6">
            <ResumeBanner />
            <Composer />
          </div>

          <p className="mx-auto mt-[clamp(8px,1.8vh,28px)] max-w-xl text-center text-[14px] leading-relaxed text-muted text-pretty">
            Vos vidéos restent sur votre ordinateur. Seul le son est envoyé, pour l&apos;IA. Sans filigrane.
          </p>
        </section>

        {/* Pied de page (mentions) sur la ligne de titre des étapes : une ligne de moins, même contenu. */}
        <FeatureShowcase
          aside={
            <footer className="text-[12px] text-subtle">
              © {new Date().getFullYear()} {PRODUCT.name} · nom provisoire
            </footer>
          }
        />
      </main>
    </SidebarFrame>
  );
}
