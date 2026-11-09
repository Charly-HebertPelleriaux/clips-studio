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

  return (
    <SidebarFrame header={header}>
      <main className="flex-1">
        <section className="px-4 pb-20 pt-[calc(31.25px_+_var(--decalage-titre))] [--decalage-titre:calc(0.081_*_clamp(2.4rem,6.2vw,4.25rem))] sm:px-6 md:pt-[calc(59.25px_+_var(--decalage-titre))]">
          <div className="mx-auto max-w-3xl text-center">
            <Greeting />
            <h1 className="font-display text-[clamp(2.4rem,6.2vw,4.25rem)] font-extrabold leading-[1.03] tracking-[-0.035em] text-balance">
              Une vidéo longue.
              <br />
              <span className="text-accent">Des clips courts</span>
              <br className="hidden sm:block" /> prêts à publier.
            </h1>
          </div>

          <div id="importer" className="mx-auto mt-10 max-w-2xl scroll-mt-6">
            <ResumeBanner />
            <Composer />
          </div>

          <p className="mx-auto mt-10 max-w-xl text-center text-[15px] leading-relaxed text-muted text-pretty">
            Vos vidéos restent sur votre ordinateur. Seul le son est envoyé, pour l&apos;IA. Sans filigrane.
          </p>
        </section>

        <FeatureShowcase />

        <footer className="border-t border-line">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-[13px] text-subtle sm:px-6">
            <Logo small />
            <span>
              © {new Date().getFullYear()} {PRODUCT.name} · nom provisoire
            </span>
          </div>
        </footer>
      </main>
    </SidebarFrame>
  );
}
