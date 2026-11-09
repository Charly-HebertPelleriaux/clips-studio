import Composer from "@/components/composer/Composer";
import ImportedVideos from "@/components/composer/ImportedVideos";
import ResumeBanner from "@/components/composer/ResumeBanner";
import FeatureShowcase from "@/components/home/FeatureShowcase";
import Greeting from "@/components/home/Greeting";
import Logo from "@/components/Logo";
import SidebarFrame, { MenuButton } from "@/components/layout/SidebarFrame";
import { PRODUCT } from "@/config/product";

/** Page d'accueil : on y dépose ses vidéos. Les fonctions pas encore développées sont marquées « bientôt ». */

const comingSoon = [
  "Transcription et sous-titres synchronisés",
  "Détection des meilleurs moments par l'IA",
  "Hooks et titres générés",
  "Cadrage automatique sur les visages",
];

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
        <section className="px-4 pb-20 pt-10 sm:px-6 md:pt-24">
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
            <ImportedVideos />
          </div>

          <p className="mx-auto mt-10 max-w-xl text-center text-[15px] leading-relaxed text-muted text-pretty">
            Votre vidéo n&apos;est jamais téléversée : {PRODUCT.name} la découpe, la recadre et l&apos;exporte
            pour TikTok, Reels et Shorts directement dans votre navigateur. Pour les sous-titres et les moments forts,
            seul le son est envoyé, puis son texte est analysé. Pas d&apos;attente d&apos;envoi, pas de filigrane, même en
            gratuit, et des clips qui restent sur votre ordinateur, sans date d&apos;expiration.
          </p>
        </section>

        <FeatureShowcase />

        <section className="mx-auto max-w-5xl px-4 py-20 sm:px-6" aria-labelledby="roadmap-title">
          <h2 id="roadmap-title" className="font-display text-2xl font-bold tracking-tight">
            Bientôt dans {PRODUCT.name}
          </h2>
          <ul className="mt-6 grid gap-x-10 sm:grid-cols-2">
            {comingSoon.map((item) => (
              <li key={item} className="flex items-center gap-3 border-b border-line py-3.5 text-[15px]">
                <span
                  aria-hidden="true"
                  className="h-3.5 w-3.5 shrink-0 rounded-full border-[1.5px] border-dashed border-subtle"
                />
                <span className="text-fg">{item}</span>
                <span className="ml-auto text-xs text-subtle">Bientôt</span>
              </li>
            ))}
          </ul>
        </section>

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
