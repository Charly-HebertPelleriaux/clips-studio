import Link from "next/link";
import Logo from "@/components/Logo";
import { PRODUCT } from "@/config/product";

/** Page d'accueil. Les fonctions pas encore développées sont marquées « Bientôt ». */

const steps = [
  {
    n: "01",
    title: "Extraction",
    text: "Importez une vidéo longue. Choisissez vos passages sur la timeline ; bientôt, l'IA vous proposera les meilleurs moments avec un score.",
    status: "Sélection manuelle disponible",
  },
  {
    n: "02",
    title: "Montage",
    text: "Recadrage 9:16, 1:1 ou 16:9, cadrage réglable à la souris. Sous-titres mot à mot, hooks et suivi des visages arrivent ensuite.",
    status: "Recadrage disponible",
  },
  {
    n: "03",
    title: "Exportation",
    text: "Export MP4 en 720p ou 1080p, prêt pour TikTok, Instagram Reels et YouTube Shorts. La vidéo ne quitte jamais votre ordinateur.",
    status: "Disponible",
  },
];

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
          href="/studio"
          className="rounded-full bg-ink px-5 py-2.5 text-sm font-semibold text-paper transition hover:bg-ink/85"
        >
          Ouvrir le studio
        </Link>
      </header>

      <section className="mx-auto max-w-6xl px-6 pb-20 pt-14 md:pt-24">
        <p className="mb-6 inline-flex items-center gap-2 rounded-full border border-line bg-white/60 px-3 py-1 text-xs font-medium text-ink-soft">
          <span className="h-1.5 w-1.5 rounded-full bg-accent" />
          Version de développement — gratuite
        </p>
        <h1 className="max-w-4xl font-display text-5xl font-extrabold leading-[1.02] tracking-tight md:text-7xl">
          Une vidéo longue.
          <br />
          <span className="text-accent">Des clips courts</span> prêts à publier.
        </h1>
        <p className="mt-8 max-w-2xl text-lg leading-relaxed text-ink-soft">
          {PRODUCT.name} découpe, recadre et exporte vos vidéos pour TikTok, Reels et Shorts.
          Tout le traitement se fait dans votre navigateur : votre fichier n&apos;est envoyé
          sur aucun serveur.
        </p>
        <div className="mt-10 flex flex-wrap items-center gap-4">
          <Link
            href="/studio"
            className="rounded-full bg-accent px-7 py-3.5 text-base font-semibold text-accent-ink shadow-[0_8px_24px_-8px_rgba(255,90,54,0.6)] transition hover:brightness-105"
          >
            Créer mes premiers clips
          </Link>
          <span className="text-sm text-ink-soft">Sans compte · MP4, MOV, WebM</span>
        </div>
      </section>

      <section className="border-y border-line bg-white/50">
        <div className="mx-auto grid max-w-6xl gap-px bg-line md:grid-cols-3">
          {steps.map((s) => (
            <article key={s.n} className="bg-paper p-8 md:p-10">
              <span className="font-display text-sm font-bold text-accent">{s.n}</span>
              <h2 className="mt-3 font-display text-2xl font-bold">{s.title}</h2>
              <p className="mt-3 leading-relaxed text-ink-soft">{s.text}</p>
              <p className="mt-6 text-xs font-semibold uppercase tracking-wider text-ink">
                {s.status}
              </p>
            </article>
          ))}
        </div>
      </section>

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
