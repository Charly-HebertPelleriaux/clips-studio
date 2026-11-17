"use client";

/**
 * Page « Paramètres » (menu du profil › Paramètres), en trois onglets :
 * - Général : langue de l'interface, apparence, animations ;
 * - Montage : réglages appliqués aux nouveaux clips, notification de fin d'export ;
 * - Compte : adresse, offre et crédits, déconnexion (ici ou partout), données de ce navigateur.
 *
 * L'onglet ouvert est dans l'adresse (#general, #montage, #compte) : un lien peut y mener
 * directement. Les choix sont gardés dans ce navigateur (state/preferences.tsx).
 */
import Link from "next/link";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import Logo from "@/components/Logo";
import SidebarFrame, { MenuButton } from "@/components/layout/SidebarFrame";
import { button } from "@/components/ui/button";
import { IconCheck, IconMonitor, IconMoon, IconSun } from "@/components/ui/icons";
import Segmented from "@/components/ui/Segmented";
import Switch from "@/components/ui/Switch";
import { onRadioGroupKeyDown, radioTabIndex } from "@/components/ui/radio-group";
import { browserLanguage, t, UI_LANGUAGES, uiLocale } from "@/i18n";
import { notificationsSupported } from "@/lib/notify";
import { formatMinutes, isTopPlan, karaokeAllowed, PLAN_ORDER, planRank, usedMinutes, visualAllowed } from "@/lib/offer";
import type { LanguagePreference, ThemePreference } from "@/lib/preferences";
import { clearValues } from "@/lib/storage/transcripts";
import { useAuth } from "@/state/auth";
import { usePreferences } from "@/state/preferences";
import { useProject } from "@/state/project";

type TabId = "general" | "editing" | "account";
/** Onglet ↔ ancre de l'adresse (en français, comme les autres adresses du site). */
const TABS: { id: TabId; hash: string }[] = [
  { id: "general", hash: "general" },
  { id: "editing", hash: "montage" },
  { id: "account", hash: "compte" },
];

export default function Settings() {
  const [tab, setTab] = useState<TabId>("general");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // Onglet demandé par l'adresse (#compte…), y compris quand elle change sans recharger la page.
  useEffect(() => {
    const read = () => {
      const found = TABS.find((x) => x.hash === window.location.hash.slice(1));
      if (found) setTab(found.id);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  const choose = (id: TabId, focus = false) => {
    setTab(id);
    const hash = TABS.find((x) => x.id === id)!.hash;
    history.replaceState(null, "", `#${hash}`);
    if (focus) tabRefs.current[TABS.findIndex((x) => x.id === id)]?.focus();
  };

  // Flèches pour passer d'un onglet à l'autre (gauche/droite sur téléphone, haut/bas sur ordinateur).
  const onTabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = TABS.findIndex((x) => x.id === tab);
    const next = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (next !== undefined) {
      e.preventDefault();
      choose(TABS[(i + next + TABS.length) % TABS.length].id, true);
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      choose(TABS[e.key === "Home" ? 0 : TABS.length - 1].id, true);
    }
  };

  const header = (
    <header className="flex h-14 items-center gap-2 px-3 sm:px-5 lg:hidden">
      <MenuButton />
      <Logo small />
    </header>
  );

  return (
    <SidebarFrame header={header}>
      <main className="flex-1 animate-page-in px-4 pb-16 pt-6 sm:px-8 lg:pt-12">
        <div className="mx-auto w-full max-w-3xl">
          <h1 className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">{t.settings.title}</h1>

          <div className="mt-6 flex flex-col gap-6 md:mt-8 md:flex-row md:gap-10">
            <div
              role="tablist"
              aria-label={t.settings.title}
              aria-orientation="vertical"
              onKeyDown={onTabKey}
              className="-mx-1 flex shrink-0 gap-1 overflow-x-auto px-1 md:mx-0 md:w-44 md:flex-col md:overflow-visible md:px-0"
            >
              {TABS.map((x, i) => {
                const selected = tab === x.id;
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
                    aria-controls={`panel-${x.id}`}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => choose(x.id)}
                    className={`h-9 shrink-0 rounded-lg px-3 text-left text-sm font-medium transition-colors ${
                      selected ? "bg-raised text-fg" : "text-muted hover:bg-raised/60 hover:text-fg"
                    }`}
                  >
                    {t.settings.tabs[x.id]}
                  </button>
                );
              })}
            </div>

            <section
              role="tabpanel"
              id={`panel-${tab}`}
              aria-labelledby={`tab-${tab}`}
              key={tab}
              className="min-w-0 flex-1 animate-fade-in"
            >
              {tab === "general" && <GeneralPanel />}
              {tab === "editing" && <EditingPanel />}
              {tab === "account" && <AccountPanel />}
            </section>
          </div>
        </div>
      </main>
    </SidebarFrame>
  );
}

/** Une ligne de réglage : nom et explication à gauche, commande à droite (dessous sur téléphone). */
/** Délai avant qu'un bouton de confirmation réponde (évite la confirmation par un double clic). */
const CONFIRM_ARM_MS = 400;

function Row({
  label,
  hint,
  children,
  stack = false,
  id,
}: {
  label: string;
  hint?: ReactNode;
  children?: ReactNode;
  /** Commande sous le texte, sur toute la largeur (choix d'apparence…). */
  stack?: boolean;
  id?: string;
}) {
  return (
    <div
      className={`border-b border-line py-5 first:pt-0 last:border-b-0 ${
        stack ? "" : "flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-8"
      }`}
    >
      <div className="min-w-0">
        <h2 id={id} className="text-sm font-semibold text-fg">
          {label}
        </h2>
        {hint && <div className="mt-1 text-[13px] leading-relaxed text-muted">{hint}</div>}
      </div>
      {children && <div className={stack ? "mt-3" : "shrink-0"}>{children}</div>}
    </div>
  );
}

function GeneralPanel() {
  const { preferences, setPreference, languageLocked } = usePreferences();
  const detected = UI_LANGUAGES.find((l) => l.code === browserLanguage())?.label ?? "";

  const themes: { value: ThemePreference; label: string; icon: ReactNode }[] = [
    { value: "dark", label: t.settings.general.dark, icon: <IconMoon /> },
    { value: "light", label: t.settings.general.light, icon: <IconSun /> },
    { value: "system", label: t.settings.general.system, icon: <IconMonitor /> },
  ];

  return (
    <div>
      <Row
        label={t.settings.general.language}
        stack
        hint={
          <>
            {t.settings.general.languageHint}
            {languageLocked && <span className="mt-1 block text-warning">{t.settings.general.languageLocked}</span>}
          </>
        }
      >
        <div className="max-w-md">
          <Segmented<LanguagePreference>
            label={t.settings.general.language}
            value={preferences.language}
            onChange={(v) => setPreference("language", v)}
            options={[
              { value: "auto", label: t.settings.general.auto },
              ...UI_LANGUAGES.map((l) => ({ value: l.code, label: l.label })),
            ]}
          />
          {preferences.language === "auto" && (
            <p className="mt-2 text-xs text-subtle">{t.settings.general.autoHint(detected)}</p>
          )}
        </div>
      </Row>

      <Row label={t.settings.general.appearance} id="appearance-title" stack>
        <div role="radiogroup" aria-labelledby="appearance-title" onKeyDown={onRadioGroupKeyDown} className="grid max-w-md grid-cols-3 gap-3">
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

      <Row label={t.settings.general.motion} hint={t.settings.general.motionHint}>
        <Switch
          label={t.settings.general.motion}
          checked={preferences.motion === "reduce"}
          onChange={(on) => setPreference("motion", on ? "reduce" : "system")}
        />
      </Row>
    </div>
  );
}

/** Vignette d'apparence : une petite fenêtre (barre latérale + contenu) aux couleurs du thème. */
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

function EditingPanel() {
  const { preferences, setPreference } = usePreferences();
  const { offer } = useAuth();
  const karaokeOk = karaokeAllowed(offer);
  const visualOk = visualAllowed(offer);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("default");

  useEffect(() => {
    setPermission(notificationsSupported() ? Notification.permission : "unsupported");
  }, []);

  const toggleNotify = async (on: boolean) => {
    if (!on) return setPreference("notifyExport", false);
    if (!notificationsSupported()) return;
    // L'autorisation n'est demandée qu'au moment où l'utilisateur active l'option.
    const result = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
    setPermission(result);
    setPreference("notifyExport", result === "granted");
  };

  return (
    <div>
      <p className="mb-5 text-[13px] leading-relaxed text-subtle">{t.settings.editing.intro}</p>
      <Row label={t.settings.editing.silences} hint={t.settings.editing.silencesHint}>
        <Switch
          label={t.settings.editing.silences}
          checked={preferences.removeSilences}
          onChange={(on) => setPreference("removeSilences", on)}
        />
      </Row>
      {preferences.removeSilences && (
        <Row label={t.settings.editing.silencesMode} hint={t.settings.editing.silencesModeHint}>
          <div className="w-full sm:w-72">
            <Segmented
              label={t.settings.editing.silencesMode}
              options={(["light", "balanced", "strong"] as const).map((v) => ({ value: v, label: t.studio.tightenModes[v].label }))}
              value={preferences.tightenMode}
              onChange={(v) => setPreference("tightenMode", v)}
            />
          </div>
        </Row>
      )}
      <Row label={t.settings.editing.level} hint={t.settings.editing.levelHint}>
        <Switch
          label={t.settings.editing.level}
          checked={preferences.normalizeAudio}
          onChange={(on) => setPreference("normalizeAudio", on)}
        />
      </Row>
      <Row
        label={t.settings.editing.subtitles}
        hint={
          <>
            {t.settings.editing.subtitlesHint}
            {!karaokeOk && (
              <span className="mt-1 block text-subtle">{t.settings.editing.karaokeLocked}</span>
            )}
          </>
        }
      >
        <div className="w-full sm:w-72">
          <Segmented
            label={t.settings.editing.subtitles}
            options={(["classic", "karaoke", "viral"] as const).map((v) => ({ value: v, label: t.subtitles[v] }))}
            value={karaokeOk ? preferences.subtitleStyle : "classic"}
            disabled={!karaokeOk}
            onChange={(v) => setPreference("subtitleStyle", v)}
          />
        </div>
      </Row>
      <Row
        label={t.settings.editing.visual}
        hint={
          <>
            {t.settings.editing.visualHint}{" "}
            <Link href="/aide#analyse-visuelle" className="text-fg underline underline-offset-2 hover:text-accent">
              {t.composer.visualConsentMore}
            </Link>
            {!visualOk && <span className="mt-1 block text-subtle">{t.settings.editing.visualLocked}</span>}
          </>
        }
      >
        {/* Accord explicite : « on » seulement quand l'utilisateur l'active (jamais par défaut). */}
        <Switch
          label={t.settings.editing.visual}
          checked={visualOk && preferences.visualAnalysis === "on"}
          disabled={!visualOk}
          onChange={(on) => setPreference("visualAnalysis", on ? "on" : "off")}
        />
      </Row>
      <Row
        label={t.settings.editing.notify}
        hint={
          <>
            {t.settings.editing.notifyHint}
            {permission === "denied" && <span className="mt-1 block text-warning">{t.settings.editing.notifyDenied}</span>}
            {permission === "unsupported" && <span className="mt-1 block text-subtle">{t.settings.editing.notifyUnsupported}</span>}
          </>
        }
      >
        <Switch
          label={t.settings.editing.notify}
          checked={preferences.notifyExport && permission === "granted"}
          disabled={permission === "unsupported" || permission === "denied"}
          onChange={(on) => void toggleNotify(on)}
        />
      </Row>
    </div>
  );
}

function AccountPanel() {
  const { status, user, offer, available, requireAccount, signOut } = useAuth();
  const { busy } = useProject();
  const [clearing, setClearing] = useState<"idle" | "confirm" | "done" | "failed">("idle");
  /**
   * « Confirmer » apparaît à la place exacte d'« Effacer » : un double clic effaçait sans
   * confirmation. Il ne répond qu'après un court instant (audit du 15/11/2026).
   */
  const confirmShownAt = useRef(0);
  const askClear = () => {
    confirmShownAt.current = performance.now();
    setClearing("confirm");
  };

  const clear = async () => {
    if (performance.now() - confirmShownAt.current < CONFIRM_ARM_MS) return;
    setClearing((await clearValues()) ? "done" : "failed");
  };

  const dataRow = (
    <Row
      label={t.settings.account.data}
      hint={
        <>
          {t.settings.account.dataHint}
          {clearing === "confirm" && <span className="mt-1 block text-warning">{t.settings.account.clearConfirmHint}</span>}
          {clearing === "done" && (
            <span role="status" className="mt-1 flex items-center gap-1 text-success">
              <IconCheck className="h-3.5 w-3.5" /> {t.settings.account.clearDone}
            </span>
          )}
          {clearing === "failed" && <span role="alert" className="mt-1 block text-danger">{t.settings.account.clearFailed}</span>}
        </>
      }
    >
      {clearing === "confirm" ? (
        // Focus sur « Annuler » (Entrée n'efface pas par mégarde) ; Échap annule.
        <div
          className="flex gap-2"
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.preventDefault();
            setClearing("idle");
          }}
        >
          <button type="button" autoFocus onClick={() => setClearing("idle")} className={button("ghost", "sm")}>
            {t.common.cancel}
          </button>
          <button type="button" onClick={() => void clear()} className={button("secondary", "sm", "text-danger")}>
            {t.settings.account.clearConfirm}
          </button>
        </div>
      ) : (
        <button type="button" onClick={askClear} className={button("secondary", "sm")}>
          {t.settings.account.clear}
        </button>
      )}
    </Row>
  );

  if (status === "loading") return null;

  if (status !== "signed-in" || !user) {
    return (
      <div>
        <div className="mb-6 rounded-2xl border border-dashed border-line p-5">
          <h2 className="font-display text-base font-bold tracking-tight">{t.settings.account.signedOutTitle}</h2>
          <p className="mt-1 text-[13px] leading-relaxed text-muted">{t.settings.account.signedOutText}</p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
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
        {dataRow}
      </div>
    );
  }

  const used = offer ? Math.min(usedMinutes(offer), offer.monthlyMinutes) : 0;
  /** Offre suivante, proposée par le bouton de mise à niveau. */
  const nextPlan = PLAN_ORDER[Math.min(PLAN_ORDER.length - 1, planRank(offer?.plan) + 1)];
  const ratio = offer && offer.monthlyMinutes > 0 ? used / offer.monthlyMinutes : 0;
  const tone = ratio >= 1 ? "bg-danger" : ratio >= 0.8 ? "bg-warning" : "bg-accent";
  const reset = offer ? new Date(offer.resetsAt).toLocaleDateString(uiLocale(), { day: "numeric", month: "long" }) : "";

  return (
    <div>
      <Row label={t.settings.account.email}>
        <span className="block max-w-[260px] truncate text-sm text-muted" title={user.email}>
          {user.email}
        </span>
      </Row>

      <Row
        label={t.settings.account.plan}
        stack
        hint={offer?.developer ? t.settings.account.developer : undefined}
      >
        {offer ? (
          <div className="rounded-xl border border-line p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="font-display text-lg font-bold tracking-tight">{t.offers.planName(offer.plan, offer.planName)}</span>
              {isTopPlan(offer) ? (
                <span className="text-[13px] text-muted">{t.offers.topPlan}</span>
              ) : (
                <Link href="/offres" className={button("primary", "sm")}>
                  {t.offers.upgradeTo(t.offers.planName(nextPlan, nextPlan))}
                </Link>
              )}
            </div>
            <p className="mt-3 flex flex-wrap justify-between gap-x-4 gap-y-1 text-[13px]">
              <span className="text-fg">{t.settings.account.usage(formatMinutes(used), formatMinutes(offer.monthlyMinutes))}</span>
              <span className="text-subtle">{t.settings.account.resets(reset)}</span>
            </p>
            <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-raised">
              <span className={`block h-full rounded-full ${tone}`} style={{ width: `${Math.max(2, ratio * 100)}%` }} />
            </span>
            <p className="mt-2 flex flex-wrap justify-between gap-x-4 gap-y-1 text-[13px] text-muted">
              <span>{t.settings.account.videos(Math.min(offer.analysesUsed, offer.analysesPerMonth), offer.analysesPerMonth)}</span>
              {offer.aiSearchesPerMonth > 0 && (
                <span>{t.settings.account.searches(Math.min(offer.aiSearchesUsed, offer.aiSearchesPerMonth), offer.aiSearchesPerMonth)}</span>
              )}
              {offer.visualAnalysesPerMonth > 0 && (
                <span>
                  {t.settings.account.visual(Math.min(offer.visualAnalysesUsed, offer.visualAnalysesPerMonth), offer.visualAnalysesPerMonth)}
                </span>
              )}
            </p>
          </div>
        ) : (
          <span className="block h-[104px] rounded-xl border border-line" aria-hidden="true" />
        )}
      </Row>

      <Row label={t.common.signOut} hint={t.settings.account.signOutHint}>
        <button type="button" disabled={busy} onClick={() => void signOut("local")} className={button("secondary", "sm")}>
          {t.common.signOut}
        </button>
      </Row>
      <Row label={t.settings.account.signOutAll} hint={t.settings.account.signOutAllHint}>
        <button type="button" disabled={busy} onClick={() => void signOut("global")} className={button("secondary", "sm")}>
          {t.settings.account.signOutAll}
        </button>
      </Row>

      {dataRow}

      {/* Profil, statistiques et suppression du compte : sur la page Profil (pas en double ici). */}
      <Row label={t.settings.account.profile} hint={t.settings.account.profileHint}>
        <Link href="/profil#compte" className={button("secondary", "sm")}>
          {t.settings.account.openProfile}
        </Link>
      </Row>
    </div>
  );
}
