"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import EmptyState from "@/components/ui/EmptyState";
import { IconFilm, IconPauseFill, IconPlayFill } from "@/components/ui/icons";
import { t } from "@/i18n";
import { cuesInRange } from "@/lib/ai/transcript";
import { clamp, framingAt, setFramingAt } from "@/lib/edit-plan";
import { formatTime } from "@/lib/time";
import { useProject } from "@/state/project";
import { useTranscript } from "@/state/transcript";
import ClipEditor from "./ClipEditor";
import ClipPicker from "./ClipPicker";
import PreviewStage from "./PreviewStage";
import Timeline from "./Timeline";

/**
 * Étape « Monter » : choisir et régler les extraits.
 * Les données du projet viennent de l'état partagé ; ce composant ne gère
 * que la lecture (position, lecture/pause, raccourcis clavier).
 */
export default function Studio() {
  const {
    state,
    activeClip,
    activeNumber,
    activeErrors,
    updateActive,
    addDraft,
    removeClip,
    select,
  } = useProject();
  const { source, clips, draft, activeId } = state;
  const { state: transcript } = useTranscript();

  // Sous-titres : quand on change le début ou la fin de l'extrait, on reprend ceux de la transcription.
  useEffect(() => {
    const subs = activeClip?.subtitles;
    if (!activeClip || !subs || transcript.status !== "done") return;
    const cues = cuesInRange(transcript.cues, activeClip.start, activeClip.end);
    const same =
      cues.length === subs.cues.length &&
      cues[0]?.start === subs.cues[0]?.start &&
      cues[cues.length - 1]?.end === subs.cues[subs.cues.length - 1]?.end;
    if (!same) updateActive({ subtitles: { ...subs, cues } });
  }, [activeClip, transcript, updateActive]);

  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const stopAt = useRef<number | null>(null);

  // Pendant la lecture : position fluide + arrêt automatique en fin d'extrait.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const v = videoRef.current;
      if (v) {
        setTime(v.currentTime);
        if (stopAt.current !== null && v.currentTime >= stopAt.current) {
          v.pause();
          stopAt.current = null;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  const seek = useCallback((at: number) => {
    const v = videoRef.current;
    if (!v) return;
    stopAt.current = null;
    v.currentTime = at;
    setTime(at);
  }, []);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    stopAt.current = null;
    if (v.paused) v.play().catch(console.error);
    else v.pause();
  }, []);

  const playActive = () => {
    const v = videoRef.current;
    if (!v || !activeClip) return;
    v.currentTime = activeClip.start;
    setTime(activeClip.start);
    stopAt.current = activeClip.end;
    v.play().catch(console.error);
  };

  const selectClip = (id: string) => {
    select(id);
    const clip = clips.find((c) => c.id === id);
    if (clip) seek(clip.start);
  };

  // Raccourcis : Espace = lecture, I = début, O = fin.
  useEffect(() => {
    if (!source) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(tag) || e.ctrlKey || e.metaKey) return;
      if (e.key === " ") {
        e.preventDefault();
        togglePlay();
      } else if (e.key.toLowerCase() === "i") {
        updateActive({ start: videoRef.current?.currentTime ?? 0 });
      } else if (e.key.toLowerCase() === "o") {
        updateActive({ end: videoRef.current?.currentTime ?? 0 });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [source, togglePlay, updateActive]);

  if (!source || !activeClip) {
    return (
      <EmptyState
        icon={<IconFilm className="h-5 w-5" />}
        title={t.studio.noVideoTitle}
        text={t.studio.noVideoText}
        href="/"
        action={t.studio.noVideoAction}
      />
    );
  }

  const duration = source.info.duration;
  // Instant où s'applique un réglage de cadrage : la tête de lecture, ramenée dans l'extrait.
  const framingTime = clamp(time, activeClip.start, activeClip.end);

  return (
    <main className="grid flex-1 content-start gap-3 p-3 sm:gap-4 sm:p-4 xl:grid-cols-[minmax(0,1fr)_360px]">
      <div className="min-w-0 space-y-3 sm:space-y-4">
        <PreviewStage
          url={source.url}
          info={source.info}
          clip={activeClip}
          position={framingAt(activeClip.framing, framingTime)}
          onPositionChange={(pos) => updateActive({ framing: setFramingAt(activeClip.framing, framingTime, pos) })}
          time={time}
          videoRef={videoRef}
          onPlayingChange={setPlaying}
        />
        <div className="rounded-2xl border border-line bg-surface p-3 sm:p-4">
          <div className="mb-3 flex items-center gap-3">
            <button
              type="button"
              onClick={togglePlay}
              aria-label={playing ? "Pause" : "Lecture"}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-fg text-canvas transition-transform duration-150 hover:scale-105 active:scale-95"
            >
              {playing ? <IconPauseFill className="h-3.5 w-3.5" /> : <IconPlayFill className="ml-0.5 h-3.5 w-3.5" />}
            </button>
            <p className="text-sm font-medium tabular-nums">
              {formatTime(time)} <span className="font-normal text-subtle">/ {formatTime(duration)}</span>
            </p>
            <p className="ml-auto hidden items-center gap-3 text-xs text-subtle md:flex">
              <Shortcut keys="Espace" label="lecture" />
              <Shortcut keys="I" label="début" />
              <Shortcut keys="O" label="fin" />
            </p>
          </div>
          <Timeline
            duration={duration}
            time={time}
            clips={clips}
            draft={draft}
            activeId={activeId}
            onSeek={seek}
            onSelect={selectClip}
          />
        </div>
      </div>

      <aside className="min-w-0 space-y-3 sm:space-y-4">
        <ClipEditor
          clip={activeClip}
          clipNumber={activeNumber}
          info={source.info}
          time={time}
          errors={activeErrors}
          onChange={updateActive}
          onPlay={playActive}
          onAdd={addDraft}
          onRemove={() => activeId && removeClip(activeId)}
          onNew={() => select(null)}
          onSeek={seek}
        />
        <ClipPicker clips={clips} activeId={activeId} onSelect={selectClip} />
      </aside>
    </main>
  );
}

function Shortcut({ keys, label }: { keys: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <kbd className="rounded-md border border-line-strong bg-raised px-1.5 py-px text-[11px] font-semibold text-muted">
        {keys}
      </kbd>
      {label}
    </span>
  );
}
