"use client";

/**
 * Page « Aide » (menu du profil › Aide) : le manuel d'utilisation.
 *
 * - en haut : titre, recherche, et quatre accès rapides ;
 * - à gauche (ordinateur) : le sommaire, qui suit la partie en cours de lecture ;
 * - le manuel (content/help.ts, en français et en anglais), puis les raccourcis clavier
 *   (tirés de lib/shortcuts.ts : toujours à jour) et les questions fréquentes.
 *
 * La recherche ne garde que les articles et les questions qui contiennent tous les mots tapés
 * (sans tenir compte des accents ni des majuscules). Chaque partie a son ancre : /aide#export.
 */
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Logo from "@/components/Logo";
import SidebarFrame, { MenuButton } from "@/components/layout/SidebarFrame";
import { iconButton } from "@/components/ui/button";
import { IconArrowRight, IconClose, IconDownload, IconHelp, IconKeyboard, IconPlay, IconScissors, IconSearch } from "@/components/ui/icons";
import { HELP, type HelpArticle, type HelpBlock, type HelpSection } from "@/content/help";
import { getUiLanguage, t } from "@/i18n";
import { formatShortcut } from "@/lib/shortcuts";
import { useIsMac } from "@/state/useShortcuts";

const SHORTCUTS_ID = "raccourcis";
const FAQ_ID = "faq";

/** Texte sans accents ni majuscules, pour la recherche. */
const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

const blockText = (b: HelpBlock) => ("p" in b ? b.p : "tip" in b ? b.tip : "list" in b ? b.list.join(" ") : b.steps.join(" "));
const articleText = (s: HelpSection, a: HelpArticle) => fold([s.title, a.title, ...a.blocks.map(blockText)].join(" "));

/** **gras** et [[touche]] dans les textes du manuel. */
function rich(text: string): ReactNode {
  return text.split(/(\*\*[^*]+\*\*|\[\[[^\]]+\]\])/g).map((part, i) => {
    if (part.startsWith("**")) return <strong key={i} className="font-semibold text-fg">{part.slice(2, -2)}</strong>;
    if (part.startsWith("[[")) return <Kbd key={i}>{part.slice(2, -2)}</Kbd>;
    return <Fragment key={i}>{part}</Fragment>;
  });
}

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="mx-0.5 inline-flex h-[1.4rem] min-w-[1.4rem] items-center justify-center rounded-md border border-line-strong border-b-2 bg-raised px-1.5 align-[1px] text-[11.5px] font-semibold leading-none text-fg">
      {children}
    </kbd>
  );
}

export default function Help() {
  const content = HELP[getUiLanguage()];
  const mac = useIsMac();
  const [query, setQuery] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  const [active, setActive] = useState<string>(content.sections[0]?.id ?? "");

  const words = fold(query).split(/\s+/).filter(Boolean);
  const searching = words.length > 0;
  const matches = (text: string) => words.every((w) => text.includes(w));

  const sections = useMemo(
    () =>
      content.sections
        .map((s) => ({ ...s, articles: searching ? s.articles.filter((a) => matches(articleText(s, a))) : s.articles }))
        .filter((s) => s.articles.length > 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [content, query],
  );

  const shortcutRows: { keys: string[][]; label: string }[] = [
    { keys: [[formatShortcut("playPause", mac)]], label: t.help.shortcutRows.playPause },
    { keys: [["←"], ["→"]], label: t.help.shortcutRows.seek },
    { keys: [[t.keys.shift, "←"], [t.keys.shift, "→"]], label: t.help.shortcutRows.seekFast },
    { keys: [formatShortcut("exportClip", mac).split(mac ? " " : "+")], label: t.help.shortcutRows.exportClip },
    { keys: [["/"]], label: t.help.shortcutRows.focusImport },
    { keys: [[formatShortcut("leaveField", mac)]], label: t.help.shortcutRows.leaveField },
    { keys: [["F2"]], label: t.help.shortcutRows.rename },
    { keys: [[t.keys.arrowKeys], [t.keys.shift, t.keys.arrowKeys]], label: t.help.shortcutRows.nudge },
    { keys: [[mac ? "⌥" : "Alt"]], label: t.help.shortcutRows.free },
  ];
  const shortcutsShown = searching ? shortcutRows.filter((r) => matches(fold(`${t.help.shortcuts} ${r.label} ${r.keys.flat().join(" ")}`))) : shortcutRows;
  const faqShown = searching ? content.faq.filter((f) => matches(fold(`${f.q} ${f.a}`))) : content.faq;
  const resultCount = sections.reduce((n, s) => n + s.articles.length, 0) + shortcutsShown.length + faqShown.length;

  const toc = [
    ...sections.map((s) => ({ id: s.id, title: s.title })),
    ...(shortcutsShown.length ? [{ id: SHORTCUTS_ID, title: t.help.shortcuts }] : []),
    ...(faqShown.length ? [{ id: FAQ_ID, title: t.help.faq }] : []),
  ];

  // Sommaire : la partie en cours de lecture est mise en évidence.
  const tocKey = toc.map((x) => x.id).join("|");
  useEffect(() => {
    const els = tocKey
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
  }, [tocKey]);

  // Arrivée avec une ancre (/aide#export) : la partie s'affiche une fois la page dessinée.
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

  const quick = [
    { id: content.sections[0]?.id, icon: <IconPlay className="h-5 w-5" />, title: t.help.quick.start, text: t.help.quick.startText },
    { id: "studio", icon: <IconScissors className="h-5 w-5" />, title: t.help.quick.edit, text: t.help.quick.editText },
    { id: "export", icon: <IconDownload className="h-5 w-5" />, title: t.help.quick.export, text: t.help.quick.exportText },
    { id: SHORTCUTS_ID, icon: <IconKeyboard className="h-5 w-5" />, title: t.help.quick.keys, text: t.help.quick.keysText },
  ];

  return (
    <SidebarFrame header={header}>
      <main className="flex-1 animate-page-in px-4 pb-20 pt-6 sm:px-8 lg:pt-12">
        <div className="mx-auto w-full max-w-5xl">
          {/* ---------- En-tête et recherche ---------- */}
          <div className="max-w-2xl">
            <p className="flex items-center gap-2 text-[13px] font-semibold text-accent">
              <IconHelp className="h-4 w-4" />
              {t.help.eyebrow}
            </p>
            <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight sm:text-4xl">{t.help.title}</h1>
            <p className="mt-2 text-[15px] leading-relaxed text-muted">{t.help.subtitle}</p>
          </div>

          <div role="search" className="relative mt-6 max-w-2xl">
            <label htmlFor="help-search" className="sr-only">
              {t.help.search}
            </label>
            <IconSearch className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" />
            <input
              ref={searchInput}
              id="help-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                // Échap : vide la recherche ; une seconde fois (champ vide) : sort du champ.
                if (e.key === "Escape" && query) {
                  e.preventDefault();
                  setQuery("");
                }
              }}
              placeholder={t.help.searchPlaceholder}
              autoComplete="off"
              className="h-12 w-full rounded-2xl border border-line-strong bg-surface pl-11 pr-12 text-[15px] text-fg outline-none transition-colors placeholder:text-subtle focus:border-accent [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  // Le bouton disparaît : le focus revient dans le champ (on peut retaper aussitôt).
                  searchInput.current?.focus();
                }}
                aria-label={t.help.clearSearch}
                className={iconButton("sm", "absolute right-2.5 top-1/2 -translate-y-1/2")}
              >
                <IconClose className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          {searching && (
            <p role="status" className="mt-2 text-[13px] text-subtle">
              {resultCount > 0 ? t.help.results(resultCount) : null}
            </p>
          )}

          {/* ---------- Accès rapides ---------- */}
          {!searching && (
            <ul className="mt-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
              {quick.map((q) => (
                <li key={q.id}>
                  <a
                    href={`#${q.id}`}
                    className="group flex h-full flex-col rounded-2xl border border-line bg-surface p-4 transition-colors hover:border-line-strong hover:bg-raised/40"
                  >
                    <span className="grid h-9 w-9 place-items-center rounded-xl bg-accent/12 text-accent">{q.icon}</span>
                    <span className="mt-3 flex items-center gap-1 font-display text-sm font-bold tracking-tight text-fg">
                      {q.title}
                      <IconArrowRight className="h-3.5 w-3.5 text-subtle transition-transform group-hover:translate-x-0.5" />
                    </span>
                    <span className="mt-0.5 text-xs leading-snug text-muted">{q.text}</span>
                  </a>
                </li>
              ))}
            </ul>
          )}

          {resultCount === 0 ? (
            <div className="mt-10 rounded-2xl border border-dashed border-line p-8 text-center">
              <p className="font-display text-base font-bold">{t.help.noResults(query.trim())}</p>
              <p className="mt-1 text-[13px] text-muted">{t.help.noResultsHint}</p>
            </div>
          ) : (
            <div className="mt-10 lg:grid lg:grid-cols-[200px_minmax(0,1fr)] lg:gap-12">
              {/* ---------- Sommaire ---------- */}
              <nav aria-label={t.help.contents} className="hidden lg:block">
                <div className="sticky top-8">
                  <p className="px-3 pb-2 text-xs font-medium text-subtle">{t.help.onThisPage}</p>
                  <ul className="space-y-px border-l border-line">
                    {toc.map((x) => (
                      <li key={x.id}>
                        <a
                          href={`#${x.id}`}
                          aria-current={active === x.id ? "location" : undefined}
                          className={`-ml-px block border-l-2 py-1.5 pl-3 text-[13px] transition-colors ${
                            active === x.id ? "border-accent font-semibold text-fg" : "border-transparent text-muted hover:text-fg"
                          }`}
                        >
                          {x.title}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              </nav>

              {/* ---------- Manuel ---------- */}
              <div className="min-w-0 space-y-14">
                {sections.map((s, si) => (
                  <section key={s.id} id={s.id} aria-labelledby={`${s.id}-title`} className="scroll-mt-8">
                    <p className="text-xs font-semibold tabular-nums text-accent">{String(si + 1).padStart(2, "0")}</p>
                    <h2 id={`${s.id}-title`} className="mt-1 font-display text-2xl font-bold tracking-tight">
                      {s.title}
                    </h2>
                    <p className="mt-1.5 text-[15px] leading-relaxed text-muted">{s.intro}</p>
                    <div className="mt-6 space-y-8">
                      {s.articles.map((a) => (
                        <article key={a.id} id={`${s.id}-${a.id}`} className="scroll-mt-8">
                          <h3 className="font-display text-base font-bold tracking-tight">{a.title}</h3>
                          <div className="mt-2 space-y-3 text-[14.5px] leading-relaxed text-muted">
                            {a.blocks.map((b, i) => (
                              <Block key={i} block={b} />
                            ))}
                          </div>
                        </article>
                      ))}
                    </div>
                  </section>
                ))}

                {shortcutsShown.length > 0 && (
                  <section id={SHORTCUTS_ID} aria-labelledby="shortcuts-title" className="scroll-mt-8">
                    <h2 id="shortcuts-title" className="font-display text-2xl font-bold tracking-tight">
                      {t.help.shortcuts}
                    </h2>
                    <p className="mt-1.5 text-[15px] leading-relaxed text-muted">{t.help.shortcutsIntro}</p>
                    <div className="mt-5 overflow-hidden rounded-2xl border border-line">
                      <table className="w-full text-left text-[14px]">
                        <tbody className="divide-y divide-line">
                          {shortcutsShown.map((r) => (
                            <tr key={r.label} className="bg-surface">
                              <td className="w-[44%] px-4 py-3 align-middle sm:w-[38%]">
                                <span className="flex flex-wrap items-center gap-y-1">
                                  {r.keys.map((combo, ci) => (
                                    <span key={ci} className="flex items-center">
                                      {ci > 0 && <span className="mx-1.5 text-subtle">/</span>}
                                      {combo.map((k, ki) => (
                                        <span key={ki} className="flex items-center">
                                          {ki > 0 && <span className="text-subtle">+</span>}
                                          <Kbd>{k}</Kbd>
                                        </span>
                                      ))}
                                    </span>
                                  ))}
                                </span>
                              </td>
                              <td className="px-4 py-3 text-muted">{r.label}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                )}

                {faqShown.length > 0 && (
                  <section id={FAQ_ID} aria-labelledby="faq-title" className="scroll-mt-8">
                    <h2 id="faq-title" className="font-display text-2xl font-bold tracking-tight">
                      {t.help.faq}
                    </h2>
                    <div className="mt-5 divide-y divide-line rounded-2xl border border-line bg-surface">
                      {faqShown.map((f) => (
                        <details key={f.q} className="group px-4" open={searching}>
                          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-3.5 text-[14.5px] font-semibold text-fg [&::-webkit-details-marker]:hidden">
                            {f.q}
                            <span
                              aria-hidden="true"
                              className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-line text-muted transition-transform group-open:rotate-45"
                            >
                              +
                            </span>
                          </summary>
                          <p className="pb-4 text-[14.5px] leading-relaxed text-muted">{f.a}</p>
                        </details>
                      ))}
                    </div>
                  </section>
                )}

                {!searching && (
                  <aside className="rounded-2xl border border-line bg-raised/40 p-5">
                    <p className="font-display text-base font-bold tracking-tight">{t.help.stillStuck}</p>
                    <p className="mt-1 text-[14px] leading-relaxed text-muted">{t.help.stillStuckText}</p>
                    <a href="#" className="mt-3 inline-block text-[13px] font-semibold text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg">
                      {t.help.backToTop}
                    </a>
                  </aside>
                )}
              </div>
            </div>
          )}
        </div>
      </main>
    </SidebarFrame>
  );
}

function Block({ block }: { block: HelpBlock }) {
  if ("p" in block) return <p>{rich(block.p)}</p>;
  if ("tip" in block)
    return (
      <p className="rounded-xl border border-accent/25 bg-accent/[0.06] px-3.5 py-2.5 text-[14px] text-fg/90">{rich(block.tip)}</p>
    );
  if ("list" in block)
    return (
      <ul className="space-y-1.5">
        {block.list.map((item, i) => (
          <li key={i} className="flex gap-2.5">
            <span aria-hidden="true" className="mt-[0.6em] h-1.5 w-1.5 shrink-0 rounded-full bg-accent/70" />
            <span>{rich(item)}</span>
          </li>
        ))}
      </ul>
    );
  return (
    <ol className="space-y-2">
      {block.steps.map((item, i) => (
        <li key={i} className="flex gap-3">
          <span className="mt-px grid h-6 w-6 shrink-0 place-items-center rounded-full border border-line-strong text-[12px] font-bold tabular-nums text-accent">
            {i + 1}
          </span>
          <span>{rich(item)}</span>
        </li>
      ))}
    </ol>
  );
}
