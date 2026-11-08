import Link from "next/link";
import Logo from "@/components/Logo";
import FeatureShowcase from "@/components/home/FeatureShowcase";
import Greeting from "@/components/home/Greeting";
import { PRODUCT } from "@/config/product";

/** Page d'accueil. Les fonctions pas encore développées sont marquées « Bientôt ». */

const comingSoon = [
  "Transcription et sous-titres synchronisés",
  "Détection des meilleurs moments par l'IA",
  "Hooks et titres générés",
  "Cadrage automatique sur les visages",
];

export default function Home() {
  return (
    <main className="min-h-screen">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <Logo />
        <Link
          href="/nouveau"
          className="rounded-full bg-ink px-5 py-2.5 text-sm font-semibold text-paper transition hover:bg-ink/85"
        >
          Commencer
        </Link>
      </header>

      <section className="mx-auto max-w-6xl px-6 pb-20 pt-14 md:pt-24">
        <Greeting />
        <h1 className="max-w-4xl font-display text-5xl font-extrabold leading-[1.02] tracking-tight md:text-7xl">
          Une vidéo longue.
          <br />
          <span className="text-accent">Des clips courts</span> prêts à publier.
        </h1>
        <p className="mt-8 max-w-2xl text-lg leading-relaxed text-ink-soft">
          Votre vidéo n&apos;est jamais téléversée : {PRODUCT.name} la découpe, la recadre et
          l&apos;exporte pour TikTok, Reels et Shorts directement dans votre navigateur. Pas
          d&apos;attente d&apos;envoi, pas de filigrane, même en gratuit, et des clips qui restent
          sur votre ordinateur, sans date d&apos;expiration.
        </p>
      </section>

      <FeatureShowcase />

      <section className="mx-auto max-w-6xl px-6 py-20">
        <h2 className="font-display text-3xl font-bold">Bientôt dans {PRODUCT.name}</h2>
        <ul className="mt-8 grid gap-3 sm:grid-cols-2">
          {comingSoon.map((item) => (
            <li
              key={item}
              className="flex items-center justify-between rounded-2xl border border-line bg-white/60 px-5 py-4"
            >
              <span className="font-medium">{item}</span>
              <span className="rounded-full bg-ink/5 px-2.5 py-1 text-xs font-semibold text-ink-soft">
                Bientôt
              </span>
            </li>
          ))}
        </ul>
      </section>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-8 text-sm text-ink-soft">
          <Logo small />
          <span>
            © {new Date().getFullYear()} {PRODUCT.name} · nom provisoire
          </span>
        </div>
      </footer>
    </main>
  );
}
