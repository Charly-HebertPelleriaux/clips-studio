"use client";

/**
 * Page « Résultats » : juste après l'analyse, tous les clips détectés d'un coup d'œil, chacun
 * déjà prêt à publier (format 9:16, accroche, sous-titres karaoké), avec deux gestes :
 * « Monter » (ouvre le montage sur ce clip) et « Exporter » (MP4 1080p téléchargé directement).
 * En haut, « Tout exporter » exporte tous les clips détectés, l'un après l'autre.
 *
 * L'aperçu de chaque carte est dessiné par les mêmes fonctions que l'export (recadrage,
 * accroche, sous-titres) : ce que l'on voit est ce que l'on télécharge.
 *
 * - Avec un compte : la détection par l'IA démarre toute seule, une seule fois par vidéo ; les
 *   résultats sont gardés (changement de page, retour plus tard) et jamais recalculés sans demande.
 * - Sans compte : la page reste visible (clips déjà détectés dans ce navigateur), mais monter ou
 *   exporter ouvre la fenêtre de connexion ; une fois connecté, l'action demandée se poursuit.
 */
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import SignInPrompt from "@/components/auth/SignInPrompt";
import { button } from "@/components/ui/button";
import EmptyState from "@/components/ui/EmptyState";
import {
  IconAlert,
  IconDownload,
  IconFilm,
  IconPauseFill,
  IconPencil,
  IconPlayFill,
  IconScissors,
  IconSparkle,
  IconSpinner,
} from "@/components/ui/icons";
import OffersLink from "@/components/ui/OffersLink";
import Segmented from "@/components/ui/Segmented";
import { t } from "@/i18n";
import { FORMATS } from "@/lib/ai/editorial";
import type { Moment, MomentLengthKey } from "@/lib/ai/moments";
import { framingAt, type Clip } from "@/lib/edit-plan";
import { shouldAutoDetect } from "@/lib/journey";
import { formatTime } from "@/lib/time";
import { computeCrop } from "@/lib/video/crop";
import { drawOverlays, loadOverlayFont } from "@/lib/video/overlays";
import type { VideoInfo } from "@/lib/video/probe";
import { useAuth } from "@/state/auth";
import { useMomentClips } from "@/state/useMomentClips";
import { useProject, type ExportState } from "@/state/project";
import { useTranscript } from "@/state/transcript";

const LENGTH_OPTIONS: { value: MomentLengthKey; label: string }[] = [
  { value: "short", label: "15–30 s" },
  { value: "medium", label: "30–60 s" },
  { value: "long", label: "60–90 s" },
];
/** Durée des clips pour la détection automatique (modifiable ensuite). */
const DEFAULT_LENGTH: MomentLengthKey = "medium";

/** Action demandée sans compte, poursuivie dès la connexion. */
type Pending = { kind: "edit"; moment: Moment } | { kind: "export"; moment: Moment } | { kind: "export-all" };

function scoreTone(score: number): string {
  if (score >= 80) return "bg-success text-canvas";
  if (score >= 60) return "bg-warning text-canvas";
  return "bg-raised text-fg";
}

function download(url: string, fileName: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
}

export default function ResultsBoard() {
  const router = useRouter();
  const { state, currentTitle, exportOne, cancelExport, busy } = useProject();
  const { status: account, requireAccount } = useAuth();
  const transcript = useTranscript();
  const { analysis, ready, hasAudio, available, findBestMoments, cancelAnalysis } = transcript;
  const { actionFor, clipFor, ensureClip } = useMomentClips();
  const source = state.source;
  const signedIn = account === "signed-in";

  // Détection automatique : une seule fois par vidéo, avec un compte, s'il n'y a pas déjà des résultats.
  const startedFor = useRef<File | null>(null);
  useEffect(() => {
    if (!source) return;
    const go = shouldAutoDetect({
      status: account,
      ready,
      analysis: analysis.status,
      hasAudio,
      aiAvailable: available,
      alreadyStartedForVideo: startedFor.current === source.file,
    });
    if (!go) return;
    startedFor.current = source.file;
    findBestMoments(DEFAULT_LENGTH);
  }, [source, account, ready, analysis.status, hasAudio, available, findBestMoments]);

  const moments = useMemo(() => (analysis.status === "done" ? analysis.moments : []), [analysis]);
  const video = analysis.status === "done" ? analysis.video : null;

  // ---------- Exports (file d'attente : un clip à la fois, téléchargé dès qu'il est prêt) ----------
  const [queue, setQueue] = useState<string[]>([]);
  const exporting = useRef(false);
  useEffect(() => {
    if (exporting.current || queue.length === 0) return;
    const id = queue[0];
    if (!state.clips.some((c) => c.id === id)) return; // extrait tout juste créé : au prochain rendu
    exporting.current = true;
    void exportOne(id)
      .then((r) => {
        if (r?.status === "done") download(r.url, r.fileName);
        const cancelled = r?.status === "error" && r.message === "Export annulé.";
        setQueue((q) => (cancelled || r === null ? [] : q.slice(1)));
      })
      .finally(() => {
        exporting.current = false;
      });
  }, [queue, state.clips, exportOne]);

  /** Prépare l'extrait du moment et le met dans la file ; déjà exporté → simple téléchargement. */
  const queueExport = (m: Moment) => {
    const id = ensureClip(m);
    if (!id) return;
    const ex = state.exports[id];
    if (ex?.status === "done") return download(ex.url, ex.fileName);
    if (ex?.status === "running" || queue.includes(id)) return;
    setQueue((q) => [...q, id]);
  };

  const exportAll = () => {
    const ids: string[] = [];
    for (const m of moments) {
      const id = ensureClip(m);
      if (!id || ids.includes(id)) continue;
      ids.push(id);
    }
    const todo = ids.filter((id) => state.exports[id]?.status !== "done" && !queue.includes(id));
    if (todo.length) setQueue((q) => [...q, ...todo]);
  };

  // ---------- Actions (sans compte : connexion d'abord, puis l'action continue) ----------
  const [pending, setPending] = useState<Pending | null>(null);
  const run = (action: Pending) => {
    if (action.kind === "edit") {
      ensureClip(action.moment, { select: true });
      router.push("/studio");
    } else if (action.kind === "export") {
      queueExport(action.moment);
    } else {
      exportAll();
    }
  };
  const ask = (action: Pending, reason: string) => {
    if (signedIn) return run(action);
    setPending(action);
    requireAccount(reason);
  };
  useEffect(() => {
    if (!pending || account !== "signed-in") return;
    setPending(null);
    run(pending);
    // run lit l'état courant ; on ne relance qu'à la connexion.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, account]);

  const [length, setLength] = useState<MomentLengthKey>(DEFAULT_LENGTH);
  const [choosing, setChoosing] = useState(false);

  if (!source) {
    return (
      <EmptyState icon={<IconFilm className="h-5 w-5" />} title={t.studio.noVideoTitle} href="/" action={t.studio.noVideoAction} />
    );
  }

  const editManually = () => {
    if (!signedIn) return requireAccount("Connectez-vous pour monter vos clips : c'est gratuit.");
    router.push("/studio");
  };

  // ---------- Bandeau d'état ----------
  let status: ReactNode = null;
  if (account === "loading" || (signedIn && !ready && analysis.status === "idle")) {
    status = <StatusLine icon={<IconSpinner className="h-4 w-4 text-accent" />} text="Chargement des résultats…" />;
  } else if (!hasAudio) {
    status = <StatusLine icon={<IconAlert className="h-4 w-4 text-warning" />} text="Vidéo sans son : pas de détection automatique possible. Vous pouvez la monter à la main." />;
  } else if (!available) {
    status = <StatusLine icon={<IconAlert className="h-4 w-4 text-warning" />} text="La détection des clips n'est pas configurée sur ce site." />;
  } else if (analysis.status === "running") {
    const p = transcript.state.status === "running" ? transcript.state.progress : null;
    const step =
      analysis.step === "analysis"
        ? "Sélection des meilleurs passages…"
        : p?.step === "transcription"
          ? `Transcription… ${Math.round(p.progress * 100)} %`
          : p
            ? `Extraction du son… ${Math.round(p.progress * 100)} %`
            : "Préparation…";
    status = (
      <div className="flex flex-wrap items-center gap-3" aria-live="polite">
        <StatusLine icon={<IconSpinner className="h-4 w-4 text-accent" />} text={`${step} Vous pouvez rester sur cette page.`} />
        <button type="button" onClick={cancelAnalysis} className={button("ghost", "sm")}>
          Annuler
        </button>
      </div>
    );
  } else if (analysis.status === "error") {
    status = (
      <div role="alert" className="flex flex-wrap items-center gap-3 text-[13px] text-danger">
        <span className="flex items-start gap-2">
          <IconAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            {analysis.message}
            {analysis.offer && (
              <>
                {" "}
                <OffersLink />
              </>
            )}
          </span>
        </span>
        {signedIn && (
          <button type="button" onClick={() => findBestMoments(length)} className={button("secondary", "sm")}>
            Réessayer
          </button>
        )}
      </div>
    );
  } else if (!signedIn && analysis.status !== "done") {
    status = (
      <div className="rounded-2xl border border-line bg-surface p-5">
        <p className="font-display text-base font-bold tracking-tight">Détectez les meilleurs clips de cette vidéo</p>
        <p className="mt-1 text-[13px] leading-relaxed text-muted">
          L&apos;IA repère les passages qui accrochent, propose une accroche et prépare les sous-titres. La
          détection, le montage et l&apos;export demandent un compte gratuit.
        </p>
        <div className="mt-3">
          <SignInPrompt text="Compte gratuit." reason="Connectez-vous pour détecter les clips de cette vidéo." />
        </div>
      </div>
    );
  } else if (analysis.status === "done" && moments.length === 0) {
    status = <StatusLine icon={<IconAlert className="h-4 w-4 text-muted" />} text="Aucun passage assez fort trouvé pour cette durée. Essayez une autre durée, ou montez la vidéo à la main." />;
  }

  const showRelaunch = signedIn && hasAudio && available && (analysis.status === "done" || analysis.status === "error");
  const queued = new Set(queue);
  const exportedCount = moments.filter((m) => {
    const a = actionFor(m);
    return a.kind !== "create" && state.exports[a.clipId]?.status === "done";
  }).length;
  const allExported = moments.length > 0 && exportedCount === moments.length;

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">Clips détectés</h1>
          <p className="mt-1 truncate text-sm text-muted" title={source.file.name}>
            {currentTitle ?? source.file.name}
            <span className="tabular-nums text-subtle"> · {formatTime(source.info.duration, false)}</span>
          </p>
          {video && <p className="mt-1 max-w-2xl text-[13px] leading-snug text-subtle">{video.topic}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {showRelaunch &&
            (choosing ? (
              <>
                <div className="w-56">
                  <Segmented<MomentLengthKey> label="Durée des clips" options={LENGTH_OPTIONS} value={length} onChange={setLength} />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setChoosing(false);
                    findBestMoments(length);
                  }}
                  className={button("secondary", "md")}
                  title="Nouvelle détection : consomme des crédits d'IA seulement si la vidéo n'est pas encore transcrite"
                >
                  <IconSparkle />
                  Relancer
                </button>
              </>
            ) : (
              <button type="button" onClick={() => setChoosing(true)} className={button("ghost", "md")}>
                Autre durée
              </button>
            ))}
          <button type="button" onClick={editManually} className={button("secondary", "md")}>
            <IconScissors className="h-4 w-4" />
            Monter à la main
          </button>
          {moments.length > 0 && analysis.status === "done" && (
            <button
              type="button"
              onClick={() => ask({ kind: "export-all" }, "Connectez-vous pour exporter vos clips : c'est gratuit.")}
              disabled={busy || queue.length > 0 || allExported}
              className={button("primary", "md")}
            >
              {queue.length > 0 ? <IconSpinner /> : <IconDownload />}
              {allExported
                ? "Tous exportés"
                : queue.length > 0
                  ? `Export en cours… (${queue.length} restant${queue.length > 1 ? "s" : ""})`
                  : `Tout exporter (${moments.length})`}
            </button>
          )}
        </div>
      </div>

      {status && <div className="mt-5">{status}</div>}
      {queue.length > 0 && <p className="mt-4 text-[13px] text-muted">{t.clips.keepTabOpen}</p>}

      {analysis.status === "running" && (
        <ol className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <li key={i} className="overflow-hidden rounded-2xl border border-line bg-surface">
              <div className="aspect-[9/16] animate-pulse bg-raised/60" />
              <div className="space-y-2 p-4">
                <div className="h-4 w-3/4 animate-pulse rounded bg-raised" />
                <div className="h-3 w-1/2 animate-pulse rounded bg-raised" />
              </div>
            </li>
          ))}
        </ol>
      )}

      {moments.length > 0 && analysis.status === "done" && (
        <ol className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {moments.map((m, i) => {
            const action = actionFor(m);
            const clipId = action.kind === "create" ? null : action.clipId;
            const ex = clipId ? state.exports[clipId] : undefined;
            return (
              <ClipCard
                key={`${m.start}-${m.end}`}
                moment={m}
                clip={clipFor(m)}
                rank={i + 1}
                url={source.url}
                info={source.info}
                exportState={ex}
                waiting={clipId !== null && queued.has(clipId) && ex?.status !== "running"}
                note={action.kind === "overlap" ? `Ce passage chevauche votre extrait ${action.number} : c'est lui qui sera monté ou exporté.` : null}
                locked={!signedIn}
                exportDisabled={busy && ex?.status !== "running"}
                onEdit={() => ask({ kind: "edit", moment: m }, "Connectez-vous pour monter ce clip : c'est gratuit.")}
                onExport={() => ask({ kind: "export", moment: m }, "Connectez-vous pour exporter ce clip : c'est gratuit.")}
                onCancel={() => {
                  if (clipId) cancelExport(clipId);
                }}
              />
            );
          })}
        </ol>
      )}
    </main>
  );
}

function StatusLine({ icon, text }: { icon: ReactNode; text: string }) {
  return (
    <p className="flex items-center gap-2 text-[13px] text-muted">
      {icon}
      {text}
    </p>
  );
}

/** Taille de dessin de l'aperçu (les sous-titres sont proportionnels : rendu identique à l'export). */
const PREVIEW_SHORT_SIDE = 432;

/**
 * Carte d'un clip : aperçu tel qu'il sera exporté (recadrage, accroche, sous-titres karaoké),
 * lisible sur place du début à la fin, puis « Monter » et « Exporter ».
 */
function ClipCard({
  moment: m,
  clip,
  rank,
  url,
  info,
  exportState: ex,
  waiting,
  note,
  locked,
  exportDisabled,
  onEdit,
  onExport,
  onCancel,
}: {
  moment: Moment;
  clip: Clip;
  rank: number;
  url: string;
  info: VideoInfo;
  exportState: ExportState | undefined;
  waiting: boolean;
  note: string | null;
  locked: boolean;
  exportDisabled: boolean;
  onEdit: () => void;
  onExport: () => void;
  onCancel: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [family, setFamily] = useState<string | null>(null);
  const length = clip.end - clip.start;
  const format = m.editorial?.formats[0];
  const ratio = clip.aspect === "9:16" ? "aspect-[9/16]" : clip.aspect === "1:1" ? "aspect-square" : "aspect-video";

  useEffect(() => {
    loadOverlayFont().then(setFamily);
  }, []);

  // Image affichée : la vidéo recadrée, puis accroche et sous-titres, par les fonctions de l'export.
  const clipRef = useRef(clip);
  clipRef.current = clip;
  const draw = () => {
    const v = videoRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!v || !canvas || !ctx || v.readyState < 2 || !family) return;
    const c = clipRef.current;
    const t = Math.min(Math.max(v.currentTime, c.start), c.end);
    const pos = framingAt(c.framing, t);
    const crop = computeCrop(info.width, info.height, c.aspect, pos.x, pos.y);
    const scale = PREVIEW_SHORT_SIDE / Math.min(crop.width, crop.height);
    const W = Math.round(crop.width * scale);
    const H = Math.round(crop.height * scale);
    if (canvas.width !== W) canvas.width = W;
    if (canvas.height !== H) canvas.height = H;
    ctx.drawImage(v, crop.left, crop.top, crop.width, crop.height, 0, 0, W, H);
    drawOverlays(ctx, W, H, c, t, family);
  };
  const drawRef = useRef(draw);
  drawRef.current = draw;

  // Première image du clip dès le chargement ; arrêt automatique à la fin du passage.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const toStart = () => {
      v.currentTime = clip.start + 0.05;
    };
    const onTime = () => {
      setProgress(Math.min(1, Math.max(0, (v.currentTime - clip.start) / length)));
      if (v.currentTime >= clip.end) {
        v.pause();
        v.currentTime = clip.start + 0.05;
        setProgress(0);
      }
    };
    const redraw = () => drawRef.current();
    if (v.readyState >= 1) toStart();
    v.addEventListener("loadedmetadata", toStart);
    v.addEventListener("timeupdate", onTime);
    v.addEventListener("seeked", redraw);
    v.addEventListener("loadeddata", redraw);
    return () => {
      v.removeEventListener("loadedmetadata", toStart);
      v.removeEventListener("timeupdate", onTime);
      v.removeEventListener("seeked", redraw);
      v.removeEventListener("loadeddata", redraw);
    };
  }, [clip.start, clip.end, length]);

  // Pendant la lecture : on redessine à chaque image (sous-titres karaoké au rythme de la voix).
  useEffect(() => {
    drawRef.current();
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      drawRef.current();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, family, clip]);

  const toggle = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      if (v.currentTime < clip.start || v.currentTime >= clip.end - 0.1) v.currentTime = clip.start;
      v.play().catch(console.error);
    } else {
      v.pause();
    }
  };

  const running = ex?.status === "running";

  return (
    <li className="group flex flex-col overflow-hidden rounded-2xl border border-line bg-surface transition-colors hover:border-line-strong animate-fade-in">
      <div className={`relative ${ratio} overflow-hidden bg-black`}>
        {/* Source de l'aperçu : la vidéo d'origine, cachée sous le dessin. */}
        <video
          ref={videoRef}
          src={url}
          preload="auto"
          playsInline
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          className="absolute inset-0 h-full w-full object-cover opacity-0"
          aria-hidden="true"
          tabIndex={-1}
        />
        <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-label={`Aperçu du clip ${rank}, avec accroche et sous-titres`} />
        <span
          title="Potentiel estimé sur 100 : une estimation argumentée, pas une prédiction de viralité"
          className={`absolute bottom-3 left-3 z-10 rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${scoreTone(m.score)}`}
        >
          {m.score}/100
        </span>
        <span className="absolute bottom-3 right-3 z-10 rounded-full bg-black/70 px-2 py-0.5 text-xs font-semibold tabular-nums text-white">
          {formatTime(length, false)}
        </span>
        <button
          type="button"
          onClick={toggle}
          aria-label={playing ? `Mettre en pause l'aperçu du clip ${rank}` : `Lire l'aperçu du clip ${rank}`}
          className="absolute inset-0 grid place-items-center bg-black/0 transition-colors hover:bg-black/10 focus-visible:bg-black/10"
        >
          <span
            className={`grid h-12 w-12 place-items-center rounded-full bg-black/60 text-white backdrop-blur transition-opacity ${
              playing ? "opacity-0 group-hover:opacity-100" : "opacity-100"
            }`}
          >
            {playing ? <IconPauseFill className="h-4 w-4" /> : <IconPlayFill className="ml-0.5 h-4 w-4" />}
          </span>
        </button>
        <div className="absolute inset-x-0 bottom-0 h-1 bg-white/15">
          <div className="h-full bg-accent" style={{ width: `${progress * 100}%` }} />
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-start justify-between gap-2">
          <h2 className="font-display text-base font-bold leading-snug tracking-tight">{m.title || `Clip ${rank}`}</h2>
          {format && (
            <span className="shrink-0 rounded-full border border-line px-2 py-0.5 text-[11px] font-semibold text-muted" title={FORMATS[format.id].hint}>
              {FORMATS[format.id].label}
            </span>
          )}
        </div>
        <p className="text-xs tabular-nums text-subtle">
          {formatTime(clip.start, false)} – {formatTime(clip.end, false)} · {Math.round(length)} s
        </p>
        {m.reason && <p className="line-clamp-3 text-[13px] leading-snug text-muted">{m.reason}</p>}
        {note && <p className="text-xs text-warning">{note}</p>}

        {running && (
          <div>
            <div className="h-1 overflow-hidden rounded-full bg-raised">
              <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${Math.round(ex.progress * 100)}%` }} />
            </div>
            <p className="mt-1.5 text-xs tabular-nums text-muted">Export en cours… {Math.round(ex.progress * 100)} %</p>
          </div>
        )}
        {waiting && <p className="text-xs text-muted">En attente d&apos;export…</p>}
        {ex?.status === "done" && (
          <p className="text-xs tabular-nums text-success">
            Exporté · {ex.width} × {ex.height} · {(ex.bytes / 1_000_000).toFixed(1)} Mo
          </p>
        )}
        {ex?.status === "error" && (
          <p role="alert" className="text-xs text-danger">
            {ex.message}
          </p>
        )}

        <div className="mt-auto grid grid-cols-2 gap-2 pt-1">
          <button type="button" onClick={onEdit} disabled={running} className={button("secondary", "md", "w-full")}>
            <IconPencil className="h-4 w-4" />
            Monter
          </button>
          {running ? (
            <button type="button" onClick={onCancel} className={button("secondary", "md", "w-full")}>
              Annuler
            </button>
          ) : ex?.status === "done" ? (
            <a href={ex.url} download={ex.fileName} className={button("inverse", "md", "w-full")}>
              <IconDownload className="h-4 w-4" />
              Télécharger
            </a>
          ) : (
            <button type="button" onClick={onExport} disabled={exportDisabled || waiting} className={button("primary", "md", "w-full")}>
              <IconDownload className="h-4 w-4" />
              Exporter
            </button>
          )}
        </div>
        {locked && <p className="text-center text-xs text-subtle">Compte gratuit requis pour monter et exporter</p>}
      </div>
    </li>
  );
}
