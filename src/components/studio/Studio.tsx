"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import EmptyState from "@/components/ui/EmptyState";
import { IconFilm, IconPauseFill, IconPlayFill } from "@/components/ui/icons";
import { t } from "@/i18n";
import { cuesInRange } from "@/lib/ai/transcript";
import type { Moment } from "@/lib/ai/moments";
import { clamp, framingAt } from "@/lib/edit-plan";
import { requestSeek, takeSeek } from "@/lib/playback";
import { withShortcut } from "@/lib/shortcuts";
import { formatTime } from "@/lib/time";
import { displayClip, outputDuration, outputToSource, skipTarget, sourceToOutput } from "@/lib/tighten";
import { useClipExport } from "@/state/useClipExport";
import { useLevelPreview } from "@/state/useLevelPreview";
import { useMomentClips } from "@/state/useMomentClips";
import { useProject } from "@/state/project";
import { useTranscript } from "@/state/transcript";
import { useDismiss, useIsMac, useShortcuts } from "@/state/useShortcuts";
import { removeBrollSlot } from "@/lib/broll/plan";
import ClipEditor, { type ClipTab } from "./ClipEditor";
import CompositionStage from "./CompositionStage";
import ExportPanel from "./ExportPanel";
import MomentsPanel from "./MomentsPanel";
import type { OverlayTarget, Place } from "./OverlayHandle";
import PreviewStage from "./PreviewStage";
import StudioSearch from "./StudioSearch";
import Timeline from "./Timeline";

/**
 * Studio de montage individuel (refonte du 12 novembre 2026) : un seul clip à la fois, celui
 * choisi dans les Résultats (« Modifier ») ou dans les moments forts (« Sélectionner »).
 * On n'y voit que ce clip et sa timeline ; on règle le montage intelligent, l'accroche et les
 * sous-titres (déplaçables à la souris dans l'aperçu), les silences et hésitations (retirés : la
 * lecture saute ces passages, comme l'export), puis on l'exporte (onglet Exportation).
 * En haut à gauche : « Rechercher » (StudioSearch), le même tiroir que sur la page Résultats.
 * Ce composant gère la lecture (position, lecture/pause, raccourcis) ; les données du projet
 * viennent de l'état partagé.
 */
export default function Studio() {
  const { state, activeClip, activeErrors, updateActive, undo, redo, select, busy } = useProject();
  const { source, clips, activeId, exports } = state;
  const { state: transcript, analysis } = useTranscript();
  const { actionFor, ensureClip, openMoment } = useMomentClips();
  const { exportWhenReady } = useClipExport();
  const mac = useIsMac();
  const clip = activeId ? activeClip : null;

  // Arrivée sans clip choisi (étape « Monter », projet rouvert) : le premier clip s'ouvre.
  useEffect(() => {
    if (!activeId && clips.length > 0) select(clips[0].id);
  }, [activeId, clips, select]);

  // Sous-titres : si les bornes du clip changent, on reprend ceux de la transcription.
  useEffect(() => {
    const subs = clip?.subtitles;
    if (!clip || !subs || transcript.status !== "done") return;
    const cues = cuesInRange(transcript.cues, clip.start, clip.end);
    const same =
      cues.length === subs.cues.length &&
      cues[0]?.start === subs.cues[0]?.start &&
      cues[cues.length - 1]?.end === subs.cues[subs.cues.length - 1]?.end;
    if (!same) updateActive({ subtitles: { ...subs, cues } }, { history: false });
  }, [clip, transcript, updateActive]);

  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const bounds = useRef({ start: 0, end: 0 });
  bounds.current = { start: clip?.start ?? 0, end: clip?.end ?? 0 };
  /** Lecture d'un passage (plan, scène) : arrêt à sa fin. */
  const stopAt = useRef<number | null>(null);
  const clipRef = useRef(clip);
  clipRef.current = clip;

  /** Passage retiré (hésitation, silence) juste devant : la lecture saute à sa fin. */
  const skipCut = (v: HTMLVideoElement) => {
    const c = clipRef.current;
    const to = c && !v.paused ? skipTarget(c, v.currentTime, 0.03) : null;
    if (to !== null) v.currentTime = to;
  };

  // Pendant la lecture : position fluide, passages retirés sautés, et arrêt à la fin du clip.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const v = videoRef.current;
      if (v) {
        skipCut(v);
        setTime(v.currentTime);
        if (v.currentTime >= Math.min(bounds.current.end, stopAt.current ?? Infinity)) {
          v.pause();
          stopAt.current = null;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  // Filet de sécurité : onglet caché, la boucle ci-dessus est suspendue mais « timeupdate »
  // (≈ 4 fois par seconde) continue : la lecture s'arrête quand même à la fin du clip.
  const sourceUrl = source?.url;
  const composed = Boolean(clip?.composition?.segments.length);
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onTime = () => {
      skipCut(v);
      if (v.currentTime >= Math.min(bounds.current.end, stopAt.current ?? Infinity) && !v.paused) {
        v.pause();
        stopAt.current = null;
        setTime(v.currentTime);
      }
    };
    v.addEventListener("timeupdate", onTime);
    return () => v.removeEventListener("timeupdate", onTime);
  }, [sourceUrl, composed]);

  const seek = useCallback((at: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = at;
    setTime(at);
  }, []);

  // En changeant d'aperçu (montage automatique prêt), le nouveau lecteur reprend à la même position.
  const timeRef = useRef(time);
  timeRef.current = time;
  useEffect(() => {
    const v = videoRef.current;
    if (v && Math.abs(v.currentTime - timeRef.current) > 0.05) v.currentTime = timeRef.current;
    setPlaying(false);
  }, [composed]);

  // Nouveau clip ouvert : la tête de lecture se place sur son début, ou sur le passage retrouvé
  // par la recherche dans la transcription (clip ouvert ou créé depuis la recherche).
  const clipId = clip?.id;
  const clipStart = clip?.start;
  useEffect(() => {
    if (clipId === undefined || clipStart === undefined) return;
    videoRef.current?.pause();
    seek(takeSeek(clipId) ?? clipStart);
  }, [clipId, clipStart, seek]);

  /** Avance ou recule de quelques secondes du clip monté (passages retirés non comptés). */
  const seekBy = useCallback(
    (delta: number) => {
      const v = videoRef.current;
      const c = clipRef.current;
      if (!v || !c) return;
      seek(outputToSource(c, clamp(sourceToOutput(c, v.currentTime) + delta, 0, outputDuration(c))));
    },
    [seek],
  );

  /** Lecture / pause ; à la fin du clip (ou hors du clip), la lecture repart du début. */
  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    stopAt.current = null;
    if (!v.paused) return v.pause();
    const { start, end } = bounds.current;
    // Au début : un silence retiré en tête de clip est sauté tout de suite.
    if (v.currentTime < start || v.currentTime >= end - 0.05) v.currentTime = clipRef.current ? outputToSource(clipRef.current, 0) : start;
    // Pause demandée avant le début effectif de la lecture : pas une erreur.
    v.play().catch((e: unknown) => {
      if ((e as { name?: string } | null)?.name !== "AbortError") console.error(e);
    });
  }, []);

  // Volume harmonisé entendu dans l'aperçu (Web Audio API), comme à l'export.
  useLevelPreview(videoRef, clip ?? null, playing, `${sourceUrl}|${composed}`, source?.file ?? null);

  // B-Roll sélectionné dans la timeline (carte mise en avant dans la liste des B-Roll) ; Échap désélectionne.
  const [brollSel, setBrollSel] = useState<string | null>(null);
  // Onglet du panneau du clip : chaque piste de la timeline ouvre le sien ; un autre clip ramène aux « Réglages ».
  const [panel, setPanel] = useState<ClipTab>("settings");
  useEffect(() => {
    setBrollSel(null);
    setPanel("settings");
  }, [clipId]);
  const selectFromTimeline = useCallback((id: string | null) => {
    setBrollSel(id);
    setPanel(id ? "broll" : "settings");
  }, []);
  const openTab = useCallback((tab: ClipTab) => {
    if (tab !== "broll") setBrollSel(null);
    setPanel(tab);
  }, []);
  // Recliquer sur le clip déjà ouvert ne change pas clipId : on revient aussi aux « Réglages ».
  const selectMoment = useCallback(
    (m: Moment) => {
      setPanel("settings");
      openMoment(m);
    },
    [openMoment],
  );
  useDismiss(brollSel !== null, () => setBrollSel(null));

  // Raccourcis (voir lib/shortcuts.ts) : mêmes fonctions que les boutons de l'écran. Échap dans
  // un champ (accroche, sous-titres) en fait sortir : règle commune à toutes les pages
  // (GlobalInteractions).
  useShortcuts(
    {
      playPause: () => togglePlay(),
      seekBack: (e) => seekBy(e.shiftKey ? -5 : -1),
      seekForward: (e) => seekBy(e.shiftKey ? 5 : 1),
      seekStart: () => seekBy(-Infinity),
      seekEnd: () => seekBy(Infinity),
      deleteSelection: () => {
        const broll = clipRef.current?.broll;
        if (!brollSel || !broll?.slots.some((s) => s.id === brollSel)) return false;
        updateActive({ broll: removeBrollSlot(broll, brollSel) });
        setBrollSel(null);
      },
      undo,
      redo,
    },
    Boolean(source),
  );

  // ---------- Moments forts : changer de clip, ou en exporter un autre ----------
  // Fonctions stables (useCallback) : le panneau des moments forts, mémorisé, n'est pas redessiné
  // à chaque image pendant la lecture.
  const clipIdOf = useCallback(
    (m: Moment) => {
      const a = actionFor(m);
      return a.kind === "create" ? null : a.clipId;
    },
    [actionFor],
  );
  // ---------- Recherche dans la transcription ----------
  const stageRef = useRef<HTMLDivElement>(null);
  /** Passage du clip ouvert : la lecture s'y place et démarre (passages retirés déjà sautés). */
  const seekAndPlay = useCallback(
    (at: number) => {
      const v = videoRef.current;
      if (!v) return;
      stopAt.current = null;
      seek(at);
      stageRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      v.play().catch((e: unknown) => {
        if ((e as { name?: string } | null)?.name !== "AbortError") console.error(e);
      });
    },
    [seek],
  );
  /** Passage dans un autre clip : ce clip s'ouvre, placé sur le passage. */
  const openClipAt = useCallback(
    (id: string, at: number) => {
      requestSeek(id, at);
      select(id);
    },
    [select],
  );
  /** Passage hors des clips : un nouveau clip s'ouvre, placé sur le passage. */
  const createClipAt = useCallback(
    (range: { start: number; end: number }, at: number) => {
      const id = ensureClip({ ...range, score: 0, title: "", reason: "", hook: "" }, { select: true });
      if (id) requestSeek(id, at);
    },
    [ensureClip],
  );
  /** Un aperçu de la recherche démarre : le lecteur du clip s'arrête. */
  const pauseMain = useCallback(() => videoRef.current?.pause(), []);

  const exportMoment = useCallback(
    (m: Moment) => {
      const id = ensureClip(m);
      if (id) exportWhenReady(id);
    },
    [ensureClip, exportWhenReady],
  );
  const currentId = clip?.id;
  const isCurrent = useCallback((m: Moment) => clipIdOf(m) === currentId, [clipIdOf, currentId]);
  const exportOf = useCallback(
    (m: Moment) => {
      const id = clipIdOf(m);
      return id ? exports[id] : undefined;
    },
    [clipIdOf, exports],
  );
  const moment = clip && analysis.status === "done" ? analysis.moments.find((m) => clipIdOf(m) === clip.id) : undefined;
  const title = moment?.title || null;
  // Aperçu : les mots retirés (hésitations) disparaissent aussi des sous-titres, comme à l'export.
  // Calculé une fois par version du clip, pas à chaque image de la lecture.
  const shownClip = useMemo(() => (clip ? displayClip(clip) : null), [clip]);

  if (!source) {
    return (
      <EmptyState icon={<IconFilm className="h-5 w-5" />} title={t.studio.noVideoTitle} href="/" action={t.studio.noVideoAction} />
    );
  }
  if (!clip) {
    return (
      <EmptyState icon={<IconFilm className="h-5 w-5" />} title={t.studio.noClipTitle} href="/resultats" action={t.studio.noClipAction} />
    );
  }

  const length = outputDuration(clip);
  // Accroche ou sous-titres déplacés à la souris dans l'aperçu.
  const place = (target: OverlayTarget, at: Place) => {
    if (target === "hook" && clip.hook) updateActive({ hook: { ...clip.hook, place: at } });
    if (target === "subtitles" && clip.subtitles) updateActive({ subtitles: { ...clip.subtitles, place: at } });
  };
  // Clic sur l'aperçu : lecture / pause, comme sur les cartes des Résultats.
  const stageProps = {
    url: source.url,
    info: source.info,
    clip: shownClip ?? displayClip(clip),
    time,
    videoRef,
    onPlayingChange: setPlaying,
    onPlace: place,
    onTogglePlay: togglePlay,
  };

  return (
    <main className="grid flex-1 content-start gap-3 p-3 sm:gap-4 sm:p-4 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0 space-y-3 sm:space-y-4">
        <div ref={stageRef} className="relative scroll-mt-3">
          {/* Posé à côté de l'aperçu : ne le fait pas descendre. */}
          <div className="mb-3 sm:absolute sm:left-0 sm:top-0 sm:z-10 sm:mb-0">
            <StudioSearch
              currentClipId={clip.id}
              onSeekCurrent={seekAndPlay}
              onOpenClip={openClipAt}
              onCreateClip={createClipAt}
              onPreviewPlay={pauseMain}
            />
          </div>
          {composed ? (
            <CompositionStage {...stageProps} />
          ) : (
            // Sans montage automatique (en cours, ou ancien clip) : zone 9:16 gardée, sans recadrage à la main.
            <PreviewStage {...stageProps} position={framingAt(clip.framing, clamp(time, clip.start, clip.end))} />
          )}
        </div>
        <Timeline
          clip={clip}
          time={time}
          onSeek={seek}
          tab={panel}
          onTab={openTab}
          selectedBroll={brollSel}
          onSelectBroll={selectFromTimeline}
          controls={
            <>
              <button
                type="button"
                onClick={togglePlay}
                aria-label={playing ? t.studio.pause : t.studio.play}
                title={withShortcut(playing ? t.studio.pause : t.studio.play, "playPause", mac)}
                aria-keyshortcuts="Space"
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-fg text-canvas transition-transform hover:scale-105 active:scale-95"
              >
                {playing ? <IconPauseFill className="h-3 w-3" /> : <IconPlayFill className="ml-0.5 h-3 w-3" />}
              </button>
              <p className="text-[13px] font-semibold tabular-nums">
                {formatTime(sourceToOutput(clip, time))} <span className="font-normal text-subtle">/ {formatTime(length)}</span>
              </p>
            </>
          }
        />
        <MomentsPanel
          onSelect={selectMoment}
          onExport={exportMoment}
          isCurrent={isCurrent}
          exportOf={exportOf}
          exportDisabled={busy}
        />
      </div>

      <aside className="min-w-0 space-y-3 sm:space-y-4 xl:sticky xl:top-[4.5rem] xl:max-h-[calc(100dvh-5.5rem)] xl:self-start xl:overflow-y-auto">
        <ClipEditor
          clip={clip}
          title={title}
          info={source.info}
          time={time}
          errors={activeErrors}
          onChange={updateActive}
          onSeek={seek}
          onListen={seekAndPlay}
          selectedBroll={brollSel}
          onSelectBroll={setBrollSel}
          tab={panel}
          onTab={openTab}
        />
        <ExportPanel clip={clip} moment={moment} />
      </aside>
    </main>
  );
}
