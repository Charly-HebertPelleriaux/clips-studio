"use client";

/**
 * Page « Paramètres » (menu du compte › Paramètres), en cinq parties, chacune avec son ancre :
 * - Général (#general) : thème, langue, accessibilité (animations, contraste), notification de fin d'export ;
 * - Montage (#montage) : réglages appliqués aux nouveaux clips (silences, volume, sous-titres, analyse visuelle) ;
 * - Compte (#compte) : adresse, profil, sessions, suppression (confirmée sur la page Profil) ;
 * - Offre et utilisation (#offre) : offre, compteurs du mois, limites (comptes seulement) ;
 * - Données et confidentialité (#donnees) : analyses gardées ici, réinitialisation, transparence.
 *
 * Ordinateur : sommaire à gauche (titre, recherche, parties), partie choisie à droite.
 * Téléphone : la liste des parties, puis la partie choisie avec un bouton retour (comme une app ;
 * le retour du téléphone revient aussi à la liste).
 *
 * La recherche parcourt tous les réglages (sans accents ni majuscules) et les affiche sur place,
 * utilisables directement. Chaque réglage est enregistré dès qu'il change (state/preferences.tsx).
 */
import Link from "next/link";
import { Fragment, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import Logo from "@/components/Logo";
import SidebarFrame, { MenuButton } from "@/components/layout/SidebarFrame";
import { button, iconButton } from "@/components/ui/button";
import {
  IconCheck,
  IconChevronRight,
  IconClose,
  IconGauge,
  IconMonitor,
  IconMoon,
  IconScissors,
  IconSearch,
  IconSettings,
  IconShield,
  IconSpinner,
  IconSun,
  IconUser,
} from "@/components/ui/icons";
import KaraokeColorPicker from "@/components/ui/KaraokeColorPicker";
import Segmented from "@/components/ui/Segmented";
import Switch from "@/components/ui/Switch";
import { onRadioGroupKeyDown, radioTabIndex } from "@/components/ui/radio-group";
import { browserLanguage, t, UI_LANGUAGES, uiLocale } from "@/i18n";
import { KARAOKE_DEFAULT_COLOR, validHexColor } from "@/lib/edit-plan";
import { notificationsSupported } from "@/lib/notify";
import { brollAllowed, formatMinutes, isTopPlan, karaokeAllowed, PLAN_ORDER, planRank, usedMinutes, visualAllowed } from "@/lib/offer";
import type { LanguagePreference, ThemePreference } from "@/lib/preferences";
import { clearValues, countValues } from "@/lib/storage/transcripts";
import { useAuth } from "@/state/auth";
import { usePreferences } from "@/state/preferences";
import { useProject } from "@/state/project";

type SectionId = "general" | "editing" | "account" | "plan" | "data";
type GroupId = keyof typeof t.settings.groups;

/** Parties ↔ ancres de l'adresse (en français, comme les autres adresses du site). */
const SECTIONS: { id: SectionId; hash: string; icon: ReactNode }[] = [
  { id: "general", hash: "general", icon: <IconSettings className="h-[18px] w-[18px]" /> },
  { id: "editing", hash: "montage", icon: <IconScissors className="h-[18px] w-[18px]" /> },
  { id: "account", hash: "compte", icon: <IconUser className="h-[18px] w-[18px]" /> },
  { id: "plan", hash: "offre", icon: <IconGauge className="h-[18px] w-[18px]" /> },
  { id: "data", hash: "donnees", icon: <IconShield className="h-[18px] w-[18px]" /> },
];

/** Délai avant qu'un bouton de confirmation réponde (évite la confirmation par un double clic). */
const CONFIRM_ARM_MS = 400;

/** Texte sans accents ni majuscules, pour la recherche. */
const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** Un réglage : où il se range, les mots qui le font trouver, et son affichage. */
interface Item {
  id: string;
  section: SectionId;
  group: GroupId;
  /** Texte parcouru par la recherche (libellés, explications, options). */
  text: string;
  node: ReactNode;
}

/** Tous les réglages affichables maintenant (selon le compte), dans l'ordre de la page. */
function useItems(): Item[] {
  const { status, user, offer } = useAuth();
  const s = t.settings;
  const signedIn = status === "signed-in" && Boolean(user);
  const words = (...parts: string[]) => parts.join(" ");
  const modes = (["light", "balanced", "strong"] as const).map((m) => t.studio.tightenModes[m].label);

  const items: (Item | false)[] = [
    // Général
    {
      id: "theme",
      section: "general",
      group: "appearance",
      text: words(s.general.theme, s.general.dark, s.general.light, s.general.system),
      node: <ThemeSetting />,
    },
    {
      id: "language",
      section: "general",
      group: "language",
      text: words(s.general.language, s.general.languageHint, s.general.auto, ...UI_LANGUAGES.map((l) => l.label)),
      node: <LanguageSetting />,
    },
    { id: "motion", section: "general", group: "accessibility", text: words(s.general.motion, s.general.motionHint), node: <MotionSetting /> },
    { id: "contrast", section: "general", group: "accessibility", text: words(s.general.contrast, s.general.contrastHint), node: <ContrastSetting /> },
    { id: "notify", section: "general", group: "notifications", text: words(s.editing.notify, s.editing.notifyHint), node: <NotifySetting /> },

    // Montage
    {
      id: "silences",
      section: "editing",
      group: "sound",
      text: words(s.editing.silences, s.editing.silencesHint, s.editing.silencesMode, ...modes),
      node: <SilencesSetting />,
    },
    { id: "level", section: "editing", group: "sound", text: words(s.editing.level, s.editing.levelHint), node: <LevelSetting /> },
    {
      id: "subtitles",
      section: "editing",
      group: "subtitles",
      text: words(s.editing.subtitles, s.editing.subtitlesHint, t.subtitles.classic, t.subtitles.karaoke, t.subtitles.viral, s.editing.color),
      node: <SubtitleSetting />,
    },
    { id: "visual", section: "editing", group: "analysis", text: words(s.editing.visual, s.editing.visualHint), node: <VisualSetting /> },
    { id: "broll", section: "editing", group: "analysis", text: words(s.editing.broll, s.editing.brollHint, "b-roll broll illustration pexels pixabay"), node: <BrollSetting /> },

    // Compte
    status === "signed-out" && {
      id: "signed-out",
      section: "account",
      group: "identity",
      text: words(s.account.signedOutTitle, s.account.signedOutText, t.common.signIn),
      node: <SignedOutCard />,
    },
    signedIn && { id: "email", section: "account", group: "identity", text: words(s.account.email, s.account.emailHint), node: <EmailRow /> },
    signedIn && { id: "profile", section: "account", group: "identity", text: words(s.account.profile, s.account.profileHint), node: <ProfileRow /> },
    signedIn && {
      id: "sign-out",
      section: "account",
      group: "sessions",
      text: words(t.common.signOut, s.account.signOutHint, s.account.signOutAll, s.account.signOutAllHint),
      node: <SessionRows />,
    },
    signedIn && { id: "delete", section: "account", group: "danger", text: words(s.account.delete, s.account.deleteHint), node: <DeleteRow /> },

    // Offre et utilisation
    signedIn && {
      id: "plan",
      section: "plan",
      group: "plan",
      text: words(s.plan.current, offer ? t.offers.planName(offer.plan, offer.planName) : "", s.plan.compare),
      node: <PlanRow />,
    },
    signedIn &&
      offer !== null && {
        id: "usage",
        section: "plan",
        group: "usage",
        text: words(s.plan.minutes, s.plan.videos, s.plan.searches, s.plan.visual, t.credits.label),
        node: <UsageMeters />,
      },
    signedIn &&
      offer !== null && {
        id: "limits",
        section: "plan",
        group: "included",
        text: words(s.plan.maxVideo, s.plan.clipsPerVideo),
        node: <LimitRows />,
      },

    // Données et confidentialité
    { id: "browser-data", section: "data", group: "browser", text: words(s.data.browser, s.data.browserHint, s.data.clear), node: <BrowserDataSetting /> },
    { id: "reset", section: "data", group: "browser", text: words(s.data.reset, s.data.resetHint), node: <ResetSetting /> },
    {
      id: "transparency",
      section: "data",
      group: "privacy",
      text: words(s.data.transparency, s.data.transparencyHint, t.menu.transparency),
      node: <TransparencyRow />,
    },
  ];
  return items.filter((x): x is Item => Boolean(x));
}

/** Réglages rangés par groupe, dans l'ordre d'apparition. */
function byGroup(items: Item[]): { group: GroupId; items: Item[] }[] {
  const out: { group: GroupId; items: Item[] }[] = [];
  for (const item of items) {
    const last = out[out.length - 1];
    if (last && last.group === item.group) last.items.push(item);
    else out.push({ group: item.group, items: [item] });
  }
  return out;
}

export default function Settings() {
  const { status } = useAuth();
  const items = useItems();
  const [tab, setTab] = useState<SectionId | null>(null);
  const [query, setQuery] = useState("");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const searchInput = useRef<HTMLInputElement>(null);
  const panelTitle = useRef<HTMLHeadingElement>(null);
  /** Téléphone : la partie a été ouverte depuis la liste (une entrée d'historique à retirer au retour). */
  const pushed = useRef(false);

  // L'offre n'a de sens qu'avec un compte : partie masquée sans compte.
  const sections = SECTIONS.filter((x) => x.id !== "plan" || status !== "signed-out");
  const current: SectionId = tab && sections.some((x) => x.id === tab) ? tab : tab === "plan" ? "account" : (tab ?? "general");

  // Partie demandée par l'adresse (#compte…), y compris au retour arrière et sans recharger la page.
  useEffect(() => {
    const read = () => {
      const found = SECTIONS.find((x) => x.hash === window.location.hash.slice(1));
      setTab(found ? found.id : null);
      if (!found) pushed.current = false;
    };
    read();
    window.addEventListener("hashchange", read);
    window.addEventListener("popstate", read);
    return () => {
      window.removeEventListener("hashchange", read);
      window.removeEventListener("popstate", read);
    };
  }, []);

  const words = fold(query).split(/\s+/).filter(Boolean);
  const searching = words.length > 0;
  const titleOf = (id: SectionId) => t.settings.sections[id];
  const found = searching
    ? items.filter((item) => {
        const text = fold(`${titleOf(item.section)} ${t.settings.groups[item.group]} ${item.text}`);
        return words.every((w) => text.includes(w));
      })
    : [];

  const choose = (id: SectionId, focus = false) => {
    const hash = `#${SECTIONS.find((x) => x.id === id)!.hash}`;
    const phone = !window.matchMedia("(min-width: 768px)").matches;
    setQuery("");
    if (phone && tab === null) {
      // Liste → partie : une entrée d'historique, pour que le retour du téléphone revienne à la liste.
      history.pushState(history.state, "", hash);
      pushed.current = true;
      window.scrollTo(0, 0);
      requestAnimationFrame(() => panelTitle.current?.focus({ preventScroll: true }));
    } else {
      history.replaceState(history.state, "", hash);
    }
    setTab(id);
    if (focus) tabRefs.current[sections.findIndex((x) => x.id === id)]?.focus();
  };

  const back = () => {
    const from = current;
    if (pushed.current) {
      pushed.current = false;
      history.back();
    } else {
      history.replaceState(history.state, "", window.location.pathname + window.location.search);
      setTab(null);
    }
    requestAnimationFrame(() => tabRefs.current[sections.findIndex((x) => x.id === from)]?.focus({ preventScroll: true }));
  };

  // Flèches pour passer d'une partie à l'autre (haut/bas, comme la liste affichée).
  const onTabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = sections.findIndex((x) => x.id === current);
    const next = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (next !== undefined) {
      e.preventDefault();
      choose(sections[(i + next + sections.length) % sections.length].id, true);
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      choose(sections[e.key === "Home" ? 0 : sections.length - 1].id, true);
    }
  };

  const header = (
    <header className="flex h-14 items-center gap-2 px-3 sm:px-5 lg:hidden">
      <MenuButton />
      <Logo small />
    </header>
  );

  const sectionItems = items.filter((x) => x.section === current);

  return (
    <SidebarFrame header={header}>
      <main className="flex-1 animate-page-in px-4 pb-20 pt-6 sm:px-8 lg:pt-12">
        <div className="mx-auto w-full max-w-5xl md:grid md:grid-cols-[15rem_minmax(0,1fr)] md:gap-12 lg:gap-16">
          {/* ---------- Sommaire (téléphone : la liste des parties) ---------- */}
          <div className={`${tab !== null ? "hidden md:block" : ""} md:sticky md:top-12 md:self-start`}>
            <h1 className="font-display text-3xl font-extrabold tracking-tight">{t.settings.title}</h1>

            <div role="search" className="relative mt-5">
              <label htmlFor="settings-search" className="sr-only">
                {t.settings.search}
              </label>
              <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" />
              <input
                ref={searchInput}
                id="settings-search"
                type="search"
                autoComplete="off"
                spellCheck={false}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && query) {
                    e.preventDefault();
                    e.stopPropagation();
                    setQuery("");
                  }
                }}
                placeholder={t.settings.searchPlaceholder}
                className="h-10 w-full appearance-none rounded-xl border border-line bg-surface pl-9 pr-9 text-sm text-fg outline-none transition-colors placeholder:text-subtle hover:border-line-strong focus:border-accent [&::-webkit-search-cancel-button]:hidden"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    searchInput.current?.focus();
                  }}
                  aria-label={t.settings.clearSearch}
                  className={iconButton("sm", "absolute right-1.5 top-1/2 -translate-y-1/2")}
                >
                  <IconClose className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div
              role="tablist"
              aria-label={t.settings.title}
              aria-orientation="vertical"
              onKeyDown={onTabKey}
              className={`${searching ? "hidden md:flex" : "flex"} mt-5 flex-col overflow-hidden rounded-2xl border border-line bg-surface md:mt-4 md:gap-0.5 md:overflow-visible md:rounded-none md:border-0 md:bg-transparent`}
            >
              {sections.map((x, i) => {
                const selected = current === x.id;
                return (
                  <button
                    key={x.id}
                    ref={(el) => {
                      tabRefs.current[i] = el;
                    }}
                    type="button"
                    role="tab"
                    id={`tab-${x.id}`}
                    aria-selected={selected}
                    aria-controls="settings-panel"
                    tabIndex={selected ? 0 : -1}
                    onClick={() => choose(x.id)}
                    className={`group flex h-[52px] items-center gap-3 border-b border-line px-4 text-left text-[15px] font-medium text-fg transition-colors last:border-b-0 hover:bg-raised/60 md:h-auto md:min-h-9 md:rounded-lg md:py-2 md:border-0 md:px-2.5 md:text-sm ${
                      selected && !searching ? "md:bg-raised md:text-fg" : "md:text-muted md:hover:text-fg"
                    }`}
                  >
                    <span className={`shrink-0 transition-colors ${selected && !searching ? "md:text-fg" : "text-muted md:group-hover:text-fg"}`}>
                      {x.icon}
                    </span>
                    <span className="min-w-0 flex-1 leading-tight">{titleOf(x.id)}</span>
                    <IconChevronRight className="h-4 w-4 shrink-0 text-subtle md:hidden" />
                  </button>
                );
              })}
            </div>

            <p className={`${searching ? "hidden md:flex" : "flex"} mt-5 items-start gap-1.5 px-1 text-xs leading-relaxed text-subtle md:px-2.5`}>
              <IconCheck className="mt-px h-3.5 w-3.5 shrink-0" />
              {t.settings.autosave}
            </p>
          </div>

          {/* ---------- Partie choisie, ou résultats de la recherche ---------- */}
          <section
            id="settings-panel"
            {...(searching
              ? { "aria-label": t.settings.search, "aria-live": "polite" as const }
              : { role: "tabpanel", "aria-labelledby": `tab-${current}` })}
            className={`${tab === null && !searching ? "hidden md:block" : ""} ${searching ? "mt-6 md:mt-0" : ""} @container min-w-0`}
          >
            {searching ? (
              <div key="search" className="animate-fade-in">
                <p className="text-[13px] text-subtle md:pt-2">{found.length ? t.settings.results(found.length) : t.settings.noResults(query.trim())}</p>
                {SECTIONS.map((sec) => {
                  const list = found.filter((x) => x.section === sec.id);
                  if (!list.length) return null;
                  return byGroup(list).map((g) => (
                    <Group key={`${sec.id}-${g.group}`} id={`found-${sec.id}-${g.group}`} title={`${titleOf(sec.id)} · ${t.settings.groups[g.group]}`}>
                      {g.items.map((x) => (
                        <Fragment key={x.id}>{x.node}</Fragment>
                      ))}
                    </Group>
                  ));
                })}
              </div>
            ) : (
              <div key={current} className="animate-fade-in">
                <button type="button" onClick={back} className={button("ghost", "sm", "-ml-3 mb-3 md:hidden")}>
                  <IconChevronRight className="h-4 w-4 rotate-180" />
                  {t.settings.title}
                </button>
                <h2 ref={panelTitle} tabIndex={-1} className="font-display text-2xl font-bold tracking-tight outline-none md:pt-1">
                  {titleOf(current)}
                </h2>
                {current === "editing" && <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{t.settings.editing.intro}</p>}
                {sectionItems.length === 0 ? (
                  <p className="mt-8 flex items-center gap-2 text-sm text-muted">
                    <IconSpinner className="h-4 w-4" />
                    {t.common.loading}
                  </p>
                ) : (
                  byGroup(sectionItems).map((g) => (
                    <Group key={g.group} id={`group-${g.group}`} title={sectionItems.length === 1 && g.group === "identity" ? undefined : t.settings.groups[g.group]}>
                      {g.items.map((x) => (
                        <Fragment key={x.id}>{x.node}</Fragment>
                      ))}
                    </Group>
                  ))
                )}
              </div>
            )}
          </section>
        </div>
      </main>
    </SidebarFrame>
  );
}

// ---------- Mise en page ----------

/** Un groupe de réglages : titre, puis les lignes séparées par un filet. */
function Group({ id, title, children }: { id: string; title?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={title ? id : undefined} className="mt-9">
      {title && (
        <h3 id={id} className="mb-1 text-[13px] font-semibold text-subtle">
          {title}
        </h3>
      )}
      <div className="divide-y divide-line border-t border-line">{children}</div>
    </section>
  );
}

/**
 * Une ligne de réglage : nom et explication à gauche, commande à droite (dessous sur téléphone).
 * `below` : réglage qui dépend de celui-ci (intensité, couleur), affiché en retrait dessous.
 */
function Row({
  label,
  hint,
  children,
  stack = false,
  wide = false,
  compact = false,
  below,
  id,
}: {
  label: string;
  hint?: ReactNode;
  children?: ReactNode;
  /** Commande sous le texte, sur toute la largeur (choix du thème…). */
  stack?: boolean;
  /** Commande large (choix entre plusieurs options) : à droite seulement si la colonne est assez large. */
  wide?: boolean;
  /** Petite commande (interrupteur) : toujours à droite, même sur téléphone. */
  compact?: boolean;
  below?: ReactNode;
  id?: string;
}) {
  return (
    <div className="py-4">
      <div className={stack ? "" : compact ? "flex items-start justify-between gap-5 @lg:items-center @lg:gap-8" : `flex flex-col gap-3 ${wide ? "@2xl:flex-row @2xl:items-center @2xl:justify-between @2xl:gap-8" : "@lg:flex-row @lg:items-center @lg:justify-between @lg:gap-8"}`}>
        <div className="min-w-0">
          <h4 id={id} className="text-sm font-medium text-fg">
            {label}
          </h4>
          {hint && <div className="mt-1 max-w-xl text-[13px] leading-relaxed text-muted">{hint}</div>}
        </div>
        {children && <div className={stack ? "mt-3.5" : compact ? "shrink-0 pt-0.5 @lg:pt-0" : "shrink-0"}>{children}</div>}
      </div>
      {below}
    </div>
  );
}

/** Réglage dépendant, en retrait sous le réglage principal. */
function SubRow({ label, hint, id, children }: { label: string; hint?: string; id?: string; children: ReactNode }) {
  return (
    <div className="mt-4 flex animate-fade-in flex-col gap-3 rounded-xl bg-raised/50 px-4 py-3.5 @2xl:flex-row @2xl:items-center @2xl:justify-between @2xl:gap-6">
      <div className="min-w-0">
        <p id={id} className="text-[13px] font-medium text-fg">
          {label}
        </p>
        {hint && <p className="mt-0.5 text-[12.5px] leading-relaxed text-subtle">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

/** Ligne d'état sous l'explication (confirmation, erreur, avertissement). */
function Note({ tone, children }: { tone: "warning" | "success" | "danger" | "subtle"; children: ReactNode }) {
  const color = { warning: "text-warning", success: "text-success", danger: "text-danger", subtle: "text-subtle" }[tone];
  return (
    <span role={tone === "danger" ? "alert" : tone === "success" ? "status" : undefined} className={`mt-1 flex items-center gap-1 ${color}`}>
      {tone === "success" && <IconCheck className="h-3.5 w-3.5" />}
      {children}
    </span>
  );
}

/**
 * Action à confirmer (effacer, réinitialiser) : « Confirmer » apparaît à la place exacte du bouton
 * et ne répond qu'après un court instant (un double clic confirmait sans le vouloir, audit du
 * 15/11/2026). Focus sur « Annuler » (Entrée n'agit pas par mégarde) ; Échap annule.
 */
function useConfirm() {
  const [confirming, setConfirming] = useState(false);
  const shownAt = useRef(0);
  return {
    confirming,
    ask: () => {
      shownAt.current = performance.now();
      setConfirming(true);
    },
    cancel: () => setConfirming(false),
    armed: () => performance.now() - shownAt.current >= CONFIRM_ARM_MS,
  };
}

function ConfirmButtons({ label, onCancel, onConfirm }: { label: string; onCancel: () => void; onConfirm: () => void }) {
  return (
    <div
      className="flex gap-2"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }}
    >
      <button type="button" autoFocus onClick={onCancel} className={button("ghost", "sm")}>
        {t.common.cancel}
      </button>
      <button type="button" onClick={onConfirm} className={button("secondary", "sm", "text-danger")}>
        {label}
      </button>
    </div>
  );
}

/** Message de réussite visible quelques secondes. */
function useFlash(ms = 4000): [boolean, () => void] {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!on) return;
    const timer = setTimeout(() => setOn(false), ms);
    return () => clearTimeout(timer);
  }, [on, ms]);
  return [on, () => setOn(true)];
}

/** Le système demande des animations réduites (le réglage est alors appliqué d'office). */
function useSystemReducedMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!media) return;
    setReduce(media.matches);
    const onChange = () => setReduce(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);
  return reduce;
}

// ---------- Général ----------

function ThemeSetting() {
  const { preferences, setPreference } = usePreferences();
  const g = t.settings.general;
  const themes: { value: ThemePreference; label: string; icon: ReactNode }[] = [
    { value: "dark", label: g.dark, icon: <IconMoon /> },
    { value: "light", label: g.light, icon: <IconSun /> },
    { value: "system", label: g.system, icon: <IconMonitor /> },
  ];
  return (
    <Row label={g.theme} id="setting-theme" stack>
      <div role="radiogroup" aria-labelledby="setting-theme" onKeyDown={onRadioGroupKeyDown} className="grid max-w-lg grid-cols-3 gap-3">
        {themes.map((o, i) => {
          const selected = preferences.theme === o.value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={radioTabIndex(selected, i, themes.some((x) => x.value === preferences.theme))}
              onClick={() => setPreference("theme", o.value)}
              className={`group rounded-xl border p-1.5 text-left transition-colors ${
                selected ? "border-accent" : "border-line hover:border-line-strong"
              }`}
            >
              <ThemePreview kind={o.value} />
              <span className={`mt-2 flex items-center gap-1.5 px-1 pb-0.5 text-[13px] font-medium ${selected ? "text-fg" : "text-muted"}`}>
                {o.icon}
                {o.label}
                {selected && <IconCheck className="ml-auto h-3.5 w-3.5 text-accent" />}
              </span>
            </button>
          );
        })}
      </div>
    </Row>
  );
}

/** Vignette du thème : une petite fenêtre (barre latérale + contenu) à ses couleurs. */
function ThemePreview({ kind }: { kind: ThemePreference }) {
  const dark = { canvas: "#121214", surface: "#18181b", line: "#2a2a2f", fg: "#f4f4f5", muted: "#52525b" };
  const light = { canvas: "#f6f6f4", surface: "#ffffff", line: "#e4e4e0", fg: "#141417", muted: "#c4c4c8" };
  const pane = (c: typeof dark) => (
    <span className="flex h-full w-full" style={{ background: c.canvas }}>
      <span className="h-full w-[30%] border-r" style={{ background: c.surface, borderColor: c.line }}>
        <span className="ml-[18%] mt-[18%] block h-1 w-[55%] rounded-full" style={{ background: c.muted }} />
        <span className="ml-[18%] mt-1 block h-1 w-[40%] rounded-full" style={{ background: c.muted }} />
      </span>
      <span className="flex flex-1 flex-col items-center justify-center gap-1">
        <span className="block h-1.5 w-[55%] rounded-full" style={{ background: c.fg }} />
        <span className="block h-1.5 w-[35%] rounded-full bg-accent" />
      </span>
    </span>
  );
  return (
    <span aria-hidden="true" className="relative block aspect-[16/10] overflow-hidden rounded-lg border border-line">
      {kind === "light" ? (
        pane(light)
      ) : kind === "dark" ? (
        pane(dark)
      ) : (
        <>
          {pane(light)}
          <span className="absolute inset-0 [clip-path:polygon(100%_0,100%_100%,0_100%)]">{pane(dark)}</span>
        </>
      )}
    </span>
  );
}

function LanguageSetting() {
  const { preferences, setPreference, languageLocked } = usePreferences();
  const g = t.settings.general;
  const detected = UI_LANGUAGES.find((l) => l.code === browserLanguage())?.label ?? "";
  return (
    <Row
      label={g.language}
      wide
      hint={
        <>
          {g.languageHint}
          {preferences.language === "auto" && <Note tone="subtle">{g.autoHint(detected)}</Note>}
          {languageLocked && <Note tone="warning">{g.languageLocked}</Note>}
        </>
      }
    >
      <div className="w-full max-w-sm @2xl:w-72">
        <Segmented<LanguagePreference>
          label={g.language}
          value={preferences.language}
          onChange={(v) => setPreference("language", v)}
          options={[{ value: "auto", label: g.auto }, ...UI_LANGUAGES.map((l) => ({ value: l.code, label: l.label }))]}
        />
      </div>
    </Row>
  );
}

function MotionSetting() {
  const { preferences, setPreference } = usePreferences();
  const system = useSystemReducedMotion();
  const g = t.settings.general;
  return (
    <Row compact label={g.motion} hint={<>{g.motionHint}{system && <Note tone="subtle">{g.systemOn}</Note>}</>}>
      <Switch
        label={g.motion}
        checked={system || preferences.motion === "reduce"}
        disabled={system}
        onChange={(on) => setPreference("motion", on ? "reduce" : "system")}
      />
    </Row>
  );
}

function ContrastSetting() {
  const { preferences, setPreference, systemContrast } = usePreferences();
  const g = t.settings.general;
  return (
    <Row compact label={g.contrast} hint={<>{g.contrastHint}{systemContrast && <Note tone="subtle">{g.systemOn}</Note>}</>}>
      <Switch
        label={g.contrast}
        checked={systemContrast || preferences.contrast === "more"}
        disabled={systemContrast}
        onChange={(on) => setPreference("contrast", on ? "more" : "system")}
      />
    </Row>
  );
}

function NotifySetting() {
  const { preferences, setPreference } = usePreferences();
  const e = t.settings.editing;
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("default");

  useEffect(() => {
    setPermission(notificationsSupported() ? Notification.permission : "unsupported");
  }, []);

  const toggle = async (on: boolean) => {
    if (!on) return setPreference("notifyExport", false);
    if (!notificationsSupported()) return;
    // L'autorisation n'est demandée qu'au moment où l'utilisateur active l'option.
    const result = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
    setPermission(result);
    setPreference("notifyExport", result === "granted");
  };

  return (
    <Row
      compact
      label={e.notify}
      hint={
        <>
          {e.notifyHint}
          {permission === "denied" && <Note tone="warning">{e.notifyDenied}</Note>}
          {permission === "unsupported" && <Note tone="subtle">{e.notifyUnsupported}</Note>}
        </>
      }
    >
      <Switch
        label={e.notify}
        checked={preferences.notifyExport && permission === "granted"}
        disabled={permission === "unsupported" || permission === "denied"}
        onChange={(on) => void toggle(on)}
      />
    </Row>
  );
}

// ---------- Montage ----------

function SilencesSetting() {
  const { preferences, setPreference } = usePreferences();
  const e = t.settings.editing;
  return (
    <Row
      compact
      label={e.silences}
      hint={e.silencesHint}
      below={
        preferences.removeSilences && (
          <SubRow label={e.silencesMode} id="setting-silences-mode">
            <div className="w-full max-w-sm @2xl:w-72">
              <Segmented
                label={e.silencesMode}
                options={(["light", "balanced", "strong"] as const).map((v) => ({ value: v, label: t.studio.tightenModes[v].label }))}
                value={preferences.tightenMode}
                onChange={(v) => setPreference("tightenMode", v)}
              />
            </div>
          </SubRow>
        )
      }
    >
      <Switch label={e.silences} checked={preferences.removeSilences} onChange={(on) => setPreference("removeSilences", on)} />
    </Row>
  );
}

function LevelSetting() {
  const { preferences, setPreference } = usePreferences();
  const e = t.settings.editing;
  return (
    <Row compact label={e.level} hint={e.levelHint}>
      <Switch label={e.level} checked={preferences.normalizeAudio} onChange={(on) => setPreference("normalizeAudio", on)} />
    </Row>
  );
}

function SubtitleSetting() {
  const { preferences, setPreference } = usePreferences();
  const { offer } = useAuth();
  const e = t.settings.editing;
  const allowed = karaokeAllowed(offer);
  const style = allowed ? preferences.subtitleStyle : "classic";
  const color = validHexColor(preferences.karaokeColor) ?? KARAOKE_DEFAULT_COLOR;
  return (
    <Row
      label={e.subtitles}
      wide
      hint={
        <>
          {e.subtitlesHint}
          {!allowed && <Note tone="subtle">{e.karaokeLocked}</Note>}
        </>
      }
      below={
        style === "karaoke" && (
          <SubRow label={e.color} hint={e.colorHint} id="setting-karaoke-color">
            <KaraokeColorPicker
              value={color}
              labelledBy="setting-karaoke-color"
              offset="ring-offset-canvas"
              onChange={(value) => {
                const valid = validHexColor(value);
                if (valid) setPreference("karaokeColor", valid);
              }}
            />
          </SubRow>
        )
      }
    >
      <div className="w-full max-w-sm @2xl:w-72">
        <Segmented
          label={e.subtitles}
          options={(["classic", "karaoke", "viral"] as const).map((v) => ({ value: v, label: t.subtitles[v] }))}
          value={style}
          disabled={!allowed}
          onChange={(v) => setPreference("subtitleStyle", v)}
        />
      </div>
    </Row>
  );
}

function VisualSetting() {
  const { preferences, setPreference } = usePreferences();
  const { offer } = useAuth();
  const e = t.settings.editing;
  const allowed = visualAllowed(offer);
  return (
    <Row
      compact
      label={e.visual}
      hint={
        <>
          {e.visualHint}{" "}
          <Link href="/aide#analyse-visuelle" className="text-fg underline decoration-line-strong underline-offset-2 hover:decoration-fg">
            {t.composer.visualConsentMore}
          </Link>
          {!allowed && <Note tone="subtle">{e.visualLocked}</Note>}
        </>
      }
    >
      {/* Accord explicite : « on » seulement quand l'utilisateur l'active (jamais par défaut). */}
      <Switch
        label={e.visual}
        checked={allowed && preferences.visualAnalysis === "on"}
        disabled={!allowed}
        onChange={(on) => setPreference("visualAnalysis", on ? "on" : "off")}
      />
    </Row>
  );
}

/** B-Roll automatiques (Pro, Ultra) : jamais activés par défaut. */
function BrollSetting() {
  const { preferences, setPreference } = usePreferences();
  const { offer } = useAuth();
  const e = t.settings.editing;
  const allowed = brollAllowed(offer);
  return (
    <Row compact label={e.broll} hint={<>{e.brollHint}{!allowed && <Note tone="subtle">{e.brollLocked}</Note>}</>}>
      <Switch
        label={e.broll}
        checked={allowed && preferences.brollAuto}
        disabled={!allowed}
        onChange={(on) => setPreference("brollAuto", on)}
      />
    </Row>
  );
}

// ---------- Compte ----------

function SignedOutCard() {
  const { available, requireAccount } = useAuth();
  const a = t.settings.account;
  return (
    <div className="py-5">
      <div className="rounded-2xl border border-dashed border-line-strong p-5">
        <p className="font-display text-base font-bold tracking-tight">{a.signedOutTitle}</p>
        <p className="mt-1 text-[13px] leading-relaxed text-muted">{a.signedOutText}</p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {available && (
            <button type="button" onClick={() => requireAccount()} className={button("inverse", "sm")}>
              {t.common.signIn}
            </button>
          )}
          <Link href="/offres" className={button("ghost", "sm")}>
            {t.common.seeOffers}
          </Link>
        </div>
      </div>
    </div>
  );
}

function EmailRow() {
  const { user } = useAuth();
  const a = t.settings.account;
  return (
    <Row label={a.email} hint={a.emailHint}>
      <span className="block max-w-[260px] truncate text-sm text-muted" title={user?.email}>
        {user?.email}
      </span>
    </Row>
  );
}

function ProfileRow() {
  const a = t.settings.account;
  return (
    <Row label={a.profile} hint={a.profileHint}>
      <Link href="/profil" className={button("secondary", "sm")}>
        {a.editProfile}
      </Link>
    </Row>
  );
}

function SessionRows() {
  const { signOut } = useAuth();
  const { busy } = useProject();
  const a = t.settings.account;
  return (
    <>
      <Row label={t.common.signOut} hint={a.signOutHint}>
        <button type="button" disabled={busy} onClick={() => void signOut("local")} className={button("secondary", "sm")}>
          {t.common.signOut}
        </button>
      </Row>
      <Row label={a.signOutAll} hint={a.signOutAllHint}>
        <button type="button" disabled={busy} onClick={() => void signOut("global")} className={button("secondary", "sm")}>
          {a.signOutAll}
        </button>
      </Row>
    </>
  );
}

/** Suppression : confirmée sur la page Profil (adresse à retaper), pas en double ici. */
function DeleteRow() {
  const a = t.settings.account;
  return (
    <Row label={a.delete} hint={a.deleteHint}>
      <Link href="/profil#compte" className={button("secondary", "sm", "text-danger")}>
        {a.deleteOpen}
      </Link>
    </Row>
  );
}

// ---------- Offre et utilisation ----------

function PlanRow() {
  const { offer } = useAuth();
  const p = t.settings.plan;
  if (!offer) {
    return (
      <p className="flex items-center gap-2 py-5 text-sm text-muted">
        <IconSpinner className="h-4 w-4" />
        {p.loading}
      </p>
    );
  }
  const nextPlan = PLAN_ORDER[Math.min(PLAN_ORDER.length - 1, planRank(offer.plan) + 1)];
  return (
    <div className="flex flex-col gap-4 py-5 @lg:flex-row @lg:items-center @lg:justify-between">
      <div className="min-w-0">
        <p className="text-[13px] text-muted">{p.current}</p>
        <p className="mt-0.5 font-display text-2xl font-extrabold tracking-tight">{t.offers.planName(offer.plan, offer.planName)}</p>
        {offer.developer && <p className="mt-1 text-[13px] text-subtle">{p.developer}</p>}
        {isTopPlan(offer) && !offer.developer && <p className="mt-1 text-[13px] text-subtle">{t.offers.topPlan}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {!isTopPlan(offer) && (
          <Link href="/offres" className={button("primary", "sm")}>
            {t.offers.upgradeTo(t.offers.planName(nextPlan, nextPlan))}
          </Link>
        )}
        <Link href="/offres" className={button(isTopPlan(offer) ? "secondary" : "ghost", "sm")}>
          {p.compare}
        </Link>
      </div>
    </div>
  );
}

function UsageMeters() {
  const { offer } = useAuth();
  if (!offer) return null;
  const p = t.settings.plan;
  const count = (n: number) => n.toLocaleString(uiLocale());
  const usedMin = Math.min(usedMinutes(offer), offer.monthlyMinutes);
  const meters = [
    { label: p.minutes, used: usedMin, total: offer.monthlyMinutes, text: `${formatMinutes(usedMin)} / ${formatMinutes(offer.monthlyMinutes)}` },
    { label: p.videos, used: offer.analysesUsed, total: offer.analysesPerMonth },
    { label: p.searches, used: offer.aiSearchesUsed, total: offer.aiSearchesPerMonth },
    { label: p.visual, used: offer.visualAnalysesUsed, total: offer.visualAnalysesPerMonth },
  ].filter((m) => m.total > 0);
  const reset = new Date(offer.resetsAt).toLocaleDateString(uiLocale(), { day: "numeric", month: "long" });

  return (
    <div className="py-5">
      <ul className="grid gap-x-10 gap-y-5 @lg:grid-cols-2">
        {meters.map((m) => {
          const used = Math.min(m.used, m.total);
          const ratio = used / m.total;
          const tone = ratio >= 1 ? "bg-danger" : ratio >= 0.8 ? "bg-warning" : "bg-accent";
          const value = m.text ?? `${count(used)} / ${count(m.total)}`;
          return (
            <li key={m.label}>
              <p className="flex items-baseline justify-between gap-3 text-sm">
                <span className="font-medium text-fg">{m.label}</span>
                <span className="tabular-nums text-muted">{value}</span>
              </p>
              <span
                role="meter"
                aria-label={m.label}
                aria-valuemin={0}
                aria-valuemax={m.total}
                aria-valuenow={used}
                aria-valuetext={value}
                className="mt-2 block h-1.5 overflow-hidden rounded-full bg-raised"
              >
                <span className={`block h-full rounded-full transition-[width] duration-500 ${tone}`} style={{ width: `${Math.max(2, ratio * 100)}%` }} />
              </span>
            </li>
          );
        })}
      </ul>
      <p className="mt-5 text-[13px] text-subtle">{p.resets(reset)}</p>
    </div>
  );
}

function LimitRows() {
  const { offer } = useAuth();
  if (!offer) return null;
  const p = t.settings.plan;
  return (
    <>
      <Row label={p.maxVideo}>
        <span className="text-sm tabular-nums text-muted">{formatMinutes(offer.maxVideoMinutes)}</span>
      </Row>
      <Row label={p.clipsPerVideo}>
        <span className="text-sm tabular-nums text-muted">{offer.momentsPerAnalysis.toLocaleString(uiLocale())}</span>
      </Row>
    </>
  );
}

// ---------- Données et confidentialité ----------

function BrowserDataSetting() {
  const d = t.settings.data;
  /** undefined : comptage en cours ; null : stockage indisponible. */
  const [count, setCount] = useState<number | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [done, flashDone] = useFlash();
  const confirm = useConfirm();

  useEffect(() => {
    let alive = true;
    void countValues().then((n) => alive && setCount(n));
    return () => {
      alive = false;
    };
  }, []);

  const clear = async () => {
    if (!confirm.armed()) return;
    confirm.cancel();
    const ok = await clearValues();
    setFailed(!ok);
    if (ok) {
      setCount(0);
      flashDone();
    }
  };

  return (
    <Row
      label={d.browser}
      hint={
        <>
          {d.browserHint}
          {typeof count === "number" && !confirm.confirming && !done && <Note tone="subtle">{d.count(count)}</Note>}
          {confirm.confirming && <Note tone="warning">{d.clearConfirmHint}</Note>}
          {done && <Note tone="success">{d.clearDone}</Note>}
          {failed && <Note tone="danger">{d.clearFailed}</Note>}
        </>
      }
    >
      {confirm.confirming ? (
        <ConfirmButtons label={d.clearConfirm} onCancel={confirm.cancel} onConfirm={() => void clear()} />
      ) : (
        <button type="button" disabled={count === 0} onClick={confirm.ask} className={button("secondary", "sm")}>
          {d.clear}
        </button>
      )}
    </Row>
  );
}

function ResetSetting() {
  const { resetPreferences } = usePreferences();
  const d = t.settings.data;
  const [done, flashDone] = useFlash();
  const confirm = useConfirm();
  const reset = () => {
    if (!confirm.armed()) return;
    confirm.cancel();
    resetPreferences();
    flashDone();
  };
  return (
    <Row
      label={d.reset}
      hint={
        <>
          {d.resetHint}
          {confirm.confirming && <Note tone="warning">{d.resetConfirmHint}</Note>}
          {done && <Note tone="success">{d.resetDone}</Note>}
        </>
      }
    >
      {confirm.confirming ? (
        <ConfirmButtons label={d.resetConfirm} onCancel={confirm.cancel} onConfirm={reset} />
      ) : (
        <button type="button" onClick={confirm.ask} className={button("secondary", "sm")}>
          {d.resetAction}
        </button>
      )}
    </Row>
  );
}

function TransparencyRow() {
  const d = t.settings.data;
  return (
    <Row label={d.transparency} hint={d.transparencyHint}>
      <Link href="/transparence" className={button("secondary", "sm")}>
        {d.open}
      </Link>
    </Row>
  );
}
