"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import EmptyState from "@/components/ui/EmptyState";
import { IconFilm, IconPauseFill, IconPlayFill } from "@/components/ui/icons";
import { t } from "@/i18n";
import { cuesInRange } from "@/lib/ai/transcript";
import type { Moment } from "@/lib/ai/moments";
import { clamp, framingAt } from "@/lib/edit-plan";
import { withShortcut } from "@/lib/shortcuts";
import { formatTime } from "@/lib/time";
import { useClipExport } from "@/state/useClipExport";
import { useMomentClips } from "@/state/useMomentClips";
import { useProject } from "@/state/project";
import { useTranscript } from "@/state/transcript";
import { useIsMac, useShortcuts } from "@/state/useShortcuts";
import ClipEditor from "./ClipEditor";
import CompositionStage from "./CompositionStage";
import ExportPanel from "./ExportPanel";
import MomentsPanel from "./MomentsPanel";
import type { OverlayTarget, Place } from "./OverlayHandle";
import PreviewStage from "./PreviewStage";
import Timeline from "./Timeline";

/**
 * Studio de montage individuel (refonte du 12 novembre 2026) : un seul clip à la fois, celui
 * choisi dans les Résultats (« Modifier ») ou dans les moments forts (« Sélectionner »).
 * On n'y voit que ce clip et sa timeline ; on règle le montage intelligent, l'accroche et les
 * sous-titres (déplaçables à la souris dans l'aperçu), puis on l'exporte (onglet Exportation).
 * Ce composant gère la lecture (position, lecture/pause, raccourcis) ; les données du projet
 * viennent de l'état partagé.
 */
export default function Studio() {
  const { state, activeClip, activeErrors, updateActive, select, busy } = useProject();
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
    if (!same) updateActive({ subtitles: { ...subs, cues } });
  }, [clip, transcript, updateActive]);

  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const bounds = useRef({ start: 0, end: 0 });
  bounds.current = { start: clip?.start ?? 0, end: clip?.end ?? 0 };

  // Pendant la lecture : position fluide, et arrêt à la fin du clip.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const v = videoRef.current;
      if (v) {
        setTime(v.currentTime);
        if (v.currentTime >= bounds.current.end) v.pause();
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
      if (v.currentTime >= bounds.current.end && !v.paused) {
        v.pause();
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

  // Nouveau clip ouvert : la tête de lecture se place sur son début.
  const clipId = clip?.id;
  const clipStart = clip?.start;
  useEffect(() => {
    if (clipId === undefined || clipStart === undefined) return;
    videoRef.current?.pause();
    seek(clipStart);
  }, [clipId, clipStart, seek]);

  /** Avance ou recule de quelques secondes, sans sortir du clip. */
  const seekBy = useCallback(
    (delta: number) => {
      const v = videoRef.current;
      if (!v) return;
      seek(clamp(v.currentTime + delta, bounds.current.start, bounds.current.end));
    },
    [seek],
  );

  /** Lecture / pause ; à la fin du clip (ou hors du clip), la lecture repart du début. */
  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (!v.paused) return v.pause();
    const { start, end } = bounds.current;
    if (v.currentTime < start || v.currentTime >= end - 0.05) v.currentTime = start;
    v.play().catch(console.error);
  }, []);

  // Raccourcis (voir lib/shortcuts.ts) : mêmes fonctions que les boutons de l'écran.
  useShortcuts(
    {
      playPause: () => togglePlay(),
      seekBack: (e) => seekBy(e.shiftKey ? -5 : -1),
      seekForward: (e) => seekBy(e.shiftKey ? 5 : 1),
      // Échap dans un champ (accroche) : on en sort, les raccourcis reviennent.
      leaveField: (e) => (e.target as HTMLElement).blur(),
    },
    Boolean(source),
  );

  // ---------- Moments forts : changer de clip, ou en exporter un autre ----------
  const clipIdOf = (m: Moment) => {
    const a = actionFor(m);
    return a.kind === "create" ? null : a.clipId;
  };
  const exportMoment = (m: Moment) => {
    const id = ensureClip(m);
    if (id) exportWhenReady(id);
  };
  const title = clip ? (analysis.status === "done" ? analysis.moments.find((m) => clipIdOf(m) === clip.id)?.title : null) || null : null;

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

  const length = clip.end - clip.start;
  // Accroche ou sous-titres déplacés à la souris dans l'aperçu.
  const place = (target: OverlayTarget, at: Place) => {
    if (target === "hook" && clip.hook) updateActive({ hook: { ...clip.hook, place: at } });
    if (target === "subtitles" && clip.subtitles) updateActive({ subtitles: { ...clip.subtitles, place: at } });
  };
  const stageProps = { url: source.url, info: source.info, clip, time, videoRef, onPlayingChange: setPlaying, onPlace: place };

  return (
    <main className="grid flex-1 content-start gap-3 p-3 sm:gap-4 sm:p-4 xl:grid-cols-[minmax(0,1fr)_360px]">
      <div className="min-w-0 space-y-3 sm:space-y-4">
        {composed ? (
          <CompositionStage {...stageProps} />
        ) : (
          // Sans montage automatique (en cours, ou ancien clip) : zone 9:16 gardée, sans recadrage à la main.
          <PreviewStage {...stageProps} position={framingAt(clip.framing, clamp(time, clip.start, clip.end))} />
        )}
        <div className="rounded-2xl border border-line bg-surface p-3 sm:p-4">
          <div className="mb-3 flex items-center gap-3">
            <button
              type="button"
              onClick={togglePlay}
              aria-label={playing ? "Pause" : "Lecture"}
              title={withShortcut(playing ? "Pause" : "Lecture", "playPause", mac)}
              aria-keyshortcuts="Space"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-fg text-canvas transition-transform hover:scale-105 active:scale-95"
            >
              {playing ? <IconPauseFill className="h-3.5 w-3.5" /> : <IconPlayFill className="ml-0.5 h-3.5 w-3.5" />}
            </button>
            <p className="text-sm font-medium tabular-nums">
              {formatTime(clamp(time, clip.start, clip.end) - clip.start)}{" "}
              <span className="font-normal text-subtle">/ {formatTime(length)}</span>
            </p>
          </div>
          <Timeline
            start={clip.start}
            end={clip.end}
            time={time}
            onSeek={seek}
            segments={clip.composition?.segments}
            cues={clip.subtitles?.cues}
          />
        </div>
        <MomentsPanel
          onSelect={openMoment}
          onExport={exportMoment}
          isCurrent={(m) => clipIdOf(m) === clip.id}
          exportOf={(m) => {
            const id = clipIdOf(m);
            return id ? exports[id] : undefined;
          }}
          exportDisabled={busy}
        />
      </div>

      <aside className="min-w-0 space-y-3 sm:space-y-4">
        <ClipEditor
          clip={clip}
          title={title}
          info={source.info}
          time={time}
          errors={activeErrors}
          onChange={updateActive}
          onSeek={seek}
        />
        <ExportPanel clip={clip} />
      </aside>
    </main>
  );
}
