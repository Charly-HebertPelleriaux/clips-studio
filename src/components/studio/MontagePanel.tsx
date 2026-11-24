"use client";

/**
 * Montage intelligent dans l'éditeur : le DÉCOUPAGE du clip (plans, regroupés en scènes) et le
 * CADRAGE de chaque plan. Refonte du 14 novembre 2026 : épuré, tout se comprend sans explication.
 * - Chaque scène montre ses plans en vignettes 9:16 : l'image exportée de chaque plan, avec son
 *   cadrage (VerticalFrame, même dessin que l'aperçu et l'export) et sa durée.
 * - Le plan ouvert (celui sous la tête de lecture, ou celui dont on touche la vignette) se déplie
 *   sous sa scène : les quatre cadrages possibles, chacun montré sur l'image de CE plan, et
 *   « … pour toute la scène ». Pas de lecture depuis le panneau (la lecture se fait dans l'aperçu).
 * - Corriger une coupure (rare) : replié sous le plan, sur une ligne : « ‹ 1 image », « 1 image › »,
 *   « Retirer la coupure » (et « Réunir à la scène précédente » au début d'une scène). En bas :
 *   « Rétablir » (si corrigé) et « Recalculer » / « Nouvelle analyse », pleine largeur.
 *   « Couper ici » et « Recalculer le cadrage » retirés le 14/11 au soir (demande du porteur).
 *   Des corrections qui s'annulent ramènent l'automatique (rien n'est compté comme modifié :
 *   plus de « Rétablir »). Un découpage corrigé n'est jamais remplacé sans confirmation.
 * - Le montage automatique calcule le cadrage optimal de CHAQUE plan (moteur 15) ; plus de
 *   transitions : le cadrage change net, pile au changement de plan (render.ts, GLIDING). C'est le
 *   seul endroit où l'on change un cadrage.
 * Calcul fait sur l'ordinateur, sans coût.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { framingOf } from "@/lib/preferences";
import { useEditingPreferences } from "@/state/useEditingPreferences";
import { button } from "@/components/ui/button";
import { IconAlert, IconChevronRight, IconSparkle, IconSpinner } from "@/components/ui/icons";
import { isCamMode, isPeopleMode, PEOPLE_MODES, type Clip, type Composition, type CompositionMode, type SceneSensitivity, type SceneStructure, type StructureShot } from "@/lib/edit-plan";
import { perPercent } from "@/lib/async";
import { autoMontage } from "@/lib/montage/engine";
import { modesIn, moveSegmentBoundary, segmentIndexAt, withRangeMode } from "@/lib/montage/geometry";
import { MODE_LABELS } from "@/lib/montage/labels";
import {
  editCount,
  mergeSceneWithPrevious,
  mergeShotWithPrevious,
  moveShotStart,
  normalize,
  restoreAuto,
  scenesOf,
  shotIndexAt,
  structureFromSegments,
  type DerivedScene,
} from "@/lib/montage/structure";
import { formatTime } from "@/lib/time";
import { sourceToOutput } from "@/lib/tighten";
import type { VideoInfo } from "@/lib/video/probe";
import { loadThumbnails } from "@/lib/video/thumbnails";
import { useProject } from "@/state/project";
import { useTranscript } from "@/state/transcript";
import { t } from "@/i18n";
import VerticalFrame, { FramingIcon } from "./VerticalFrame";
import { onRadioGroupKeyDown, radioTabIndex } from "@/components/ui/radio-group";

type Status = { kind: "idle" } | { kind: "running"; progress: number } | { kind: "error"; message: string };
/** Action en attente de confirmation (elle remplacerait des corrections). */
type Pending = { kind: "reanalyze"; sensitivity: SceneSensitivity } | null;

/** Les huit cadrages, dans l'ordre des Préférences (Fill, Fit, Square, Split, Three, Four, Screen Share, Gameplay). */
const MODES: CompositionMode[] = ["full", "fit", "square", "duo", "trio", "quad", "screen", "split"];
/** Largeur des vignettes des plans et des aperçus de cadrage (pixels ; hauteur = 16/9). */
const TILE = 34;
const OPTION = 46;

const same = (a: number, b: number) => Math.abs(a - b) < 1e-6;
/** Instant dessiné pour un plan : son milieu (un peu avant la fin pour un plan très court). */
const mid = (a: number, b: number) => +Math.min(b - 0.05, Math.max(a, (a + b) / 2)).toFixed(2);
/** Plan de cadrage montré à l'instant x. */
const segmentAt = (c: Composition, x: number) => {
  const i = segmentIndexAt(c, x);
  return i >= 0 ? c.segments[i] : null;
};
/** Coupure trouvée par l'analyse, mais peu sûre : à vérifier. */
const unsure = (s: StructureShot, k: number) => k > 0 && !s.manual && s.confidence < 0.6;

export default function MontagePanel({
  clip,
  info,
  time,
  onChange,
  onSeek,
}: {
  clip: Clip;
  info: VideoInfo;
  time: number;
  onChange: (patch: Partial<Clip>) => void;
  onSeek: (time: number) => void;
}) {
  const { state } = useProject();
  const { state: transcript } = useTranscript();
  /** Préférences de cadrage de la vidéo : le recalcul les respecte. */
  const editing = useEditingPreferences();
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [pending, setPending] = useState<Pending>(null);
  /** Plan ouvert (son début) ; null : celui sous la tête de lecture. */
  const [selected, setSelected] = useState<number | null>(null);
  /** Correction de la coupure du plan ouvert, dépliée. */
  const [fixing, setFixing] = useState(false);
  const [thumbs, setThumbs] = useState<Map<number, string>>(new Map());
  const controller = useRef<AbortController | null>(null);
  // Le résultat ne s'applique qu'à l'extrait pour lequel il a été calculé.
  const current = useRef(clip.id);
  current.current = clip.id;
  useEffect(() => () => controller.current?.abort(), []);

  const c = clip.composition;
  // Découpage borné au clip (ses bornes ont pu changer) ; ancien montage : un plan par cadrage.
  const structure: SceneStructure | null = useMemo(() => {
    if (!c) return null;
    const s = c.structure ?? structureFromSegments(c.segments);
    return normalize(s, clip.start, clip.end);
  }, [c, clip.start, clip.end]);
  const scenes: DerivedScene[] = useMemo(() => (structure ? scenesOf(structure) : []), [structure]);
  const shots = useMemo(() => structure?.shots ?? [], [structure]);
  const sensitivity: SceneSensitivity = structure?.sensitivity ?? "balanced";
  const edits = structure ? editCount(structure) : 0;
  const frame = 1 / (structure?.fps && structure.fps > 1 ? structure.fps : 30);

  // Plan ouvert : il suit la tête de lecture quand elle passe dans un autre plan (lecture, clic sur
  // la timeline) ; une correction du découpage, elle, ne le change pas.
  const playing = structure ? shotIndexAt(structure, time) : -1;
  const lastPlayed = useRef<number | null>(null);
  useEffect(() => {
    if (playing < 0) return;
    const start = shots[playing].start;
    if (lastPlayed.current === null || !same(lastPlayed.current, start)) {
      setSelected(start);
      setFixing(false);
    }
    lastPlayed.current = start;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [time]);
  const found = selected === null ? -1 : shots.findIndex((s) => same(s.start, selected));
  const open = found >= 0 ? found : Math.max(0, playing);

  // La scène du plan ouvert reste visible dans la liste (seule la liste défile, pas la page).
  const list = useRef<HTMLOListElement>(null);
  const openScene = scenes.findIndex((sc) => open >= sc.first && open <= sc.last);
  useEffect(() => {
    const box = list.current;
    const el = box?.querySelector<HTMLElement>(`[data-scene="${openScene}"]`);
    if (!box || !el) return;
    // La liste est positionnée (relative) : offsetTop se compte depuis son haut.
    const top = el.offsetTop;
    const bottom = top + el.offsetHeight;
    if (top < box.scrollTop) box.scrollTo({ top: Math.max(0, top - 4), behavior: "smooth" });
    else if (bottom > box.scrollTop + box.clientHeight) box.scrollTo({ top: Math.min(top - 4, bottom - box.clientHeight + 4), behavior: "smooth" });
  }, [openScene, open]);

  // Miniatures : le milieu de chaque plan.
  const thumbTimes = useMemo(() => shots.map((s) => mid(s.start, s.end)), [shots]);
  const file = state.source?.file ?? null;
  useEffect(() => {
    if (!file || !thumbTimes.length) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      loadThumbnails(file, thumbTimes, ctrl.signal)
        .then((got) => !ctrl.signal.aborted && setThumbs(got))
        .catch(() => undefined);
    }, 200);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [file, thumbTimes]);

  /** Nouvelle analyse complète : découpage puis cadrage (sensibilité donnée). */
  const run = async (sens: SceneSensitivity = sensitivity) => {
    const source = state.source;
    if (!source) return;
    const id = clip.id;
    const ctrl = new AbortController();
    controller.current?.abort();
    controller.current = ctrl;
    setPending(null);
    setStatus({ kind: "running", progress: 0 });
    try {
      const done = transcript.status === "done" ? transcript.transcript : null;
      const r = await autoMontage(source.file, clip.start, clip.end, {
        loudness: done?.loudness,
        fresh: true,
        sensitivity: sens,
        framing: framingOf(editing),
        signal: ctrl.signal,
        onProgress: perPercent((progress) => setStatus({ kind: "running", progress })),
      });
      if (ctrl.signal.aborted) return;
      if (current.current === id) onChange({ composition: r.composition, aspect: "9:16" });
      setStatus({ kind: "idle" });
    } catch (e) {
      if (ctrl.signal.aborted) return setStatus({ kind: "idle" });
      console.error(e);
      setStatus({ kind: "error", message: e instanceof Error && e.message ? e.message : t.studio.montageFailed });
    }
  };
  /** Nouvelle analyse : confirmation d'abord si elle remplacerait des corrections. */
  const reanalyze = (sens: SceneSensitivity = sensitivity) => {
    if (structure?.edited) setPending({ kind: "reanalyze", sensitivity: sens });
    else void run(sens);
  };

  // Corrections du découpage : le montage devient « modifié à la main » (jamais recalculé seul).
  const edit = (next: SceneStructure, composition: Composition | null | undefined = c) => {
    if (composition && next !== structure) onChange({ composition: { ...composition, structure: next, auto: false } });
  };
  /** Déplace la coupure au début du plan k ; le cadrage change toujours pile sur la coupure. */
  const moveStart = (k: number, x: number) => {
    if (!structure || !c) return;
    const next = moveShotStart(structure, k, x);
    if (next === structure) return;
    edit(next, moveSegmentBoundary(c, structure.shots[k].start, next.shots[k].start));
    setSelected(next.shots[k].start);
  };
  const setFraming = (start: number, end: number, mode: CompositionMode) => {
    if (c) onChange({ composition: withRangeMode(c, start, end, mode, info.width, info.height) });
  };

  const running = status.kind === "running";
  // Pas encore de montage : le montage automatique de l'extrait est en cours (useAutoMontage).
  const waiting = clip.composition === undefined && Boolean(state.source) && !running;

  const out = (x: number) => sourceToOutput(clip, x);
  const span = (a: number, b: number) => `${formatTime(out(a), false)} – ${formatTime(out(b), false)}`;
  const seconds = (a: number, b: number) => `${(out(b) - out(a)).toFixed(1).replace(".", t.units.decimal)} s`;
  const here = (a: number, b: number, last: boolean) => time >= a && (time < b || last);

  // Les huit cadrages du plan ouvert, chacun calculé et dessiné sur l'image de ce plan. Un cadrage
  // impossible (pas assez de personnes repérées, pas de webcam) reste affiché, grisé, avec la raison.
  const openShot = shots[open] as StructureShot | undefined;
  const options = useMemo(() => {
    if (!c || !openShot) return [];
    const m = mid(openShot.start, openShot.end);
    const here = segmentAt(c, m);
    const found = here?.persons?.length ?? here?.people?.length ?? 0;
    return MODES.map((mode) => {
      const segment = segmentAt(withRangeMode(c, openShot.start, openShot.end, mode, info.width, info.height), m);
      // Le cadrage n'a pas pu être appliqué au plan : il est impossible ici.
      const ok = segment?.mode === mode;
      const why = ok ? null : isPeopleMode(mode) ? t.studio.peopleFound(found, PEOPLE_MODES[mode]) : isCamMode(mode) ? t.studio.noWebcamFound : null;
      return { mode, segment: ok ? segment : null, why };
    });
  }, [c, openShot?.start, openShot?.end, info.width, info.height]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Cadrage survolé dans le panneau : sa description (ou pourquoi il est impossible) s'affiche dessous. */
  const [hovered, setHovered] = useState<CompositionMode | null>(null);


  /** Petit bouton du panneau : même forme que les boutons du site (pilule, bordure), en plus petit. */
  const chip =
    "inline-flex h-7 min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-line-strong bg-raised/40 px-3 text-[12px] font-medium text-fg " +
    "transition-[background-color,border-color,transform,opacity] hover:border-fg/30 hover:bg-raised active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40";

  /** Vignette d'un plan : son image exportée (9:16) et sa durée. */
  const tile = (s: StructureShot, k: number) => {
    if (!c) return null;
    const at = mid(s.start, s.end);
    const on = k === open;
    const modes = modesIn(c, s.start, s.end);
    const label = `${t.splitter.shotN(k + 1)} · ${span(s.start, s.end)} · ${modes.length === 1 ? MODE_LABELS[modes[0]].label : t.splitter.mixedFraming}${
      unsure(s, k) ? ` · ${t.splitter.unsureCut}` : ""
    }`;
    return (
      <li key={`shot-${k}-${s.start.toFixed(3)}`}>
        <button
          type="button"
          aria-pressed={on}
          aria-label={label}
          title={label}
          onClick={() => {
            if (!on) setFixing(false);
            setSelected(s.start);
            onSeek(s.start);
          }}
          className="group flex flex-col items-center gap-1 rounded-md"
        >
          <VerticalFrame
            url={thumbs.get(at)}
            segment={segmentAt(c, at)}
            time={at}
            srcW={info.width}
            srcH={info.height}
            width={TILE}
            className={`rounded-[5px] transition-shadow ${on ? "ring-2 ring-accent ring-offset-2 ring-offset-surface" : "ring-1 ring-line group-hover:ring-line-strong"}`}
          >
            {unsure(s, k) && <span className="absolute right-[3px] top-[3px] h-2 w-2 rounded-full bg-warning ring-1 ring-black/50" />}
          </VerticalFrame>
          <span className={`text-[10px] leading-none tabular-nums ${on ? "font-semibold text-accent" : "text-subtle"}`}>{seconds(s.start, s.end)}</span>
        </button>
      </li>
    );
  };

  /** Le plan ouvert : ses quatre cadrages possibles, et la correction de sa coupure (repliée). */
  const detail = (sc: DerivedScene) => {
    if (!c || !structure || !openShot) return null;
    const k = open;
    const s = openShot;
    const name = t.splitter.shotN(k + 1);
    const modes = modesIn(c, s.start, s.end);
    const value = modes.length === 1 ? modes[0] : null;
    const sceneModes = modesIn(c, sc.start, sc.end);
    const spread = value !== null && sc.last > sc.first && !(sceneModes.length === 1 && sceneModes[0] === value);
    const at = mid(s.start, s.end);
    const sceneStart = Boolean(s.scene);
    return (
      <div className="mt-3 border-t border-line pt-2.5">
        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 truncate text-[12px]">
            <span className="font-semibold text-fg">{name}</span>
            <span className="ml-1.5 tabular-nums text-muted">
              {span(s.start, s.end)} · {seconds(s.start, s.end)}
            </span>
          </p>
        </div>

        <div
          role="radiogroup"
          aria-label={t.splitter.shotFraming(k + 1)}
          onKeyDown={onRadioGroupKeyDown}
          onMouseLeave={() => setHovered(null)}
          className="mt-1.5 grid grid-cols-4 gap-1"
        >
          {options.map(({ mode, segment, why }, i) => {
            const on = value === mode;
            // Impossible ici : reste visible (au survol, la raison), mais ne se choisit pas.
            const off = why !== null;
            const label = MODE_LABELS[mode].label;
            return (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={radioTabIndex(on, i, options.some((o) => o.mode === value))}
                disabled={running}
                aria-disabled={off || undefined}
                aria-label={off ? `${label} — ${why}` : label}
                title={off ? `${label} — ${why}` : `${label} — ${MODE_LABELS[mode].hint}`}
                onMouseEnter={() => setHovered(mode)}
                onFocus={() => setHovered(mode)}
                onBlur={() => setHovered(null)}
                onClick={() => !on && !off && setFraming(s.start, s.end, mode)}
                className={`group flex flex-col items-center gap-1.5 rounded-lg px-0.5 pb-1.5 pt-1 transition-colors disabled:opacity-35 ${
                  off ? "cursor-not-allowed opacity-35" : on ? "bg-accent/[0.10]" : "enabled:hover:bg-raised"
                }`}
              >
                <VerticalFrame
                  url={off ? null : thumbs.get(at)}
                  segment={segment ?? { start: s.start, end: s.end, mode, main: { x: 0, y: 0, w: 1, h: 1 }, reason: "" }}
                  time={at}
                  srcW={info.width}
                  srcH={info.height}
                  width={OPTION}
                  className={`rounded-md ${on ? "ring-2 ring-accent" : "ring-1 ring-line"}`}
                />
                <span className={`text-center text-[11px] leading-tight ${on ? "font-semibold text-accent" : off ? "text-subtle" : "text-muted group-enabled:group-hover:text-fg"}`}>{label}</span>
              </button>
            );
          })}
        </div>
        {/* Cadrage survolé (sinon celui du plan) : sa description, ou pourquoi il est impossible ici. */}
        {(() => {
          const shown = options.find((o) => o.mode === (hovered ?? value));
          if (!shown) return null;
          return (
            <p aria-live="polite" className="mt-1 min-h-[2.5em] text-[11.5px] leading-snug">
              <span className="font-semibold text-fg">{MODE_LABELS[shown.mode].label}</span>
              <span className={shown.why ? "text-warning" : "text-muted"}> — {shown.why ?? MODE_LABELS[shown.mode].hint}</span>
            </p>
          );
        })()}
        {spread && value && (
          <button type="button" disabled={running} onClick={() => setFraming(sc.start, sc.end, value)} className={`${chip} mt-1.5 inline-flex items-center gap-1.5`}>
            <FramingIcon mode={value} className="h-3.5 w-[9px] text-accent" />
            {t.splitter.applyScene(MODE_LABELS[value].label)}
          </button>
        )}

        {k > 0 && (
          <div className="mt-2">
            <div className="flex items-center gap-2 text-[12px]">
              {unsure(s, k) && (
                <span className="inline-flex items-center gap-1 text-warning" title={t.splitter.unsure}>
                  <IconAlert className="h-3.5 w-3.5" />
                  {t.splitter.unsureCut}
                </span>
              )}
              <button
                type="button"
                aria-expanded={fixing}
                onClick={() => setFixing(!fixing)}
                className="ml-auto inline-flex items-center gap-0.5 text-muted transition-colors hover:text-fg"
              >
                {t.splitter.fixCut}
                <IconChevronRight className={`h-3.5 w-3.5 transition-transform ${fixing ? "rotate-90" : ""}`} />
              </button>
            </div>
            {fixing && (
              <div className="mt-1.5 space-y-1.5 rounded-xl bg-raised/50 p-1.5">
                {/* Les trois corrections sur une seule ligne, de même largeur. */}
                <div className="grid grid-cols-3 gap-1.5">
                  <button type="button" disabled={running} className={chip} title={t.splitter.startEarlier} aria-label={t.splitter.startEarlier} onClick={() => moveStart(k, s.start - frame)}>
                    {t.splitter.earlier}
                  </button>
                  <button type="button" disabled={running} className={chip} title={t.splitter.startLater} aria-label={t.splitter.startLater} onClick={() => moveStart(k, s.start + frame)}>
                    {t.splitter.later}
                  </button>
                  <button
                    type="button"
                    disabled={running}
                    className={chip}
                    title={t.splitter.mergeHint}
                    onClick={() => {
                      edit(mergeShotWithPrevious(structure, k));
                      setSelected(shots[k - 1].start);
                      setFixing(false);
                    }}
                  >
                    <span className="truncate">{t.splitter.mergePrevious}</span>
                  </button>
                </div>
                {sceneStart && (
                  <button type="button" disabled={running} className={`${chip} w-full`} onClick={() => edit(mergeSceneWithPrevious(structure, k))}>
                    {t.splitter.mergeScene}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  /** Une scène : ses plans en vignettes, et le plan ouvert s'il en fait partie. */
  const sceneCard = (sc: DerivedScene) => {
    const last = sc.index === scenes.length - 1;
    const active = here(sc.start, sc.end, last);
    const name = t.splitter.sceneN(sc.index + 1);
    return (
      <li key={`scene-${sc.index}-${sc.start.toFixed(3)}`} data-scene={sc.index} className={`rounded-xl border p-2.5 transition-colors ${active ? "border-accent/45" : "border-line"}`}>
        <div className="-mt-0.5 flex items-center gap-2">
          <p className="min-w-0 flex-1 truncate text-[12px]">
            <span className="font-semibold text-fg">{name}</span>
            <span className="ml-1.5 tabular-nums text-muted">{span(sc.start, sc.end)}</span>
          </p>
        </div>
        <ol aria-label={name} className="mt-1 flex flex-wrap gap-x-[7px] gap-y-2.5 pl-0.5">
          {shots.slice(sc.first, sc.last + 1).map((s, j) => tile(s, sc.first + j))}
        </ol>
        {open >= sc.first && open <= sc.last && detail(sc)}
      </li>
    );
  };

  return (
    <div>
      <div className="mb-2 flex items-center gap-2">
        <p className="text-[13px] font-medium text-muted">{t.studio.montage}</p>
        {c && structure && (
          <label className="ml-auto flex items-center gap-1.5 text-[12px] text-subtle">
            {t.splitter.sensitivity}
            <select
              value={sensitivity}
              disabled={running}
              onChange={(e) => reanalyze(e.target.value as SceneSensitivity)}
              className="h-7 rounded-lg border border-line bg-raised/60 px-1.5 text-[12px] text-fg outline-none focus:border-accent"
            >
              {(["low", "balanced", "high"] as const).map((v) => (
                <option key={v} value={v} title={t.splitter.sensitivities[v].hint}>
                  {t.splitter.sensitivities[v].label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {c && structure && (
        <ol ref={list} aria-label={t.studio.montageShots} className="relative max-h-[520px] space-y-1.5 overflow-y-auto pr-0.5">
          {scenes.map((sc) => sceneCard(sc))}
        </ol>
      )}

      {waiting && (
        <p className="mt-2 flex items-center gap-2 text-xs text-muted" aria-live="polite">
          <IconSpinner className="h-3.5 w-3.5 text-accent" />
          {t.studio.montageRunning}
        </p>
      )}
      {running && (
        <p className="mt-2 flex items-center gap-2 text-xs tabular-nums text-muted" aria-live="polite">
          <IconSpinner className="h-3.5 w-3.5 text-accent" />
          {t.studio.imageAnalysis(Math.round((status.kind === "running" ? status.progress : 0) * 100))}
        </p>
      )}
      {status.kind === "error" && (
        <p role="alert" className="mt-2 flex items-start gap-2 text-xs text-danger">
          <IconAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {status.message}
        </p>
      )}

      {pending && (
        <div
          role="alertdialog"
          aria-label={t.splitter.confirmText}
          // Échap : « Non » (les corrections du découpage sont gardées).
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.preventDefault();
            setPending(null);
          }}
          className="mt-2 rounded-xl border border-warning/50 bg-warning/[0.07] p-2.5"
        >
          <p className="text-[12px] leading-snug text-fg">{t.splitter.confirmText}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button type="button" className={button("primary", "sm")} onClick={() => void run(pending.sensitivity)}>
              {t.splitter.confirmYes}
            </button>
            <button type="button" autoFocus className={button("secondary", "sm")} onClick={() => setPending(null)}>
              {t.splitter.confirmNo}
            </button>
          </div>
        </div>
      )}

      {/* Actions du découpage : pleine largeur ; deux colonnes égales quand « Rétablir » est là. */}
      <div className={`mt-3 grid gap-1.5 ${structure?.edited && edits > 0 ? "grid-cols-2" : "grid-cols-1"}`}>
        {structure?.edited && edits > 0 && (
          <button type="button" disabled={running} onClick={() => edit(restoreAuto(structure))} title={t.splitter.restore} className={button("secondary", "sm", "w-full")}>
            {t.splitter.restoreShort}
          </button>
        )}
        <button
          type="button"
          disabled={running}
          onClick={() => (c ? reanalyze() : void run())}
          className={button(c || waiting ? "secondary" : "primary", "sm", "w-full")}
        >
          <IconSparkle className="h-3.5 w-3.5" />
          {c ? (structure?.edited ? t.splitter.reanalyze : t.studio.recompute) : t.studio.autoEdit}
        </button>
        {/* « Recadrage simple » (composition: null) masqué depuis le 12 novembre 2026 : tous les
            clips sont montés automatiquement en 9:16 (voir FramingPanel). */}
      </div>
    </div>
  );
}
