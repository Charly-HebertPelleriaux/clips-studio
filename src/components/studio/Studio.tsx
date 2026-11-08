"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Logo from "@/components/Logo";
import { PRODUCT } from "@/config/product";
import {
  MIN_CLIP_SECONDS,
  clamp,
  createClip,
  validateClip,
  type Clip,
  type Resolution,
} from "@/lib/edit-plan";
import { formatTime } from "@/lib/time";
import { probeVideo, VideoReadError, type VideoInfo } from "@/lib/video/probe";
import { ExportError, exportClip, isExportSupported } from "@/lib/video/export-clip";
import Dropzone from "./Dropzone";
import PreviewStage from "./PreviewStage";
import Timeline from "./Timeline";
import ClipEditor from "./ClipEditor";
import ClipList, { type ExportState } from "./ClipList";

/** Durée proposée par défaut pour un nouvel extrait, en secondes. */
const DEFAULT_CLIP_SECONDS = 30;
const SAMPLE_URL = "/samples/demo.mp4";

interface Source {
  file: File;
  url: string;
  info: VideoInfo;
}

/**
 * Le studio : tout l'état de la session de montage vit ici.
 * Les sous-composants ne font qu'afficher et remonter les actions.
 */
export default function Studio() {
  const [source, setSource] = useState<Source | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [supported, setSupported] = useState(true);

  const [clips, setClips] = useState<Clip[]>([]);
  const [draft, setDraft] = useState<Clip | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [resolution, setResolution] = useState<Resolution>("1080p");
  const [exports, setExports] = useState<Record<string, ExportState>>({});

  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const stopAt = useRef<number | null>(null);
  const controllers = useRef(new Map<string, AbortController>());
  const clipsRef = useRef(clips);
  clipsRef.current = clips;

  const duration = source?.info.duration ?? 0;
  const activeClip = activeId ? (clips.find((c) => c.id === activeId) ?? null) : draft;
  const activeNumber = activeId ? clips.findIndex((c) => c.id === activeId) + 1 : null;
  const errors = activeClip && source ? validateClip(activeClip, duration) : [];
  const busy = Object.values(exports).some((e) => e.status === "running");

  useEffect(() => setSupported(isExportSupported()), []);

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

  // ---------- Vidéo source ----------

  const clearExports = useCallback(() => {
    controllers.current.forEach((c) => c.abort());
    setExports((prev) => {
      Object.values(prev).forEach((e) => e.status === "done" && URL.revokeObjectURL(e.url));
      return {};
    });
  }, []);

  const loadFile = async (file: File) => {
    setLoading(true);
    setLoadError(null);
    try {
      const info = await probeVideo(file);
      if (source) URL.revokeObjectURL(source.url);
      clearExports();
      setSource({ file, url: URL.createObjectURL(file), info });
      setClips([]);
      setActiveId(null);
      setDraft(createClip(0, Math.min(DEFAULT_CLIP_SECONDS, info.duration)));
      setTime(0);
    } catch (error) {
      console.error(error);
      setLoadError(
        error instanceof VideoReadError ? error.message : "Impossible de lire ce fichier vidéo.",
      );
    } finally {
      setLoading(false);
    }
  };

  const loadSample = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(SAMPLE_URL);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      await loadFile(new File([blob], `video-test-${PRODUCT.fileSlug}.mp4`, { type: "video/mp4" }));
    } catch (error) {
      console.error(error);
      setLoadError("La vidéo de test n'a pas pu être chargée.");
      setLoading(false);
    }
  };

  const closeVideo = () => {
    if (source) URL.revokeObjectURL(source.url);
    clearExports();
    setSource(null);
    setClips([]);
    setDraft(null);
    setActiveId(null);
  };

  // ---------- Lecture ----------

  const seek = useCallback((t: number) => {
    const v = videoRef.current;
    if (!v) return;
    stopAt.current = null;
    v.currentTime = t;
    setTime(t);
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

  // ---------- Extraits ----------

  const forgetExport = (id: string) =>
    setExports((prev) => {
      const e = prev[id];
      if (!e || e.status === "running") return prev;
      if (e.status === "done") URL.revokeObjectURL(e.url);
      const rest = { ...prev };
      delete rest[id];
      return rest;
    });

  const updateActive = useCallback(
    (patch: Partial<Clip>) => {
      if (!activeClip) return;
      const next: Clip = { ...activeClip, ...patch };
      next.start = clamp(next.start, 0, duration);
      next.end = clamp(next.end, 0, duration);
      if (activeId) {
        setClips((cs) => cs.map((c) => (c.id === activeId ? next : c)));
        forgetExport(activeId);
      } else {
        setDraft(next);
      }
    },
    [activeClip, activeId, duration],
  );

  const addDraft = () => {
    if (!draft || validateClip(draft, duration).length > 0) return;
    setClips((cs) => [...cs, draft]);
    const start = draft.end <= duration - MIN_CLIP_SECONDS ? draft.end : 0;
    const next = createClip(start, Math.min(start + DEFAULT_CLIP_SECONDS, duration), draft.aspect);
    next.framing = { ...draft.framing };
    setDraft(next);
  };

  const removeActive = () => {
    if (!activeId) return;
    controllers.current.get(activeId)?.abort();
    forgetExport(activeId);
    setClips((cs) => cs.filter((c) => c.id !== activeId));
    setActiveId(null);
  };

  const selectClip = (id: string) => {
    const clip = clips.find((c) => c.id === id);
    setActiveId(id);
    if (clip) seek(clip.start);
  };

  // ---------- Export ----------

  const runExport = async (id: string): Promise<ExportState | null> => {
    const index = clipsRef.current.findIndex((c) => c.id === id);
    const clip = clipsRef.current[index];
    if (!source || !clip) return null;

    const controller = new AbortController();
    controllers.current.set(id, controller);
    setExports((prev) => ({ ...prev, [id]: { status: "running", progress: 0 } }));

    let state: ExportState;
    try {
      const result = await exportClip({
        file: source.file,
        clip,
        clipNumber: index + 1,
        resolution,
        signal: controller.signal,
        onProgress: (progress) =>
          setExports((prev) => ({ ...prev, [id]: { status: "running", progress } })),
      });
      state = {
        status: "done",
        url: URL.createObjectURL(result.blob),
        fileName: result.fileName,
        bytes: result.blob.size,
        width: result.width,
        height: result.height,
        warnings: result.warnings,
      };
    } catch (error) {
      console.error(error);
      state = {
        status: "error",
        message:
          error instanceof ExportError
            ? error.message
            : "L'export a échoué. Détail technique dans la console du navigateur.",
      };
    } finally {
      controllers.current.delete(id);
    }
    setExports((prev) => ({ ...prev, [id]: state }));
    return state;
  };

  const exportOne = async (id: string) => {
    const state = await runExport(id);
    if (state?.status === "done") {
      const a = document.createElement("a");
      a.href = state.url;
      a.download = state.fileName;
      a.click();
    }
  };

  const exportAll = async () => {
    for (const clip of clipsRef.current) {
      if (exports[clip.id]?.status === "done") continue;
      const state = await runExport(clip.id);
      if (state?.status === "error" && state.message === "Export annulé.") break;
    }
  };

  // ---------- Raccourcis clavier ----------

  useEffect(() => {
    if (!source) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(tag) || e.ctrlKey || e.metaKey) return;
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

  // ---------- Affichage ----------

  return (
    <div className="min-h-screen bg-studio text-white">
      <header className="flex items-center justify-between gap-4 border-b border-edge px-5 py-3">
        <Logo small tone="dark" suffix="Studio" />
        {source && (
          <div className="flex min-w-0 items-center gap-4">
            <p className="truncate text-sm text-dim">
              <span className="text-white">{source.file.name}</span> · {source.info.width} ×{" "}
              {source.info.height} · {formatTime(source.info.duration, false)}
            </p>
            <button
              type="button"
              onClick={closeVideo}
              disabled={busy}
              className="shrink-0 rounded-full border border-edge px-3 py-1.5 text-xs font-semibold hover:border-dim disabled:opacity-50"
            >
              Changer de vidéo
            </button>
          </div>
        )}
      </header>

      {!supported && (
        <p className="bg-amber-500/15 px-5 py-2 text-center text-sm text-amber-200">
          Ce navigateur ne permet pas l&apos;export vidéo. Utilisez une version récente de Chrome ou
          Edge.
        </p>
      )}

      {!source || !activeClip ? (
        <Dropzone onFile={loadFile} onSample={loadSample} loading={loading} error={loadError} />
      ) : (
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
              errors={errors}
              onChange={updateActive}
              onPlay={playActive}
              onAdd={addDraft}
              onRemove={removeActive}
              onNew={() => setActiveId(null)}
            />
            <ClipList
              clips={clips}
              activeId={activeId}
              exports={exports}
              resolution={resolution}
              busy={busy || !supported}
              onResolution={setResolution}
              onSelect={selectClip}
              onExport={exportOne}
              onExportAll={exportAll}
              onCancel={(id) => controllers.current.get(id)?.abort()}
            />
          </aside>
        </main>
      )}
    </div>
  );
}
