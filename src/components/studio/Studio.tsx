"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import EmptyState from "@/components/ui/EmptyState";
import { IconFilm, IconPauseFill, IconPlayFill } from "@/components/ui/icons";
import { t } from "@/i18n";
import { cuesInRange } from "@/lib/ai/transcript";
import type { Moment } from "@/lib/ai/moments";
import { clamp, createClip, framingAt, HOOK_MAX_LENGTH, overlappingClip, setFramingAt } from "@/lib/edit-plan";
import { formatTime } from "@/lib/time";
import { useProject } from "@/state/project";
import { useAuth } from "@/state/auth";
import { useTranscript } from "@/state/transcript";
import { useIsMac, useShortcuts } from "@/state/useShortcuts";
import { withShortcut } from "@/lib/shortcuts";
import ClipEditor from "./ClipEditor";
import ClipPicker from "./ClipPicker";
import MomentsPanel from "./MomentsPanel";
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
    addClip,
    removeClip,
    select,
  } = useProject();
  const { source, clips, draft, activeId } = state;
  const { state: transcript, analysis } = useTranscript();
  const { status: account } = useAuth();
  const mac = useIsMac();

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

  // Filet de sécurité : quand l'onglet n'est pas affiché, le navigateur suspend la boucle ci-dessus,
  // mais l'événement « timeupdate » (≈ 4 fois par seconde) continue : l'aperçu s'arrête quand même.
  const sourceUrl = source?.url;
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onTime = () => {
      if (stopAt.current !== null && v.currentTime >= stopAt.current) {
        v.pause();
        stopAt.current = null;
        setTime(v.currentTime);
      }
    };
    v.addEventListener("timeupdate", onTime);
    return () => v.removeEventListener("timeupdate", onTime);
  }, [sourceUrl]);

  const seek = useCallback((at: number) => {
    const v = videoRef.current;
    if (!v) return;
    stopAt.current = null;
    v.currentTime = at;
    setTime(at);
  }, []);

  /** Avance ou recule de quelques secondes (flèches du clavier), comme la timeline. */
  const seekBy = useCallback(
    (delta: number) => {
      const v = videoRef.current;
      if (!v || !source) return;
      seek(clamp(v.currentTime + delta, 0, source.info.duration));
    },
    [seek, source],
  );

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    stopAt.current = null;
    if (v.paused) v.play().catch(console.error);
    else v.pause();
  }, []);

  const playRange = (start: number, end: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = start;
    setTime(start);
    stopAt.current = end;
    v.play().catch(console.error);
  };
  const playActive = () => activeClip && playRange(activeClip.start, activeClip.end);

  /**
   * Moment proposé par l'IA → extrait prêt, ouvert tout de suite dans l'éditeur :
   * bornes, accroche (champ « Accroche » rempli) et sous-titres karaoké (si transcription).
   */
  const addMoment = (m: Moment) => {
    const clip = createClip(m.start, m.end, draft?.aspect ?? state.defaultAspect);
    if (m.hook) clip.hook = { text: m.hook.slice(0, HOOK_MAX_LENGTH), position: "top", duration: null };
    if (transcript.status === "done") {
      clip.subtitles = { style: "karaoke", cues: cuesInRange(transcript.cues, m.start, m.end) };
    }
    addClip(clip, { select: true });
    seek(m.start);
  };
  /** Numéro de l'extrait que ce moment chevaucherait (ajout impossible), sinon null. */
  const conflictOf = (m: Moment) => (isAdded(m) ? null : (overlappingClip(m, clips)?.number ?? null));
  const isAdded = (m: Moment) =>
    clips.some((c) => Math.abs(c.start - m.start) < 0.05 && Math.abs(c.end - m.end) < 0.05);

  const selectClip = (id: string) => {
    select(id);
    const clip = clips.find((c) => c.id === id);
    if (clip) seek(clip.start);
  };

  // Raccourcis (voir lib/shortcuts.ts) : mêmes fonctions que les boutons de l'écran.
  const canAdd = activeId === null && activeErrors.length === 0;
  const addRef = useRef({ canAdd, addDraft });
  addRef.current = { canAdd, addDraft };
  useShortcuts(
    {
      playPause: () => togglePlay(),
      markStart: () => updateActive({ start: videoRef.current?.currentTime ?? 0 }),
      markEnd: () => updateActive({ end: videoRef.current?.currentTime ?? 0 }),
      seekBack: (e) => seekBy(e.shiftKey ? -5 : -1),
      seekForward: (e) => seekBy(e.shiftKey ? 5 : 1),
      // « Ajouter à la liste » : seulement quand le bouton est là et actif.
      addClip: (e) => {
        // Depuis le champ « Début » ou « Fin » : Entrée vient d'y valider la saisie ; on ajoute
        // l'extrait juste après, une fois cette valeur prise en compte (même résultat que le bouton).
        if ((e.target as HTMLElement).tagName === "INPUT") {
          setTimeout(() => addRef.current.canAdd && addRef.current.addDraft(), 0);
          return;
        }
        return canAdd ? addDraft() : false;
      },
      // Échap dans un champ (début, fin, accroche) : on en sort, les raccourcis reviennent.
      leaveField: (e) => (e.target as HTMLElement).blur(),
    },
    Boolean(source),
  );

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
              title={withShortcut(playing ? "Pause" : "Lecture", "playPause", mac)}
              aria-keyshortcuts="Space"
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
            onEdit={(id, patch) => {
              if (id !== activeId) select(id);
              updateActive(patch);
            }}
            suggestions={account === "signed-in" && analysis.status === "done" ? analysis.moments : []}
          />
        </div>
        <MomentsPanel
          onPreview={(m) => playRange(m.start, m.end)}
          onAdd={addMoment}
          isAdded={isAdded}
          conflictOf={conflictOf}
        />
      </div>

      <aside className="min-w-0 space-y-3 sm:space-y-4">
        <ClipEditor
          clip={activeClip}
          clipNumber={activeNumber}
          info={source.info}
          time={time}
          errors={activeErrors}
          notice={state.notice}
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
