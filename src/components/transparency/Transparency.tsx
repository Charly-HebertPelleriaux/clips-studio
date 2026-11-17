"use client";

/**
 * Page « Transparence » (menu du compte › Transparence), ouverte à tous, avec ou sans compte.
 *
 * Elle explique le fonctionnement réel du service : trajet d'une vidéo, rôle de l'IA, technologies,
 * données, limites, offres et coûts. Le texte est dans content/transparency.ts (français et anglais) ;
 * les critères de la note sont lus dans lib/ai/editorial.ts, pour ne jamais diverger du calcul.
 *
 * Mise en page commune avec l'Aide : sommaire à gauche sur ordinateur (il suit la lecture),
 * parties numérotées, ancres (/transparence#donnees). Peu d'éléments visuels, chacun utile :
 * l'endroit où se passe chaque étape, et le poids de chaque critère de la note.
 */
import Link from "next/link";
import { Fragment, useEffect, useState, type ReactNode } from "react";
import Logo from "@/components/Logo";
import SidebarFrame, { MenuButton } from "@/components/layout/SidebarFrame";
import { button } from "@/components/ui/button";
import { IconArrowRight, IconEye } from "@/components/ui/icons";
import { TRANSPARENCY, type TBlock, type Where } from "@/content/transparency";
import { getUiLanguage, t } from "@/i18n";
import { CRITERIA } from "@/lib/ai/editorial";

/** **gras** dans les textes de la page. */
function rich(text: string): ReactNode {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") ? (
      <strong key={i} className="font-semibold text-fg">
        {part.slice(2, -2)}
      </strong>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

const WHERE_TONE: Record<Where, string> = {
  local: "bg-success",
  server: "bg-fg/45",
  ai: "bg-accent",
  external: "bg-warning",
};

/** Où se passe une étape : un point de couleur et quelques mots. */
function WhereTag({ where }: { where: Where }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[11.5px] font-medium text-muted">
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${WHERE_TONE[where]}`} />
      {t.transparency.where[where]}
    </span>
  );
}

export default function Transparency() {
  const content = TRANSPARENCY[getUiLanguage()];
  const tt = t.transparency;
  const [active, setActive] = useState(content.sections[0]?.id ?? "");

  // Sommaire : la partie en cours de lecture est mise en évidence.
  const ids = content.sections.map((s) => s.id).join("|");
  useEffect(() => {
    const els = ids
      .split("|")
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => el !== null);
    if (!els.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id);
      },
      { rootMargin: "-10% 0px -70% 0px" },
    );
    els.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [ids]);

  // Arrivée avec une ancre (/transparence#donnees) : la partie s'affiche une fois la page dessinée.
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (id) document.getElementById(id)?.scrollIntoView();
  }, []);

  const header = (
    <header className="flex h-14 items-center gap-2 px-3 sm:px-5 lg:hidden">
      <MenuButton />
      <Logo small />
    </header>
  );

  return (
    <SidebarFrame header={header}>
      <main className="flex-1 animate-page-in px-4 pb-20 pt-6 sm:px-8 lg:pt-12">
        <div className="mx-auto w-full max-w-5xl">
          {/* ---------- En-tête ---------- */}
          <div className="max-w-2xl">
            <p className="flex items-center gap-2 text-[13px] font-semibold text-accent">
              <IconEye className="h-4 w-4" />
              {tt.eyebrow}
            </p>
            <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight sm:text-4xl">{tt.title}</h1>
            <p className="mt-3 text-[15.5px] leading-relaxed text-muted">{content.intro}</p>
          </div>

          {/* Sommaire, version téléphone et tablette : une ligne de liens. */}
          <nav aria-label={tt.contents} className="mt-6 lg:hidden">
            <ul className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
              {content.sections.map((s) => (
                <li key={s.id} className="shrink-0">
                  <a href={`#${s.id}`} className="block rounded-full border border-line px-3 py-1.5 text-[12.5px] text-muted transition-colors hover:border-line-strong hover:text-fg">
                    {s.title}
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <div className="mt-10 lg:grid lg:grid-cols-[200px_minmax(0,1fr)] lg:gap-12">
            {/* ---------- Sommaire (ordinateur) ---------- */}
            <nav aria-label={tt.contents} className="hidden lg:block">
              <div className="sticky top-8">
                <p className="px-3 pb-2 text-xs font-medium text-subtle">{tt.onThisPage}</p>
                <ul className="space-y-px border-l border-line">
                  {content.sections.map((s) => (
                    <li key={s.id}>
                      <a
                        href={`#${s.id}`}
                        aria-current={active === s.id ? "location" : undefined}
                        className={`-ml-px block border-l-2 py-1.5 pl-3 text-[13px] transition-colors ${
                          active === s.id ? "border-accent font-semibold text-fg" : "border-transparent text-muted hover:text-fg"
                        }`}
                      >
                        {s.title}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            </nav>

            {/* ---------- Parties ---------- */}
            <div className="min-w-0 space-y-16">
              {content.sections.map((s, si) => (
                <section key={s.id} id={s.id} aria-labelledby={`${s.id}-title`} className="scroll-mt-8">
                  <p className="text-xs font-semibold tabular-nums text-accent">{String(si + 1).padStart(2, "0")}</p>
                  <h2 id={`${s.id}-title`} className="mt-1 font-display text-2xl font-bold tracking-tight">
                    {s.title}
                  </h2>
                  <p className="mt-1.5 max-w-2xl text-[15px] leading-relaxed text-muted">{s.intro}</p>
                  <div className="mt-6 space-y-5 text-[14.5px] leading-relaxed text-muted">
                    {s.blocks.map((b, i) => (
                      <Block key={i} block={b} />
                    ))}
                  </div>
                </section>
              ))}

              <footer className="border-t border-line pt-6 text-[13px] text-subtle">
                <p>{tt.updated(content.updated)}</p>
                <a href="#" className="mt-2 inline-block font-semibold text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg">
                  {tt.backToTop}
                </a>
              </footer>
            </div>
          </div>
        </div>
      </main>
    </SidebarFrame>
  );
}

function Block({ block }: { block: TBlock }) {
  if ("p" in block) return <p className="max-w-2xl">{rich(block.p)}</p>;

  if ("h" in block) return <h3 className="mt-9 mb-2 font-display text-base font-bold tracking-tight text-fg">{block.h}</h3>;

  if ("note" in block)
    return <p className="max-w-2xl border-l-2 border-accent pl-4 text-[14.5px] text-fg/90">{rich(block.note)}</p>;

  if ("list" in block)
    return (
      <ul className="max-w-2xl space-y-2">
        {block.list.map((item) => (
          <li key={item} className="flex gap-2.5">
            <span aria-hidden="true" className="mt-[0.6em] h-1.5 w-1.5 shrink-0 rounded-full bg-accent/70" />
            <span>{rich(item)}</span>
          </li>
        ))}
      </ul>
    );

  if ("split" in block)
    return (
      <div className="grid border-y border-line md:grid-cols-3">
        {block.split.map((col, i) => (
          <div key={col.title} className={`py-5 md:px-5 ${i > 0 ? "border-t border-line md:border-l md:border-t-0" : "md:pl-0"}`}>
            <WhereTag where={col.where} />
            <p className="mt-2 font-display text-[15px] font-bold tracking-tight text-fg">{col.title}</p>
            <ul className="mt-2 space-y-1.5 text-[13.5px] leading-snug">
              {col.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    );

  if ("steps" in block)
    return (
      <ol className="relative max-w-3xl">
        {block.steps.map((step, i) => (
          <li key={step.title} className="relative flex gap-4 pb-7 last:pb-0">
            {/* Fil qui relie les étapes. */}
            {i < block.steps.length - 1 && <span aria-hidden="true" className="absolute left-[13px] top-8 bottom-1 w-px bg-line" />}
            <span className="relative grid h-7 w-7 shrink-0 place-items-center rounded-full border border-line-strong bg-canvas text-[12px] font-bold tabular-nums text-fg">
              {i + 1}
            </span>
            <div className="min-w-0 pt-0.5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <h3 className="font-display text-[15px] font-bold tracking-tight text-fg">{step.title}</h3>
                <WhereTag where={step.where} />
              </div>
              <p className="mt-1">{rich(step.text)}</p>
            </div>
          </li>
        ))}
      </ol>
    );

  if ("defs" in block)
    return (
      <dl className="max-w-3xl divide-y divide-line border-y border-line">
        {block.defs.map((d) => (
          <div key={d.term} className="grid gap-1 py-4 sm:grid-cols-[200px_minmax(0,1fr)] sm:gap-6">
            <dt className="flex flex-col gap-1">
              <span className="font-semibold text-fg">{d.term}</span>
              {d.where && <WhereTag where={d.where} />}
            </dt>
            <dd>{rich(d.text)}</dd>
          </div>
        ))}
      </dl>
    );

  if ("criteria" in block) {
    const max = Math.max(...CRITERIA.map((c) => c.weight));
    return (
      <ul className="max-w-2xl space-y-2.5">
        {CRITERIA.map((c) => (
          <li key={c.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 sm:grid-cols-[200px_minmax(0,1fr)_10rem]">
            <span className="text-[13.5px] text-fg">{c.label}</span>
            <span aria-hidden="true" className="col-span-2 row-start-2 block h-1.5 overflow-hidden rounded-full bg-raised sm:col-span-1 sm:row-start-auto">
              <span
                className={`block h-full rounded-full ${c.source === "mesure" ? "bg-success" : "bg-accent"}`}
                style={{ width: `${(c.weight / max) * 100}%` }}
              />
            </span>
            <span className="text-right text-[12.5px] tabular-nums text-subtle">
              {t.transparency.weight(c.weight)} · {c.source === "mesure" ? t.transparency.measured : t.transparency.estimated}
            </span>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      {block.links.map((l) => (
        <Link key={l.href} href={l.href} className={button("secondary", "sm")}>
          {l.label}
          <IconArrowRight className="h-3.5 w-3.5" />
        </Link>
      ))}
    </div>
  );
}
