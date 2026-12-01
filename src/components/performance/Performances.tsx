"use client";

/**
 * Page « Performances » : l'utilisateur recopie les chiffres de ses clips exportés une fois publiés,
 * puis voit ses clips classés du plus vu au moins vu, sur une plateforme à la fois.
 * Une seule phrase dit si la note prédit les vues (lib/performance-stats.ts, jamais présenté comme une cause).
 *
 * Adresse : /performances, avec en option ?projet=<id> (filtrer un projet), &clip=<id> (ouvrir
 * la saisie de ce clip) et &plateforme=tiktok|instagram|youtube|other.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Logo from "@/components/Logo";
import SidebarFrame, { MenuButton } from "@/components/layout/SidebarFrame";
import { button } from "@/components/ui/button";
import { IconChart, IconCheck, IconFilm, IconPlus, IconSpinner } from "@/components/ui/icons";
import ProgressBar from "@/components/ui/ProgressBar";
import Segmented from "@/components/ui/Segmented";
import { t } from "@/i18n";
import type { Clip } from "@/lib/edit-plan";
import {
  ageDays,
  clipLabel,
  clipSnapshot,
  entryKey,
  isPlatform,
  MIN_AGE_DAYS,
  momentForClip,
  PLATFORMS,
  type PerformanceEntry,
  type Platform,
} from "@/lib/performance";
import {
  MIN_CLIPS_WEIGHTS,
  MIN_PROJECTS_WEIGHTS,
  scoreAssociation,
  standing,
  studyAllPlatforms,
  type Association,
} from "@/lib/performance-stats";
import { CRITERIA } from "@/lib/ai/editorial";
import Switch from "@/components/ui/Switch";
import { usePreferences } from "@/state/preferences";
import { exportedClips, projectTitle, type ProjectRecord } from "@/lib/project-history";
import { useAuth } from "@/state/auth";
import { usePerformances } from "@/state/usePerformances";
import { usePresence } from "@/state/usePresence";
import { useProject } from "@/state/project";
import PerformanceForm, { type FormTarget } from "./PerformanceForm";
import { formatCount, formatRatio } from "./format";

export default function Performances() {
  const tp = t.performance;
  const { status: account, requireAccount } = useAuth();
  const { history, historySync } = useProject();
  const { entries, status, error, reload, save, remove, moments } = usePerformances(history);

  const [view, setView] = useState<"ranking" | "study">("ranking");
  const [platform, setPlatform] = useState<Platform>("tiktok");
  const [projectFilter, setProjectFilter] = useState<string | null>(null);

  // ---------- Fenêtre de saisie ----------
  const [target, setTarget] = useState<FormTarget | null>(null);
  const shownTarget = useRef<FormTarget | null>(null);
  if (target) shownTarget.current = target;
  const form = usePresence(target !== null);

  const existingFor = useCallback(
    (projectId: string, clipId: string) =>
      Object.fromEntries(
        entries.filter((e) => e.projectId === projectId && e.clipId === clipId).map((e) => [e.platform, e]),
      ) as FormTarget["existing"],
    [entries],
  );

  /** Saisie pour un clip de l'historique : la note vient du moment analysé dans ce navigateur. */
  const targetForClip = useCallback(
    (p: ProjectRecord, clip: Clip, index: number): FormTarget => {
      const moment = momentForClip(clip, moments[p.id] ?? []);
      return {
        projectId: p.id,
        clipId: clip.id,
        snapshot: clipSnapshot(clip, { projectTitle: projectTitle(p), number: index + 1, moment }),
        existing: existingFor(p.id, clip.id),
      };
    },
    [moments, existingFor],
  );

  // ---------- Adresse : projet, clip et plateforme demandés ----------
  const applied = useRef(false);
  useEffect(() => {
    if (applied.current || status !== "ready" || historySync === "loading") return;
    applied.current = true;
    const q = new URLSearchParams(window.location.search);
    const wanted = q.get("plateforme");
    if (isPlatform(wanted)) setPlatform(wanted);
    else if (entries.length > 0) {
      // Plateforme la plus renseignée.
      const counts = PLATFORMS.map((p) => [p, entries.filter((e) => e.platform === p).length] as const);
      setPlatform(counts.sort((a, b) => b[1] - a[1])[0][0]);
    }
    const project = history.find((p) => p.id === q.get("projet"));
    if (project) setProjectFilter(project.id);
    const index = project ? project.clips.findIndex((c) => c.id === q.get("clip")) : -1;
    if (project && index >= 0) setTarget(targetForClip(project, project.clips[index], index));
  }, [status, historySync, history, entries, targetForClip]);

  // ---------- Données de la plateforme choisie ----------
  /** Clips publiés, du plus vu au moins vu. */
  const ranked = useMemo(
    () =>
      entries
        .filter((e) => e.platform === platform && (!projectFilter || e.projectId === projectFilter))
        .sort((a, b) => b.views - a.views),
    [entries, platform, projectFilter],
  );
  const maxViews = ranked[0]?.views ?? 0;
  const scoreLink = useMemo(() => scoreAssociation(entries, platform, "views"), [entries, platform]);

  /** Clips exportés sans chiffres sur cette plateforme. */
  const todo = useMemo(
    () =>
      history
        .filter((p) => !projectFilter || p.id === projectFilter)
        .flatMap((project) =>
          exportedClips(project)
            .filter((clip) => !entries.some((e) => e.projectId === project.id && e.clipId === clip.id && e.platform === platform))
            .map((clip) => {
              const index = project.clips.indexOf(clip);
              const moment = momentForClip(clip, moments[project.id] ?? []);
              return { project, clip, index, label: clipLabel(clip, moment, index + 1), score: moment?.score ?? null };
            }),
        ),
    [history, entries, platform, projectFilter, moments],
  );
  const anyExported = history.some((p) => exportedClips(p).length > 0);

  const header = (
    <header className="flex h-14 items-center gap-2 px-3 sm:px-5 lg:hidden">
      <MenuButton />
      <Logo small />
    </header>
  );

  // ---------- Sans compte ----------
  if (account !== "signed-in") {
    return (
      <SidebarFrame header={header}>
        <main className="grid flex-1 place-items-center px-6 py-20">
          {account === "loading" ? (
            <IconSpinner className="h-5 w-5 text-muted" />
          ) : (
            <div className="max-w-sm text-center">
              <span className="mx-auto grid h-12 w-12 place-items-center rounded-card border border-line bg-surface text-muted">
                <IconChart className="h-5 w-5" />
              </span>
              <h1 className="mt-5 font-display text-heading-sm font-semibold tracking-tight">{tp.gateTitle}</h1>
              <p className="mt-2 text-lead leading-relaxed text-muted">{tp.gateText}</p>
              <button type="button" onClick={() => requireAccount(tp.gateText)} className={button("primary", "lg", "mt-7")}>
                {t.common.signIn}
              </button>
            </div>
          )}
        </main>
      </SidebarFrame>
    );
  }

  const filterProject = projectFilter ? history.find((p) => p.id === projectFilter) : null;
  const platformName = tp.platforms[platform];

  return (
    <SidebarFrame header={header}>
      <main className="flex-1 animate-page-in px-4 pb-16 pt-6 sm:px-8 lg:pt-12">
        <div className="mx-auto w-full max-w-6xl">
          <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
            <div>
              <h1 className="font-display text-title font-bold tracking-tight">{tp.title}</h1>
              <p className="mt-2 text-lead text-muted">{tp.intro}</p>
            </div>
            <div className="w-full sm:w-64">
              <Segmented
                label={tp.viewLabel}
                options={[
                  { value: "ranking" as const, label: tp.views.ranking },
                  { value: "study" as const, label: tp.views.study },
                ]}
                value={view}
                onChange={setView}
              />
            </div>
          </div>

          {filterProject && (
            <p className="mt-4 flex items-center gap-2 text-ui text-muted">
              {tp.filteredOn(projectTitle(filterProject))}
              <button type="button" onClick={() => setProjectFilter(null)} className={button("ghost", "sm")}>
                {tp.showAll}
              </button>
            </p>
          )}

          {status === "loading" ? (
            <p className="mt-10 flex items-center gap-2 text-body text-muted">
              <IconSpinner className="h-4 w-4" />
              {t.common.loading}
            </p>
          ) : status === "error" ? (
            <div role="alert" className="mt-8 rounded-field border border-danger/40 bg-danger/10 p-4 text-body">
              <p className="font-semibold text-fg">{tp.loadError}</p>
              <p className="mt-1 text-caption text-muted">{error}</p>
              <button type="button" onClick={() => reload()} className={button("secondary", "sm", "mt-3")}>
                {tp.retry}
              </button>
            </div>
          ) : view === "ranking" ? (
            <div className="mt-8 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_19rem]">
              {/* ---------- À remplir (d'abord sur mobile, à droite sur grand écran) ---------- */}
              <section aria-labelledby="perf-todo" className="rounded-card border border-line bg-surface p-5 lg:order-last">
                <h2 id="perf-todo" className="flex items-center justify-between font-display text-lead font-semibold tracking-tight">
                  {tp.todo.title}
                  {todo.length > 0 && (
                    <span className="grid h-6 min-w-6 place-items-center rounded-full bg-accent px-1.5 text-caption font-semibold tabular-nums text-on-accent">
                      {todo.length}
                    </span>
                  )}
                </h2>
                {todo.length === 0 ? (
                  <div className="mt-3 flex items-start gap-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-field bg-raised text-muted">
                      {anyExported ? <IconCheck className="h-4 w-4 text-success" /> : <IconFilm className="h-4 w-4" />}
                    </span>
                    <div className="min-w-0">
                      <p className="text-ui leading-relaxed text-muted">
                        {anyExported ? tp.todo.allDone(platformName) : tp.todo.noExport}
                      </p>
                      {!anyExported && (
                        <Link href="/" className={button("secondary", "sm", "mt-3")}>
                          <IconPlus className="h-3.5 w-3.5" />
                          {t.sidebar.newProject}
                        </Link>
                      )}
                    </div>
                  </div>
                ) : (
                  <ul className="-mx-1 mt-2 max-h-[60vh] overflow-y-auto">
                    {todo.map(({ project, clip, index, label, score }) => (
                      <li key={`${project.id}|${clip.id}`} className="flex items-center gap-3 rounded-control px-1 py-2">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-ui font-medium text-fg" title={label}>
                            {label}
                          </span>
                          <span className="block truncate text-micro text-subtle" title={projectTitle(project)}>
                            {projectTitle(project)}
                            {score !== null && ` · ${tp.scoreOf(score)}`}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setTarget(targetForClip(project, clip, index))}
                          aria-label={tp.todo.addLabel(label)}
                          className={button("secondary", "sm", "px-3")}
                        >
                          {tp.todo.add}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* ---------- Classement ---------- */}
              <section aria-labelledby="perf-ranking" className="min-w-0 overflow-hidden rounded-card border border-line bg-surface">
                <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 pt-5">
                  <h2 id="perf-ranking" className="font-display text-heading-sm font-semibold tracking-tight">
                    {tp.ranking.title(platformName)}
                  </h2>
                  <div className="w-full sm:w-80">
                    <Segmented
                      label={tp.platformLabel}
                      options={PLATFORMS.map((p) => ({ value: p, label: tp.platforms[p] }))}
                      value={platform}
                      onChange={setPlatform}
                    />
                  </div>
                </div>
                {ranked.length === 0 ? (
                  <EmptyRanking text={tp.ranking.empty} />
                ) : (
                  <>
                    <div aria-hidden="true" className="mt-5 hidden grid-cols-[2rem_minmax(0,1fr)_3rem_8rem_4rem] gap-3 px-5 pb-2 text-micro text-subtle sm:grid">
                      <span>#</span>
                      <span>{tp.ranking.clip}</span>
                      <span className="text-right">{tp.ranking.score}</span>
                      <span className="text-right">{tp.ranking.views}</span>
                      <span className="text-right" title={tp.ranking.vsUsualTitle}>
                        {tp.ranking.vsUsual}
                      </span>
                    </div>
                    <ol className="mt-3 divide-y divide-line border-t border-line sm:mt-0">
                      {ranked.map((e, i) => (
                        <RankRow key={entryKey(e)} entry={e} rank={i + 1} maxViews={maxViews} all={entries} onOpen={() => setTarget({ projectId: e.projectId, clipId: e.clipId, snapshot: e.snapshot, existing: existingFor(e.projectId, e.clipId) })} />
                      ))}
                    </ol>
                  </>
                )}
                <Insight association={scoreLink} />
              </section>
            </div>
          ) : (
            <Study entries={entries} />
          )}
        </div>
      </main>

      {form.mounted && shownTarget.current && (
        <PerformanceForm
          key={`${shownTarget.current.projectId}|${shownTarget.current.clipId}`}
          target={shownTarget.current}
          platform={platform}
          leaving={form.leaving}
          onSave={save}
          onDelete={remove}
          onClose={() => setTarget(null)}
        />
      )}
    </SidebarFrame>
  );
}

function RankRow({ entry: e, rank, maxViews, all, onOpen }: { entry: PerformanceEntry; rank: number; maxViews: number; all: PerformanceEntry[]; onOpen: () => void }) {
  const tp = t.performance;
  const label = e.snapshot.label || tp.untitled;
  const ratio = standing(e, all, "views").vsMedian;
  const recent = ageDays(e) < MIN_AGE_DAYS;
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        aria-label={tp.ranking.edit(label)}
        className="grid w-full grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-raised/60 focus-visible:bg-raised/60 sm:grid-cols-[2rem_minmax(0,1fr)_3rem_8rem_4rem]"
      >
        <span className={`font-display text-heading font-semibold leading-none tabular-nums ${rank === 1 ? "text-accent" : rank <= 3 ? "text-fg" : "text-subtle"}`}>{rank}</span>
        <span className="min-w-0">
          <span className="block truncate text-ui font-medium text-fg">{label}</span>
          <span className="block truncate text-micro text-subtle">
            {e.snapshot.projectTitle} · {tp.measuredAfter(ageDays(e))}
          </span>
        </span>
        <span className="hidden text-right text-ui tabular-nums text-muted sm:block">
          {e.snapshot.score ? e.snapshot.score.score : "—"}
        </span>
        <span className="text-right">
          <span className="block text-ui font-semibold tabular-nums text-fg">{formatCount(e.views)}</span>
          <span className="mt-1 ml-auto block h-1 w-20 overflow-hidden rounded-full bg-raised sm:w-full" aria-hidden="true">
            <span className="block h-full rounded-full bg-accent" style={{ width: `${maxViews ? (e.views / maxViews) * 100 : 0}%` }} />
          </span>
        </span>
        <span className="hidden text-right text-ui tabular-nums sm:block" title={recent ? tp.ranking.recent(MIN_AGE_DAYS) : undefined}>
          {ratio === null ? (
            <span className="text-subtle">—</span>
          ) : (
            <span className={ratio >= 1.5 ? "font-semibold text-success" : ratio <= 0.67 ? "text-danger" : "text-fg"}>{formatRatio(ratio)}</span>
          )}
        </span>
      </button>
    </li>
  );
}

/** Une phrase : la note prédit-elle les vues sur cette plateforme ? */
function Insight({ association: a }: { association: Association }) {
  const v = t.performance.insight;
  const text =
    a.verdict === "not-enough"
      ? v.notEnough(a.needed, MIN_AGE_DAYS)
      : a.verdict === "no-variation"
        ? v.noVariation
        : a.verdict === "no-clear-link"
          ? v.noClearLink(a.n)
          : a.verdict === "lead"
            ? v.lead(a.n, a.rho! > 0)
            : v.signal(a.n, a.rho! > 0);
  return (
    <div className="flex items-start gap-3 border-t border-line bg-raised/30 px-5 py-4">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-control bg-raised text-muted">
        <IconChart className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1 pt-1.5">
        <p className="text-ui leading-relaxed text-muted">{text}</p>
        {a.verdict === "not-enough" && (
          <div className="mt-2.5 flex items-center gap-3 text-micro tabular-nums text-subtle">
            <div className="flex-1" role="progressbar" aria-label={text} aria-valuemin={0} aria-valuemax={a.needed} aria-valuenow={a.n}>
              <ProgressBar value={a.n / a.needed} />
            </div>
            {a.n}/{a.needed}
          </div>
        )}
      </div>
    </div>
  );
}

/** Classement vide : trois lignes fantômes montrent la forme du futur podium. */
function EmptyRanking({ text }: { text: string }) {
  return (
    <div className="px-5 pb-6 pt-3">
      <ol aria-hidden="true" className="divide-y divide-line">
        {[0.62, 0.46, 0.3].map((w, i) => (
          <li key={w} className="grid grid-cols-[2rem_minmax(0,1fr)_5rem] items-center gap-3 py-3.5" style={{ opacity: 1 - i * 0.3 }}>
            <span className="font-display text-heading font-semibold leading-none tabular-nums text-line-strong">{i + 1}</span>
            <span className="block h-2 rounded-full bg-raised" style={{ width: `${w * 100}%` }} />
            <span className="ml-auto block h-1.5 rounded-full bg-raised" style={{ width: `${100 - i * 30}%` }} />
          </li>
        ))}
      </ol>
      <p className="mt-3 text-ui text-muted">{text}</p>
    </div>
  );
}

/** Onglet « Étude » : poids des critères appris des résultats, et l'option qui les utilise pour noter. */
function Study({ entries }: { entries: PerformanceEntry[] }) {
  const ts = t.performance.study;
  const { preferences, setPreference } = usePreferences();
  const on = preferences.learnFromResults;
  const study = useMemo(() => studyAllPlatforms(entries), [entries]);
  const text =
    study.status === "proposal"
      ? on
        ? ts.applied
        : ts.ready
      : study.status === "not-enough"
        ? ts.notEnough(MIN_CLIPS_WEIGHTS, MIN_PROJECTS_WEIGHTS, MIN_AGE_DAYS)
        : ts[study.status];
  return (
    <section aria-labelledby="perf-study" className="mt-8 max-w-2xl rounded-card border border-line bg-surface p-5">
      <div className="flex items-center justify-between gap-4">
        <h2 id="perf-study" className="font-display text-lead font-semibold tracking-tight">
          {t.prefs.ai.learn}
        </h2>
        <Switch label={t.prefs.ai.learn} checked={on} onChange={(v) => setPreference("learnFromResults", v)} />
      </div>
      <p className="mt-2 text-ui leading-relaxed text-muted">{text}</p>

      {study.status === "not-enough" && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Bar label={ts.clips} value={study.clips} max={MIN_CLIPS_WEIGHTS} />
          <Bar label={ts.videos} value={study.projects} max={MIN_PROJECTS_WEIGHTS} />
        </div>
      )}

      {study.proposed && (
        <table className="mt-4 w-full text-left text-ui">
          <thead>
            <tr className="text-micro text-subtle">
              <th scope="col" className="pb-1.5 font-medium">{ts.criterion}</th>
              <th scope="col" className="pb-1.5 text-right font-medium">{ts.standard}</th>
              <th scope="col" className="pb-1.5 text-right font-medium">{ts.yours}</th>
            </tr>
          </thead>
          <tbody>
            {CRITERIA.map((c) => {
              const mine = study.proposed![c.id];
              return (
                <tr key={c.id} className="[&>*]:border-t [&>*]:border-line [&>*]:py-1.5">
                  <th scope="row" className="font-normal text-fg">{t.score.criteria[c.id]}</th>
                  <td className="text-right tabular-nums text-muted">{c.weight}</td>
                  <td className={`text-right tabular-nums ${mine > c.weight ? "font-semibold text-success" : mine < c.weight ? "text-danger" : "text-fg"}`}>{mine}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}

function Bar({ label, value, max }: { label: string; value: number; max: number }) {
  const shown = Math.min(value, max);
  return (
    <div>
      <div className="flex justify-between text-micro tabular-nums text-subtle">
        <span>{label}</span>
        <span>
          {shown}/{max}
        </span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-raised" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={shown}>
        <div className="h-full rounded-full bg-accent" style={{ width: `${(shown / max) * 100}%` }} />
      </div>
    </div>
  );
}
