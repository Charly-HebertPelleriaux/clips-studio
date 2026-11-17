"use client";

/**
 * Page « Profil » (menu du compte › Profil) : l'espace personnel.
 *
 * - En-tête : photo, nom, pseudo, biographie, offre, ancienneté et niveau ; « Modifier le profil »
 *   ouvre la modification à sa place (ProfileEditor), avec aperçu.
 * - Statistiques : calculées par la base à partir de la consommation enregistrée par les fonctions
 *   serveur (mes_statistiques) ; rien n'est calculé à partir de ce que le navigateur affirme, sauf
 *   les clips exportés (export fait dans le navigateur), présentés comme tels.
 * - Distinctions et niveau : attribués par la base, automatiquement. Le niveau = nombre de distinctions.
 * - Chronologie : quelques dates marquantes (pas un second historique des projets).
 * - Compte : adresse, offre (gérée dans Paramètres), date de création, suppression définitive.
 *
 * Adresse : /profil ; /profil#compte mène directement à la gestion du compte.
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Logo from "@/components/Logo";
import SidebarFrame, { MenuButton } from "@/components/layout/SidebarFrame";
import { button } from "@/components/ui/button";
import { IconArrowRight, IconCheck, IconPencil, IconSpinner, IconUser } from "@/components/ui/icons";
import { t, uiLocale } from "@/i18n";
import { fetchStats, ProfileError } from "@/lib/cloud-profile";
import {
  accentColor,
  EMPTY_PROFILE,
  levelFor,
  momentsPerAnalysis,
  profileInitial,
  profileLabel,
  timelineFor,
  timeSavedSeconds,
  type Badge,
  type ProfileStats,
} from "@/lib/profile";
import { useAuth } from "@/state/auth";
import { useProfile } from "@/state/profile";
import { useProject } from "@/state/project";
import Avatar from "./Avatar";
import BadgeGlyph from "./BadgeGlyph";
import DeleteAccount from "./DeleteAccount";
import ProfileEditor from "./ProfileEditor";

/** Événements de la chronologie montrés avant « Afficher plus ». */
const TIMELINE_SHOWN = 5;

const longDate = (ms: number) => new Date(ms).toLocaleDateString(uiLocale(), { day: "numeric", month: "long", year: "numeric" });
const monthYear = (ms: number) => new Date(ms).toLocaleDateString(uiLocale(), { month: "long", year: "numeric" });
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const count = (n: number) => n.toLocaleString(uiLocale());
function hm(seconds: number) {
  const total = Math.max(0, Math.round(seconds / 60));
  return t.profile.hm(Math.floor(total / 60), total % 60);
}

type StatsState = { status: "loading" } | { status: "ready"; data: ProfileStats } | { status: "error"; message: string };

export default function ProfilePage() {
  const tp = t.profile;
  const { status: account, user, offer, requireAccount } = useAuth();
  const { history, historySync } = useProject();
  const profileState = useProfile();
  const [stats, setStats] = useState<StatsState>({ status: "loading" });
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const userId = account === "signed-in" ? (user?.id ?? null) : null;

  const loadStats = useCallback(() => {
    setStats({ status: "loading" });
    fetchStats()
      .then((data) => setStats({ status: "ready", data }))
      .catch((e) => setStats({ status: "error", message: e instanceof ProfileError ? e.message : tp.errors.generic }));
  }, [tp]);

  useEffect(() => {
    if (userId) loadStats();
  }, [userId, loadStats]);

  // Message de confirmation : visible quelques secondes.
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  // Arrivée avec une ancre (/profil#compte) : la partie s'affiche une fois la page dessinée.
  const ready = stats.status !== "loading" && profileState.status !== "loading";
  useEffect(() => {
    if (!ready) return;
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (id) document.getElementById(id)?.scrollIntoView();
  }, [ready]);

  const header = (
    <header className="flex h-14 items-center gap-2 px-3 sm:px-5 lg:hidden">
      <MenuButton />
      <Logo small />
    </header>
  );

  // ---------- Sans compte ----------
  if (account !== "signed-in" || !user) {
    return (
      <SidebarFrame header={header}>
        <main className="grid flex-1 place-items-center px-6 py-20">
          {account === "loading" ? (
            <IconSpinner className="h-5 w-5 text-muted" />
          ) : (
            <div className="max-w-sm text-center">
              <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl border border-line bg-surface text-muted">
                <IconUser className="h-5 w-5" />
              </span>
              <h1 className="mt-5 font-display text-xl font-bold tracking-tight">{tp.gateTitle}</h1>
              <p className="mt-2 text-[15px] leading-relaxed text-muted">{tp.gateText}</p>
              <button type="button" onClick={() => requireAccount(tp.gateText)} className={button("primary", "lg", "mt-7")}>
                {t.common.signIn}
              </button>
            </div>
          )}
        </main>
      </SidebarFrame>
    );
  }

  const profile = profileState.profile ?? EMPTY_PROFILE;
  const data = stats.status === "ready" ? stats.data : null;
  const earned = data ? data.badges.filter((b) => b.achievedAt !== null).length : 0;
  const level = levelFor(earned);
  const joinedAt = profile.createdAt ?? data?.memberSince ?? null;
  const planName = offer ? t.offers.planName(offer.plan, offer.planName) : null;
  const exported = history.reduce((n, p) => n + (p.exportedCount || 0), 0);

  return (
    <SidebarFrame header={header}>
      <main className="flex-1 animate-page-in px-4 pb-20 pt-6 sm:px-8 lg:pt-12">
        <div className="mx-auto w-full max-w-4xl">
          {/* ---------- Identité ---------- */}
          {editing ? (
            <ProfileEditor
              userId={user.id}
              email={user.email}
              profile={profile}
              avatarUrl={profileState.avatarUrl}
              onDone={(saved) => {
                setEditing(false);
                if (!saved) return;
                profileState.apply(saved.profile, { url: saved.avatarUrl });
                setNotice(saved.message);
              }}
            />
          ) : (
            <section aria-labelledby="profile-title">
              <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                <Avatar
                  url={profileState.avatarUrl}
                  initial={profileInitial(profile, user.email)}
                  accent={profile.accent}
                  ring
                  className="h-20 w-20 text-2xl"
                />
                <div className="min-w-0 flex-1">
                  <h1 id="profile-title" className="truncate font-display text-3xl font-extrabold tracking-tight sm:text-4xl">
                    {profileLabel(profile, user.email)}
                  </h1>
                  <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted">
                    {profile.username && profile.displayName && <span className="text-fg/80">@{profile.username}</span>}
                    {profile.username && profile.displayName && <Dot />}
                    {planName && (
                      <>
                        <span>{t.menu.planLine(planName)}</span>
                        <Dot />
                      </>
                    )}
                    {joinedAt !== null && <span>{tp.memberSince(monthYear(joinedAt))}</span>}
                  </p>
                  {profile.bio && <p className="mt-2.5 max-w-xl text-[15px] leading-relaxed text-fg/90">{profile.bio}</p>}
                </div>
                <button
                  type="button"
                  disabled={profileState.status === "loading"}
                  onClick={() => {
                    setNotice(null);
                    setEditing(true);
                  }}
                  className={button("secondary", "sm", "self-start sm:self-center")}
                >
                  <IconPencil className="h-3.5 w-3.5" />
                  {tp.edit}
                </button>
              </div>

              {/* Niveau : discret, sous l'identité. */}
              {data && (
                <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2">
                  <span className="text-[13px] font-semibold text-fg">{tp.level(level.number, tp.levels[level.id])}</span>
                  <span className="block h-1 w-32 overflow-hidden rounded-full bg-raised" aria-hidden="true">
                    <span
                      className="block h-full rounded-full transition-[width] duration-500"
                      style={{ width: `${Math.max(4, level.progress * 100)}%`, background: accentColor(profile.accent) }}
                    />
                  </span>
                  <span className="text-[12.5px] text-subtle">
                    {level.next ? tp.levelNext(level.next.missing, tp.levels[level.next.id]) : tp.levelTop}
                  </span>
                </div>
              )}

              {profileState.status === "error" && (
                <p role="alert" className="mt-4 text-[13px] text-danger">
                  {profileState.error}{" "}
                  <button type="button" onClick={() => void profileState.reload()} className="font-semibold underline underline-offset-2">
                    {tp.retry}
                  </button>
                </p>
              )}
            </section>
          )}

          {notice && (
            <p role="status" className="mt-4 flex items-center gap-1.5 text-[13px] text-success animate-fade-in">
              <IconCheck className="h-3.5 w-3.5" />
              {notice}
            </p>
          )}

          {/* ---------- Statistiques, distinctions, chronologie ---------- */}
          {stats.status === "loading" ? (
            <p className="mt-14 flex items-center gap-2 text-sm text-muted">
              <IconSpinner className="h-4 w-4" />
              {t.common.loading}
            </p>
          ) : stats.status === "error" ? (
            <div role="alert" className="mt-14 rounded-xl border border-danger/40 bg-danger/10 p-4 text-sm">
              <p className="font-semibold text-fg">{tp.loadError}</p>
              <p className="mt-1 text-xs text-muted">{stats.message}</p>
              <button type="button" onClick={loadStats} className={button("secondary", "sm", "mt-3")}>
                {tp.retry}
              </button>
            </div>
          ) : (
            <>
              <StatsSection data={stats.data} exported={historySync === "loading" ? null : exported} />
              <BadgesSection badges={stats.data.badges} accent={profile.accent} />
              <TimelineSection data={stats.data} joinedAt={joinedAt} accent={profile.accent} />
            </>
          )}

          {/* ---------- Compte ---------- */}
          <section id="compte" aria-labelledby="account-title" className="mt-16 scroll-mt-8">
            <SectionTitle id="account-title" title={tp.account.title} />
            <div className="mt-4 divide-y divide-line border-y border-line">
              <Row label={tp.account.email}>
                <span className="block max-w-[260px] truncate text-sm text-muted" title={user.email}>
                  {user.email}
                </span>
              </Row>
              <Row label={tp.account.plan}>
                <span className="flex items-center gap-3 text-sm text-muted">
                  {planName ?? "…"}
                  <Link href="/parametres#compte" className="font-semibold text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg">
                    {tp.account.manage}
                  </Link>
                </span>
              </Row>
              {joinedAt !== null && (
                <Row label={tp.account.created}>
                  <span className="text-sm text-muted">{longDate(joinedAt)}</span>
                </Row>
              )}
              <Row label={tp.account.settings} hint={tp.account.settingsHint}>
                <Link href="/parametres" className={button("secondary", "sm")}>
                  {tp.account.openSettings}
                </Link>
              </Row>
              <DeleteAccount userId={user.id} email={user.email} />
            </div>
          </section>
        </div>
      </main>
    </SidebarFrame>
  );
}

// ---------- Morceaux de page ----------

function Dot() {
  return <span aria-hidden="true" className="h-0.5 w-0.5 rounded-full bg-subtle" />;
}

function SectionTitle({ id, title, aside, hint }: { id: string; title: string; aside?: ReactNode; hint?: string }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-4">
        <h2 id={id} className="font-display text-xl font-bold tracking-tight">
          {title}
        </h2>
        {aside && <span className="text-[13px] tabular-nums text-subtle">{aside}</span>}
      </div>
      {hint && <p className="mt-1 max-w-2xl text-[14px] leading-relaxed text-muted">{hint}</p>}
    </div>
  );
}

/** Ligne libellé / valeur, comme dans les Paramètres. */
function Row({ label, hint, children }: { label: string; hint?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-8">
      <div className="min-w-0">
        <h3 className="text-sm font-semibold text-fg">{label}</h3>
        {hint && <div className="mt-1 text-[13px] leading-relaxed text-muted">{hint}</div>}
      </div>
      {children && <div className="shrink-0">{children}</div>}
    </div>
  );
}

function StatsSection({ data, exported }: { data: ProfileStats; exported: number | null }) {
  const ts = t.profile.stats;
  const none = data.analyses === 0;
  const pace = momentsPerAnalysis(data);
  const partial = data.analysesMeasured > 0 && data.analysesMeasured < data.analyses;

  const big: { label: string; value: string; hint: string }[] = [
    { label: ts.analyses, value: count(data.analyses), hint: ts.analysesHint },
    {
      label: ts.moments,
      value: data.analysesMeasured > 0 || none ? count(data.moments) : "—",
      hint: partial ? ts.momentsPartial(data.analysesMeasured) : ts.momentsHint,
    },
    { label: ts.duration, value: hm(data.transcribedSeconds), hint: ts.durationHint },
    { label: ts.saved, value: none ? hm(0) : t.profile.approx(hm(timeSavedSeconds(data))), hint: ts.savedHint },
  ];

  const bestMonth = data.bestMonth
    ? cap(new Date(Number(data.bestMonth.month.slice(0, 4)), Number(data.bestMonth.month.slice(5, 7)) - 1, 1).toLocaleDateString(uiLocale(), { month: "long", year: "numeric" }))
    : null;

  const journey: { label: string; value: string | null; detail?: string; locked: string }[] = [
    {
      label: ts.first,
      value: data.firstAnalysisAt !== null ? longDate(data.firstAnalysisAt) : null,
      locked: ts.lockedFirst,
    },
    {
      label: ts.days,
      value: data.activeDays > 0 ? ts.daysValue(data.activeDays) : null,
      locked: ts.lockedFirst,
    },
    {
      label: ts.streak,
      value: data.longestStreak >= 2 ? ts.streakValue(data.longestStreak) : null,
      detail: data.currentStreak >= 2 ? ts.streakNow(data.currentStreak) : undefined,
      locked: none ? ts.lockedFirst : ts.lockedStreak,
    },
    {
      label: ts.record,
      value: data.bestAnalysis ? ts.recordValue(data.bestAnalysis.moments) : null,
      detail: data.bestAnalysis ? ts.on(longDate(data.bestAnalysis.at)) : undefined,
      locked: none ? ts.lockedFirst : ts.lockedMeasured,
    },
    {
      label: ts.month,
      value: bestMonth,
      detail: data.bestMonth ? ts.monthValue(data.bestMonth.analyses) : undefined,
      locked: ts.lockedFirst,
    },
    {
      label: ts.pace,
      value: pace !== null ? ts.paceValue(pace.toLocaleString(uiLocale())) : null,
      locked: none ? ts.lockedFirst : ts.lockedMeasured,
    },
    {
      label: ts.longest,
      value: data.longestVideo ? hm(data.longestVideo.seconds) : null,
      detail: data.longestVideo ? ts.on(longDate(data.longestVideo.at)) : undefined,
      locked: none ? ts.lockedFirst : ts.lockedMeasured,
    },
    {
      label: ts.exported,
      value: exported === null ? "…" : exported > 0 ? count(exported) : null,
      detail: ts.exportedHint,
      locked: ts.lockedExport,
    },
    {
      label: ts.searches,
      value: data.searches > 0 ? ts.searchesValue(data.searches) : null,
      locked: ts.lockedSearch,
    },
  ];

  return (
    <section id="statistiques" aria-labelledby="stats-title" className="mt-14 scroll-mt-8">
      <SectionTitle id="stats-title" title={ts.title} hint={ts.intro} />

      <dl className="mt-6 grid grid-cols-2 border-y border-line lg:grid-cols-4">
        {big.map((s, i) => (
          <div
            key={s.label}
            className={`py-5 pr-4 ${i % 2 === 1 ? "border-l border-line pl-4 lg:pl-5" : i > 0 ? "lg:border-l lg:border-line lg:pl-5" : ""} ${
              i >= 2 ? "border-t border-line lg:border-t-0" : ""
            }`}
          >
            <dt className="text-[13px] font-medium text-muted">{s.label}</dt>
            <dd className="mt-1.5 font-display text-3xl font-extrabold tabular-nums tracking-tight">{s.value}</dd>
            <dd className="mt-0.5 text-[12px] text-subtle">{s.hint}</dd>
          </div>
        ))}
      </dl>

      {none && (
        <Link href="/" className={button("primary", "md", "mt-6")}>
          {t.profile.firstAnalysisCta}
          <IconArrowRight className="h-4 w-4" />
        </Link>
      )}

      <h3 className="mt-10 text-sm font-semibold text-fg">{ts.journey}</h3>
      {/* Avant la première analyse : une seule phrase plutôt qu'une liste de cases vides. */}
      {none ? (
        <p className="mt-2 max-w-xl text-[13.5px] leading-relaxed text-subtle">{ts.journeyEmpty}</p>
      ) : (
      <dl className="mt-2 grid gap-x-12 sm:grid-cols-2">
        {journey.map((j) => (
          <div key={j.label} className="flex items-start justify-between gap-4 border-b border-line py-3.5">
            <dt className="text-[13.5px] text-muted">{j.label}</dt>
            <dd className="text-right">
              {j.value !== null ? (
                <>
                  <span className="block text-[14px] font-semibold text-fg">{j.value}</span>
                  {j.detail && <span className="block text-[12px] text-subtle">{j.detail}</span>}
                </>
              ) : (
                <span className="block max-w-[220px] text-[12.5px] leading-snug text-subtle">{j.locked}</span>
              )}
            </dd>
          </div>
        ))}
      </dl>
      )}

      <details className="group mt-5">
        <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 text-[13px] font-medium text-muted transition-colors hover:text-fg [&::-webkit-details-marker]:hidden">
          <IconArrowRight className="h-3.5 w-3.5 transition-transform group-open:rotate-90" />
          {ts.method}
        </summary>
        <ul className="mt-3 max-w-2xl space-y-2 text-[13.5px] leading-relaxed text-muted">
          {ts.methodItems.map((item) => (
            <li key={item} className="flex gap-2.5">
              <span aria-hidden="true" className="mt-[0.6em] h-1 w-1 shrink-0 rounded-full bg-subtle" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}

/** Valeur et seuil d'une distinction, dans l'unité qui parle (heures pour le marathon). */
function badgeProgress(b: Badge): { value: number; threshold: number; unit: string } {
  if (b.id === "marathon") return { value: Math.floor(b.value / 3600), threshold: Math.round(b.threshold / 3600), unit: " h" };
  return { value: b.value, threshold: b.threshold, unit: "" };
}

function BadgesSection({ badges, accent }: { badges: Badge[]; accent: string | null }) {
  const tb = t.profile.badges;
  const color = accentColor(accent);
  const earned = badges.filter((b) => b.achievedAt !== null).length;
  return (
    <section id="distinctions" aria-labelledby="badges-title" className="mt-16 scroll-mt-8">
      <SectionTitle id="badges-title" title={tb.title} aside={tb.count(earned, badges.length)} hint={tb.intro} />
      <ul className="mt-6 grid grid-cols-2 gap-x-6 gap-y-7 sm:grid-cols-3 lg:grid-cols-5">
        {badges.map((b) => {
          const got = b.achievedAt !== null;
          const p = badgeProgress(b);
          const item = tb.items[b.id];
          return (
            <li key={b.id} className="min-w-0">
              <span
                className={`grid h-11 w-11 place-items-center rounded-full ${got ? "" : "border border-dashed border-line-strong text-subtle"}`}
                style={got ? { color, background: `color-mix(in srgb, ${color} 16%, transparent)` } : undefined}
              >
                <BadgeGlyph id={b.id} />
              </span>
              <p className={`mt-2.5 text-[13.5px] font-semibold leading-snug ${got ? "text-fg" : "text-muted"}`}>{item.name}</p>
              <p className="mt-0.5 text-[12.5px] leading-snug text-subtle">{item.text}</p>
              {got ? (
                <p className="mt-1.5 text-[12px] text-muted">{tb.obtained(longDate(b.achievedAt!))}</p>
              ) : (
                <div className="mt-2" aria-label={`${count(Math.min(p.value, p.threshold))}${p.unit} / ${count(p.threshold)}${p.unit}`}>
                  <span aria-hidden="true" className="block h-1 w-full max-w-[120px] overflow-hidden rounded-full bg-raised">
                    <span className="block h-full rounded-full bg-line-strong" style={{ width: `${Math.min(100, (p.value / p.threshold) * 100)}%` }} />
                  </span>
                  <span aria-hidden="true" className="mt-1 block text-[11.5px] tabular-nums text-subtle">
                    {count(Math.min(p.value, p.threshold))}
                    {p.unit} / {count(p.threshold)}
                    {p.unit}
                  </span>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function TimelineSection({ data, joinedAt, accent }: { data: ProfileStats; joinedAt: number | null; accent: string | null }) {
  const tt = t.profile.timeline;
  const [all, setAll] = useState(false);
  const events = useMemo(() => timelineFor(data, joinedAt), [data, joinedAt]);
  if (events.length === 0) return null;
  const shown = all ? events : events.slice(0, TIMELINE_SHOWN);
  const color = accentColor(accent);
  return (
    <section id="chronologie" aria-labelledby="timeline-title" className="mt-16 scroll-mt-8">
      <SectionTitle id="timeline-title" title={tt.title} />
      <ol className="relative mt-5 space-y-4 border-l border-line pl-5">
        {shown.map((e) => {
          const label =
            e.kind === "joined" ? tt.joined : e.kind === "first-analysis" ? tt.firstAnalysis : tt.badge(t.profile.badges.items[e.badge].name);
          return (
            <li key={`${e.kind}-${e.kind === "badge" ? e.badge : ""}-${e.at}`} className="relative">
              <span
                aria-hidden="true"
                className="absolute -left-[25px] top-[7px] h-2 w-2 rounded-full ring-4 ring-canvas"
                style={{ background: e.kind === "badge" ? color : "var(--line-strong)" }}
              />
              <p className="flex flex-wrap items-baseline justify-between gap-x-4 text-[14px]">
                <span className="text-fg">{label}</span>
                <time dateTime={new Date(e.at).toISOString()} className="text-[12.5px] tabular-nums text-subtle">
                  {longDate(e.at)}
                </time>
              </p>
            </li>
          );
        })}
      </ol>
      {events.length > TIMELINE_SHOWN && (
        <button type="button" onClick={() => setAll((a) => !a)} className={button("ghost", "sm", "mt-3 -ml-3")}>
          {all ? tt.less : tt.more(events.length - TIMELINE_SHOWN)}
        </button>
      )}
    </section>
  );
}
