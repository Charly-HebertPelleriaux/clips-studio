"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "@/i18n";
import { formatTime } from "@/lib/time";
import { useProject } from "@/state/project";
import ClipEditor from "./ClipEditor";
import ClipPicker from "./ClipPicker";
import PreviewStage from "./PreviewStage";
import Timeline from "./Timeline";

/**
 * Étape 2 du parcours : choisir et régler les extraits.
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
      <main className="mx-auto max-w-lg px-6 py-20 text-center">
        <h1 className="font-display text-2xl font-bold">{t.studio.noVideoTitle}</h1>
        <p className="mt-3 text-dim">{t.studio.noVideoText}</p>
        <Link
          href="/nouveau"
          className="mt-8 inline-block rounded-full bg-accent px-6 py-3 font-semibold text-accent-ink hover:brightness-105"
        >
          {t.studio.noVideoAction}
        </Link>
      </main>
    );
  }

  const duration = source.info.duration;

  return (
    <main className="grid gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-4">
        <PreviewStage
          url={source.url}
          info={source.info}
          aspect={activeClip.aspect}
          framing={activeClip.framing}
          onFramingChange={(framing) => updateActive({ framing })}
          videoRef={videoRef}
          onPlayingChange={setPlaying}
        />
        <div className="rounded-2xl bg-panel p-4">
          <div className="mb-3 flex items-center gap-4">
            <button
              type="button"
              onClick={togglePlay}
              aria-label={playing ? "Pause" : "Lecture"}
              className="grid h-10 w-10 place-items-center rounded-full bg-white text-ink"
            >
              {playing ? "❚❚" : "▶"}
            </button>
            <p className="text-sm tabular-nums">
              {formatTime(time)} <span className="text-dim">/ {formatTime(duration)}</span>
            </p>
            <p className="ml-auto hidden text-xs text-dim md:block">
              Espace : lecture · I : début · O : fin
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

      <aside className="space-y-4">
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
        />
        <ClipPicker clips={clips} activeId={activeId} onSelect={selectClip} />
      </aside>
    </main>
  );
}
