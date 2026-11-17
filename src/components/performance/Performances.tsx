"use client";

/**
 * Page « Performances » (barre latérale › Performances, ou depuis un projet de l'historique) :
 * - saisir, clip par clip, les chiffres obtenus après publication (PerformanceForm) ;
 * - voir chaque clip face aux autres clips du créateur (médiane, rang) et en comparer 2 ou 3 ;
 * - confronter la note initiale et ses critères aux résultats réels, avec la prudence voulue :
 *   rien n'est conclu sous un minimum de clips, et une corrélation n'est jamais présentée comme une
 *   cause (lib/performance-stats.ts) ;
 * - étudier des pondérations personnalisées, sans jamais les appliquer automatiquement.
 *
 * Adresse : /performances, avec en option ?projet=<id> (filtrer un projet), &clip=<id> (ouvrir
 * la saisie de ce clip) et &plateforme=tiktok|instagram|youtube|other.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Logo from "@/components/Logo";
import SidebarFrame, { MenuButton } from "@/components/layout/SidebarFrame";
import { button, fieldLabel } from "@/components/ui/button";
import { IconAlert, IconChart, IconSpinner } from "@/components/ui/icons";
import Segmented from "@/components/ui/Segmented";
import { t } from "@/i18n";
import { CRITERIA } from "@/lib/ai/editorial";
import type { Clip } from "@/lib/edit-plan";
import {
  ageDays,
  clipSnapshot,
  engagementRate,
  entryKey,
  isMetric,
  isPlatform,
  METRICS,
  metricValue,
  MIN_AGE_DAYS,
  momentForClip,
  PLATFORMS,
  watchRatio,
  type MetricId,
  type PerformanceEntry,
  type Platform,
} from "@/lib/performance";
import {
  comparable,
  criteriaAssociations,
  MIN_CLIPS_WEIGHTS,
  MIN_PROJECTS_WEIGHTS,
  scoreAssociation,
  standing,
  studyWeights,
  tooRecent,
  unevenAges,
  type Association,
} from "@/lib/performance-stats";
import { projectTitle, type ProjectRecord } from "@/lib/project-history";
import { formatTime } from "@/lib/time";
import { useAuth } from "@/state/auth";
import { usePerformances } from "@/state/usePerformances";
import { usePresence } from "@/state/usePresence";
import { useProject } from "@/state/project";
import PerformanceForm, { type FormTarget } from "./PerformanceForm";
import ScoreScatter from "./ScoreScatter";
import { formatCount, formatMetric, formatPercent, formatRatio, formatRho } from "./format";

const MAX_COMPARE = 3;

export default function Performances() {
  const tp = t.performance;
  const { status: account, requireAccount } = useAuth();
  const { history, historySync } = useProject();
  const { entries, status, error, reload, save, remove, moments } = usePerformances(history);

  const [platform, setPlatform] = useState<Platform>("tiktok");
  const [metric, setMetric] = useState<MetricId>("views");
  const [projectFilter, setProjectFilter] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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

  const targetForEntry = (e: PerformanceEntry): FormTarget => ({
    projectId: e.projectId,
    clipId: e.clipId,
    snapshot: e.snapshot,
    existing: existingFor(e.projectId, e.clipId),
  });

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
    const metricParam = q.get("indicateur");
    if (isMetric(metricParam)) setMetric(metricParam);
    const projectId = q.get("projet");
    const project = history.find((p) => p.id === projectId);
    if (project) setProjectFilter(project.id);
    const clipId = q.get("clip");
    const index = project ? project.clips.findIndex((c) => c.id === clipId) : -1;
    if (project && index >= 0) setTarget(targetForClip(project, project.clips[index], index));
  }, [status, historySync, history, entries, targetForClip]);

  // ---------- Données de la plateforme choisie ----------
  const shown = useMemo(
    () =>
      entries
        .filter((e) => e.platform === platform && (!projectFilter || e.projectId === projectFilter))
        .sort((a, b) => b.publishedOn.localeCompare(a.publishedOn) || b.measuredAt - a.measuredAt),
    [entries, platform, projectFilter],
  );
  const pool = useMemo(() => comparable(entries, platform, metric), [entries, platform, metric]);
  const recent = useMemo(() => tooRecent(entries, platform), [entries, platform]);
  const uneven = useMemo(() => unevenAges(pool), [pool]);
  const scoreLink = useMemo(() => scoreAssociation(entries, platform, metric), [entries, platform, metric]);
  const criteriaLinks = useMemo(() => criteriaAssociations(entries, platform, metric), [entries, platform, metric]);
  const study = useMemo(() => studyWeights(entries, platform, metric), [entries, platform, metric]);
  const points = useMemo(
    () =>
      pool
        .filter((e) => e.snapshot.score)
        .map((e) => ({ key: entryKey(e), label: e.snapshot.label, score: e.snapshot.score!.score, value: metricValue(e, metric)! })),
    [pool, metric],
  );

  /** Clips de l'historique sans relevé sur cette plateforme (projets ayant au moins un export). */
  const todo = useMemo(
    () =>
      history
        .filter((p) => (projectFilter ? p.id === projectFilter : p.exportedCount > 0))
        .map((p) => ({
          project: p,
          clips: p.clips
            .map((clip, index) => ({ clip, index }))
            .filter(({ clip }) => !entries.some((e) => e.projectId === p.id && e.clipId === clip.id && e.platform === platform)),
        }))
        .filter((g) => g.clips.length > 0),
    [history, entries, platform, projectFilter],
  );

  const compared = selected.map((k) => entries.find((e) => entryKey(e) === k)).filter((e): e is PerformanceEntry => !!e);
  const toggleSelected = (key: string) =>
    setSelected((s) => (s.includes(key) ? s.filter((k) => k !== key) : s.length >= MAX_COMPARE ? s : [...s, key]));

  const removeEntry = async (e: PerformanceEntry) => {
    setConfirmDelete(null);
    setSelected((s) => s.filter((k) => k !== entryKey(e)));
    try {
      await remove(e);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    }
  };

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
              <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl border border-line bg-surface text-muted">
                <IconChart className="h-5 w-5" />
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

  const filterProject = projectFilter ? history.find((p) => p.id === projectFilter) : null;

  return (
    <SidebarFrame header={header}>
      <main className="flex-1 animate-page-in px-4 pb-16 pt-6 sm:px-8 lg:pt-12">
        <div className="mx-auto w-full max-w-5xl">
          <h1 className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">{tp.title}</h1>
          <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-muted">{tp.intro}</p>

          {/* Réglages de la page : plateforme, indicateur, projet. */}
          <div className="mt-6 flex flex-wrap items-end gap-x-6 gap-y-3">
            <div className="w-full max-w-md">
              <p className={`${fieldLabel} mb-1`}>{tp.form.platform}</p>
              <Segmented
                label={tp.form.platform}
                options={PLATFORMS.map((p) => {
                  const n = entries.filter((e) => e.platform === p).length;
                  return { value: p, label: n ? `${tp.platforms[p]} (${n})` : tp.platforms[p] };
                })}
                value={platform}
                onChange={(p) => {
                  setPlatform(p);
                  setSelected([]);
                }}
              />
            </div>
            <label className="block">
              <span className={fieldLabel}>{tp.metricLabel}</span>
              <select
                value={metric}
                onChange={(e) => setMetric(e.target.value as MetricId)}
                className="mt-1 block h-9 rounded-full border border-line-strong bg-canvas px-3 text-[13px] text-fg focus:border-accent focus:outline-none"
              >
                {METRICS.map((m) => (
                  <option key={m} value={m}>
                    {tp.metrics[m]}
                  </option>
                ))}
              </select>
            </label>
            {filterProject && (
              <p className="flex items-center gap-2 text-[13px] text-muted">
                {tp.filteredOn(projectTitle(filterProject))}
                <button type="button" onClick={() => setProjectFilter(null)} className={button("ghost", "sm")}>
                  {tp.showAll}
                </button>
              </p>
            )}
          </div>

          <p className="mt-4 flex items-start gap-2 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-xs leading-relaxed text-muted">
            <IconAlert className="mt-px h-3.5 w-3.5 shrink-0" />
            <span>{tp.caution}</span>
          </p>

          {notice && (
            <p role="alert" className="mt-3 text-xs text-danger">
              {notice}
            </p>
          )}

          {status === "loading" ? (
            <p className="mt-10 flex items-center gap-2 text-sm text-muted">
              <IconSpinner className="h-4 w-4" />
              {t.common.loading}
            </p>
          ) : status === "error" ? (
            <div role="alert" className="mt-8 rounded-xl border border-danger/40 bg-danger/10 p-4 text-sm">
              <p className="font-semibold text-fg">{tp.loadError}</p>
              <p className="mt-1 text-xs text-muted">{error}</p>
              <button type="button" onClick={() => reload()} className={button("secondary", "sm", "mt-3")}>
                {tp.retry}
              </button>
            </div>
          ) : (
            <>
              {/* ---------- Clips publiés ---------- */}
              <Section title={tp.published.title} hint={tp.published.hint(MIN_AGE_DAYS)}>
                {shown.length === 0 ? (
                  <p className="text-sm text-subtle">{tp.published.empty(tp.platforms[platform])}</p>
                ) : (
                  <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
                    <table className="w-full min-w-[760px] border-separate border-spacing-0 text-left text-[13px]">
                      <caption className="sr-only">{tp.published.caption(tp.platforms[platform])}</caption>
                      <thead>
                        <tr className="text-[11px] font-medium text-subtle">
                          <th scope="col" className="w-8 pb-2 font-medium">
                            <span className="sr-only">{tp.compare.select}</span>
                          </th>
                          <th scope="col" className="pb-2 font-medium">{tp.columns.clip}</th>
                          <th scope="col" className="pb-2 text-right font-medium">{tp.columns.score}</th>
                          <th scope="col" className="pb-2 text-right font-medium">{tp.metrics.views}</th>
                          <th scope="col" className="pb-2 text-right font-medium">{tp.columns.interactions}</th>
                          <th scope="col" className="pb-2 text-right font-medium">{tp.metrics.watch}</th>
                          <th scope="col" className="pb-2 text-right font-medium">{tp.columns.retention}</th>
                          <th scope="col" className="pb-2 text-right font-medium">{tp.columns.completion}</th>
                          <th scope="col" className="pb-2 text-right font-medium">{tp.columns.age}</th>
                          <th scope="col" className="pb-2 text-right font-medium" title={tp.columns.vsMedianHint}>
                            {tp.columns.vsMedian(tp.metrics[metric])}
                          </th>
                          <th scope="col" className="pb-2">
                            <span className="sr-only">{tp.columns.actions}</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {shown.map((e) => {
                          const key = entryKey(e);
                          const age = ageDays(e);
                          const st = standing(e, entries, metric);
                          const checked = selected.includes(key);
                          const engagement = engagementRate(e);
                          const watch = watchRatio(e);
                          return (
                            <tr key={key} className="align-top [&>td]:border-t [&>td]:border-line [&>td]:py-2.5">
                              <td>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={!checked && selected.length >= MAX_COMPARE}
                                  onChange={() => toggleSelected(key)}
                                  aria-label={tp.compare.toggle(e.snapshot.label)}
                                  className="mt-0.5 h-4 w-4 accent-[var(--color-accent)]"
                                />
                              </td>
                              <td className="max-w-[16rem] pr-3">
                                <span className="block truncate font-medium text-fg" title={e.snapshot.label}>
                                  {e.snapshot.label || tp.untitled}
                                </span>
                                <span className="block truncate text-[11px] text-subtle" title={e.snapshot.projectTitle}>
                                  {e.snapshot.projectTitle} · {formatTime(e.snapshot.duration, false)}
                                </span>
                              </td>
                              <td className="text-right tabular-nums">
                                {e.snapshot.score ? e.snapshot.score.score : <span className="text-subtle" title={tp.noScore}>—</span>}
                              </td>
                              <td className="text-right tabular-nums text-fg">{formatCount(e.views)}</td>
                              <td className="text-right tabular-nums" title={engagement !== null ? tp.engagementTitle(formatPercent(engagement)) : undefined}>
                                {e.likes === null ? "—" : tp.interactions(formatCount(e.likes), e.comments === null ? "—" : formatCount(e.comments), e.shares === null ? "—" : formatCount(e.shares))}
                              </td>
                              <td className="text-right tabular-nums">
                                {e.avgWatchSeconds === null ? "—" : (
                                  <>
                                    {tp.seconds(e.avgWatchSeconds)}
                                    {watch !== null && <span className="block text-[11px] text-subtle">{formatPercent(watch, 0)}</span>}
                                  </>
                                )}
                              </td>
                              <td className="text-right tabular-nums">{e.retentionPct === null ? "—" : formatPercent(e.retentionPct / 100)}</td>
                              <td className="text-right tabular-nums">{e.completionPct === null ? "—" : formatPercent(e.completionPct / 100)}</td>
                              <td className={`text-right tabular-nums ${age < MIN_AGE_DAYS ? "text-warning" : ""}`} title={age < MIN_AGE_DAYS ? tp.tooRecentTitle(MIN_AGE_DAYS) : tp.publishedOn(e.publishedOn)}>
                                {tp.days(age)}
                              </td>
                              <td className="text-right tabular-nums" title={st.percentile !== null ? tp.percentile(Math.round(st.percentile * 100), st.n) : tp.notComparable}>
                                {st.vsMedian === null ? (
                                  <span className="text-subtle">—</span>
                                ) : (
                                  <span className={st.vsMedian >= 1.5 ? "font-semibold text-success" : st.vsMedian <= 0.67 ? "text-danger" : "text-fg"}>
                                    {formatRatio(st.vsMedian)}
                                  </span>
                                )}
                              </td>
                              <td className="whitespace-nowrap pl-2 text-right">
                                {confirmDelete === key ? (
                                  <span className="inline-flex gap-1">
                                    <button type="button" onClick={() => void removeEntry(e)} className="h-7 rounded-md bg-danger/15 px-2 text-xs font-semibold text-danger hover:bg-danger/25">
                                      {tp.delete}
                                    </button>
                                    <button type="button" autoFocus onClick={() => setConfirmDelete(null)} className="h-7 rounded-md px-2 text-xs text-muted hover:text-fg">
                                      {t.common.cancel}
                                    </button>
                                  </span>
                                ) : (
                                  <span className="inline-flex gap-1">
                                    <button type="button" onClick={() => setTarget(targetForEntry(e))} className={button("ghost", "sm", "px-2")}>
                                      {tp.edit}
                                    </button>
                                    <button type="button" onClick={() => setConfirmDelete(key)} aria-label={tp.deleteLabel(e.snapshot.label)} className={button("danger", "sm", "px-2")}>
                                      {tp.delete}
                                    </button>
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
                {compared.length >= 2 && <Comparison entries={compared} all={entries} metric={metric} onClear={() => setSelected([])} />}
                {compared.length === 1 && <p className="mt-3 text-xs text-subtle">{tp.compare.pickMore}</p>}
              </Section>

              {/* ---------- Clips à renseigner ---------- */}
              <Section title={tp.todo.title} hint={tp.todo.hint}>
                {todo.length === 0 ? (
                  <p className="text-sm text-subtle">
                    {history.length === 0 ? tp.todo.noHistory : tp.todo.allDone(tp.platforms[platform])}
                  </p>
                ) : (
                  <ul className="grid gap-3 sm:grid-cols-2">
                    {todo.map(({ project, clips }) => (
                      <li key={project.id} className="rounded-xl border border-line bg-surface p-3">
                        <p className="truncate text-sm font-semibold text-fg" title={projectTitle(project)}>
                          {projectTitle(project)}
                        </p>
                        <ul className="mt-2 space-y-1">
                          {clips.map(({ clip, index }) => {
                            const moment = momentForClip(clip, moments[project.id] ?? []);
                            const label = moment?.title || clip.hook?.text || tp.clipNumber(index + 1);
                            return (
                              <li key={clip.id} className="flex items-center justify-between gap-2">
                                <span className="min-w-0">
                                  <span className="block truncate text-[13px] text-fg" title={label}>
                                    {label}
                                  </span>
                                  <span className="block text-[11px] tabular-nums text-subtle">
                                    {formatTime(clip.start, false)} – {formatTime(clip.end, false)}
                                    {moment && ` · ${tp.scoreOf(moment.score)}`}
                                  </span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setTarget(targetForClip(project, clip, index))}
                                  className={button("secondary", "sm", "px-2.5")}
                                >
                                  {tp.todo.enter}
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>

              {/* ---------- Note initiale et résultats ---------- */}
              <Section title={tp.scoreSection.title(tp.metrics[metric])} hint={tp.scoreSection.hint}>
                <Verdict association={scoreLink} subject={tp.scoreSection.subject} metric={tp.metricPhrases[metric]} />
                {points.length >= 2 && (
                  <div className="mt-3 rounded-xl border border-line bg-surface p-3">
                    <ScoreScatter points={points} metric={metric} />
                  </div>
                )}
                {(recent > 0 || uneven) && (
                  <ul className="mt-2 space-y-1 text-[11px] text-subtle">
                    {recent > 0 && <li>{tp.excludedRecent(recent, MIN_AGE_DAYS)}</li>}
                    {uneven && <li>{tp.unevenAges(uneven.min, uneven.max)}</li>}
                  </ul>
                )}
              </Section>

              {/* ---------- Critères de la note ---------- */}
              <Section title={tp.criteriaSection.title} hint={tp.criteriaSection.hint}>
                <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
                  {criteriaLinks.map((c) => (
                    <li key={c.id} className="grid gap-1 px-3.5 py-2.5 sm:grid-cols-[minmax(0,14rem)_minmax(0,9rem)_1fr] sm:items-center sm:gap-4">
                      <span className="text-[13px] font-medium text-fg">
                        {t.score.criteria[c.id]}
                        <span className="ml-1.5 text-[11px] font-normal text-subtle">{tp.criteriaSection.weight(c.weight)}</span>
                      </span>
                      <RhoBar association={c} />
                      <span className="text-xs leading-snug text-muted">{verdictText(c, tp.criteriaSection.subject(t.score.criteria[c.id]), tp.metricPhrases[metric])}</span>
                    </li>
                  ))}
                </ul>
              </Section>

              {/* ---------- Pondérations personnalisées (étude) ---------- */}
              <Section title={tp.weights.title} hint={tp.weights.hint}>
                <div className="rounded-xl border border-line bg-surface p-4 text-[13px] leading-relaxed text-muted">
                  {study.status === "not-enough" ? (
                    <>
                      <p>{tp.weights.notEnough(MIN_CLIPS_WEIGHTS, MIN_PROJECTS_WEIGHTS)}</p>
                      <Progress label={tp.weights.clips} value={study.clips} max={MIN_CLIPS_WEIGHTS} />
                      <Progress label={tp.weights.videos} value={study.projects} max={MIN_PROJECTS_WEIGHTS} />
                    </>
                  ) : study.status === "no-signal" ? (
                    <p>{tp.weights.noSignal(study.clips)}</p>
                  ) : study.status === "cannot-validate" ? (
                    <p>{tp.weights.cannotValidate}</p>
                  ) : study.status === "not-better" ? (
                    <p>{tp.weights.notBetter(formatRho(study.validation!.before), formatRho(study.validation!.after), study.validation!.folds)}</p>
                  ) : (
                    <>
                      <p>{tp.weights.proposal(formatRho(study.validation!.before), formatRho(study.validation!.after), study.validation!.folds)}</p>
                      <table className="mt-3 w-full max-w-md text-left text-[13px]">
                        <thead>
                          <tr className="text-[11px] text-subtle">
                            <th scope="col" className="pb-1 font-medium">{tp.weights.criterion}</th>
                            <th scope="col" className="pb-1 text-right font-medium">{tp.weights.current}</th>
                            <th scope="col" className="pb-1 text-right font-medium">{tp.weights.proposed}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {CRITERIA.map((c) => {
                            const now = study.current[c.id];
                            const next = study.proposed![c.id];
                            return (
                              <tr key={c.id} className="[&>td]:py-0.5">
                                <td className="text-fg">{t.score.criteria[c.id]}</td>
                                <td className="text-right tabular-nums">{now}</td>
                                <td className={`text-right tabular-nums ${next !== now ? "font-semibold text-fg" : ""}`}>{next}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </>
                  )}
                  <p className="mt-3 text-xs text-subtle">{tp.weights.neverAutomatic}</p>
                </div>
              </Section>
            </>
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
          onClose={() => setTarget(null)}
        />
      )}
    </SidebarFrame>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="font-display text-lg font-bold tracking-tight">{title}</h2>
      {hint && <p className="mb-3 mt-0.5 max-w-2xl text-xs leading-relaxed text-subtle">{hint}</p>}
      {children}
    </section>
  );
}

function Progress({ label, value, max }: { label: string; value: number; max: number }) {
  return (
    <div className="mt-2 max-w-sm">
      <div className="flex justify-between text-[11px] tabular-nums text-subtle">
        <span>{label}</span>
        <span>
          {Math.min(value, max)} / {max}
        </span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-raised" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(value, max)}>
        <div className="h-full rounded-full bg-accent" style={{ width: `${(Math.min(value, max) / max) * 100}%` }} />
      </div>
    </div>
  );
}

/** Corrélation et son intervalle à 95 %, sur une échelle de −1 à +1 (0 au milieu). */
function RhoBar({ association: a }: { association: Association }) {
  if (a.rho === null || !a.interval) return <span className="text-[11px] text-subtle">—</span>;
  const pos = (v: number) => `${((v + 1) / 2) * 100}%`;
  const [lo, hi] = a.interval;
  return (
    <span className="flex items-center gap-2" title={t.performance.interval(formatRho(lo), formatRho(hi))}>
      <span className="relative block h-3 w-24 shrink-0" aria-hidden="true">
        <span className="absolute inset-x-0 top-1/2 h-px bg-line-strong" />
        <span className="absolute top-0 h-3 w-px bg-subtle" style={{ left: "50%" }} />
        <span className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full bg-accent/30" style={{ left: pos(lo), width: `${((hi - lo) / 2) * 100}%` }} />
        <span className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-accent" style={{ left: pos(a.rho) }} />
      </span>
      <span className="text-[11px] tabular-nums text-muted">{formatRho(a.rho)}</span>
    </span>
  );
}

/** Phrase qui résume un lien, avec sa prudence (jamais de cause). */
function verdictText(a: Association, subject: string, metric: string): string {
  const v = t.performance.verdicts;
  switch (a.verdict) {
    case "not-enough":
      return v.notEnough(a.n, a.needed);
    case "no-variation":
      return v.noVariation(subject);
    case "no-clear-link":
      return v.noClearLink(subject, metric, a.n);
    case "lead":
      return v.lead(subject, metric, a.rho! > 0, v.strength[a.strength!], a.n);
    case "signal":
      return v.signal(subject, metric, a.rho! > 0, v.strength[a.strength!], a.n);
  }
}

function Verdict({ association: a, subject, metric }: { association: Association; subject: string; metric: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line bg-surface px-3.5 py-3">
      <p className="min-w-0 flex-1 text-[13px] leading-relaxed text-fg">{verdictText(a, subject, metric)}</p>
      <RhoBar association={a} />
    </div>
  );
}

/** Deux ou trois clips côte à côte : note, critères et résultats. */
function Comparison({ entries, all, metric, onClear }: { entries: PerformanceEntry[]; all: PerformanceEntry[]; metric: MetricId; onClear: () => void }) {
  const tp = t.performance;
  const rows: { label: string; value: (e: PerformanceEntry) => ReactNode }[] = [
    { label: tp.columns.score, value: (e) => (e.snapshot.score ? e.snapshot.score.score : "—") },
    ...CRITERIA.map((c) => ({
      label: t.score.criteria[c.id],
      value: (e: PerformanceEntry) => {
        const v = e.snapshot.score?.criteria?.[c.id];
        if (typeof v !== "number") return "—";
        return (
          <span className="flex items-center justify-end gap-2">
            <span className="block h-1.5 w-14 overflow-hidden rounded-full bg-raised" aria-hidden="true">
              <span className="block h-full rounded-full bg-accent" style={{ width: `${v * 10}%` }} />
            </span>
            <span className="w-8 text-right">{String(v).replace(".", t.units.decimal)}</span>
          </span>
        );
      },
    })),
    ...(["views", "engagement", "watch", "retention", "completion"] as MetricId[]).map((m) => ({
      label: tp.metrics[m],
      value: (e: PerformanceEntry) => {
        const v = metricValue(e, m);
        return v === null ? "—" : formatMetric(m, v);
      },
    })),
    {
      label: tp.columns.vsMedian(tp.metrics[metric]),
      value: (e) => {
        const st = standing(e, all, metric);
        return st.vsMedian === null ? "—" : formatRatio(st.vsMedian);
      },
    },
    { label: tp.columns.age, value: (e) => tp.days(ageDays(e)) },
  ];
  return (
    <div className="mt-4 rounded-xl border border-line bg-surface p-3.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-display text-sm font-bold">{tp.compare.title}</h3>
        <button type="button" onClick={onClear} className={button("ghost", "sm")}>
          {tp.compare.clear}
        </button>
      </div>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[480px] text-[13px]">
          <thead>
            <tr>
              <th scope="col" className="sr-only">
                {tp.compare.row}
              </th>
              {entries.map((e) => (
                <th key={entryKey(e)} scope="col" className="max-w-[12rem] truncate pb-2 pl-3 text-right font-semibold text-fg" title={e.snapshot.label}>
                  {e.snapshot.label || tp.untitled}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="[&>*]:border-t [&>*]:border-line [&>*]:py-1.5">
                <th scope="row" className="text-left text-xs font-normal text-muted">
                  {r.label}
                </th>
                {entries.map((e) => (
                  <td key={entryKey(e)} className="pl-3 text-right tabular-nums text-fg">
                    {r.value(e)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-subtle">{tp.compare.caution}</p>
    </div>
  );
}
