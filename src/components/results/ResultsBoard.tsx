"use client";

/**
 * Page « Résultats » : juste après l'analyse, tous les clips détectés sur un seul écran, sans
 * défilement (sur ordinateur), chacun déjà prêt à publier (format 9:16, accroche, sous-titres
 * karaoké) avec « Exporter » (MP4 1080p téléchargé directement). En haut : « Monter à la main »
 * (montage) et « Tout exporter » (tous les clips, l'un après l'autre).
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
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import SignInPrompt from "@/components/auth/SignInPrompt";
import ScoreExplanation from "@/components/studio/ScoreExplanation";
import { button } from "@/components/ui/button";
import ProgressBar from "@/components/ui/ProgressBar";
import EmptyState from "@/components/ui/EmptyState";
import {
  IconAlert,
  IconDownload,
  IconFilm,
  IconPauseFill,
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
import { framingAt, type Clip, type Composition } from "@/lib/edit-plan";
import { autoMontage } from "@/lib/montage/engine";
import { createScratch, drawComposition, videoDraw, type Scratch } from "@/lib/montage/render";
import { shouldAutoDetect } from "@/lib/journey";
import { formatTime } from "@/lib/time";
import { computeCrop } from "@/lib/video/crop";
import { drawOverlays, loadOverlayFont } from "@/lib/video/overlays";
import type { VideoInfo } from "@/lib/video/probe";
import { useAuth } from "@/state/auth";
import { useMomentClips } from "@/state/useMomentClips";
import { useProject, type ExportState } from "@/state/project";
import { useTranscript } from "@/state/transcript";
import { usePresence } from "@/state/usePresence";

const LENGTH_OPTIONS: { value: MomentLengthKey; label: string }[] = [
  { value: "short", label: "15–30 s" },
  { value: "medium", label: "30–60 s" },
  { value: "long", label: "60–90 s" },
];
/** Durée des clips pour la détection automatique (modifiable ensuite). */
const DEFAULT_LENGTH: MomentLengthKey = "medium";

/** Montage automatique d'un clip détecté. */
type MontageState = { status: "running" } | { status: "done"; composition: Composition; plans: number } | { status: "error" };
const momentKey = (m: { start: number; end: number }) => `${m.start.toFixed(2)}-${m.end.toFixed(2)}`;

/** Action demandée sans compte, poursuivie dès la connexion. */
type Pending = { kind: "export"; moment: Moment } | { kind: "export-all" };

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
  const { state, currentTitle, exportOne, cancelExport, busy, setComposition } = useProject();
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

  // ---------- Montage automatique de chaque clip (dans le navigateur, un à la fois, gardé) ----------
  const [montages, setMontages] = useState<Record<string, MontageState>>({});
  const montageJobs = useRef(new Map<string, Promise<Composition | null>>());
  const done = transcript.state.status === "done" ? transcript.state.transcript : null;
  const montageOf = useCallback(
    (m: Moment): Promise<Composition | null> => {
      const key = momentKey(m);
      const known = montageJobs.current.get(key);
      if (known) return known;
      if (!source) return Promise.resolve(null);
      setMontages((s) => ({ ...s, [key]: { status: "running" } }));
      const job = autoMontage(source.file, m.start, m.end, { loudness: done?.loudness, words: done?.words })
        .then((r) => {
          setMontages((s) => ({ ...s, [key]: { status: "done", composition: r.composition, plans: r.composition.segments.length } }));
          return r.composition;
        })
        .catch((e) => {
          console.error(e);
          setMontages((s) => ({ ...s, [key]: { status: "error" } }));
          return null;
        });
      montageJobs.current.set(key, job);
      return job;
    },
    [source, done],
  );
  // Nouvelle vidéo : nouveaux montages.
  useEffect(() => {
    montageJobs.current = new Map();
    setMontages({});
  }, [source]);
  // Chaque clip détecté est monté tout seul (pas pendant un export : le processeur est occupé).
  useEffect(() => {
    if (busy) return;
    for (const m of moments) void montageOf(m);
  }, [moments, busy, montageOf]);

  /** Extrait tel qu'il sera exporté : réglages du montage, sinon montage automatique s'il est prêt. */
  const previewClip = (m: Moment): Clip => {
    const base = clipFor(m);
    const mont = montages[momentKey(m)];
    // Recadrage simple choisi (null) : on le respecte, comme l'export.
    return base.composition === undefined && mont?.status === "done" ? { ...base, aspect: "9:16", composition: mont.composition } : base;
  };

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

  /**
   * Prépare l'extrait du moment (avec son montage automatique) et le met dans la file ;
   * déjà exporté → simple téléchargement.
   */
  const prepare = async (m: Moment): Promise<string | null> => {
    const composition = await montageOf(m);
    const id = ensureClip(m, { composition });
    // Extrait créé avant le montage automatique : on lui ajoute le montage.
    const existing = id ? state.clips.find((c) => c.id === id) : null;
    if (id && existing && existing.composition === undefined && composition) setComposition(id, composition);
    return id;
  };
  const queueExport = async (m: Moment) => {
    const id = await prepare(m);
    if (!id) return;
    const ex = state.exports[id];
    if (ex?.status === "done") return download(ex.url, ex.fileName);
    if (ex?.status === "running" || queue.includes(id)) return;
    setQueue((q) => [...q, id]);
  };

  const exportAll = async () => {
    const ids: string[] = [];
    for (const m of moments) {
      const id = await prepare(m);
      if (!id || ids.includes(id)) continue;
      ids.push(id);
    }
    const todo = ids.filter((id) => state.exports[id]?.status !== "done" && !queue.includes(id));
    if (todo.length) setQueue((q) => [...q, ...todo]);
  };

  // ---------- Actions (sans compte : connexion d'abord, puis l'action continue) ----------
  const [pending, setPending] = useState<Pending | null>(null);
  const run = (action: Pending) => {
    if (action.kind === "export") {
      void queueExport(action.moment);
    } else {
      void exportAll();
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
    // Chaque cas propose une suite : autre durée (avec un compte), ou montage à la main.
    const canRelaunch = signedIn && hasAudio && available;
    status = (
      <div className="flex flex-wrap items-center gap-3">
        <StatusLine
          icon={<IconAlert className="h-4 w-4 text-muted" />}
          text={
            analysis.basis === "sound"
              ? "Aucune parole et aucun passage qui se détache au son : montez la vidéo à la main."
              : canRelaunch
                ? "Aucun passage assez fort trouvé pour cette durée : essayez une autre durée, ou montez la vidéo à la main."
                : "Aucun passage assez fort trouvé : montez la vidéo à la main."
          }
        />
        {canRelaunch && analysis.basis !== "sound" && (
          <button type="button" onClick={() => setChoosing(true)} className={button("secondary", "sm")}>
            Choisir une autre durée
          </button>
        )}
      </div>
    );
  } else if (analysis.status === "done" && analysis.basis === "sound") {
    status = (
      <StatusLine
        icon={<IconAlert className="h-4 w-4 text-muted" />}
        text="Aucune parole détectée : passages choisis d'après l'intensité du son (action, réactions). Pas d'accroche ni de sous-titres automatiques."
      />
    );
  }

  const showRelaunch = signedIn && hasAudio && available && (analysis.status === "done" || analysis.status === "error");
  const queued = new Set(queue);
  const exportedCount = moments.filter((m) => {
    const a = actionFor(m);
    return a.kind !== "create" && state.exports[a.clipId]?.status === "done";
  }).length;
  const allExported = moments.length > 0 && exportedCount === moments.length;
  const showCards = moments.length > 0 && analysis.status === "done";

  // Grille qui remplit l'écran : jusqu'à 5 clips par ligne, colonnes de 340 px au plus, centrées.
  const count = analysis.status === "running" ? 3 : moments.length;
  const cols = Math.max(1, Math.min(count, 5));
  const rows = Math.max(1, Math.ceil(count / cols));
  const grid = {
    "--cols": cols,
    "--rows": rows,
  } as CSSProperties;
  const gridClass =
    "grid gap-3 sm:min-h-0 sm:flex-1 sm:justify-center " +
    "sm:[grid-template-columns:repeat(var(--cols),minmax(0,340px))] sm:[grid-template-rows:repeat(var(--rows),minmax(0,1fr))]";

  return (
    <main className="flex w-full flex-1 flex-col gap-3 px-4 py-4 sm:h-[calc(100dvh-3.5rem)] sm:overflow-hidden sm:px-6">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-xl font-bold tracking-tight sm:text-2xl">Clips détectés</h1>
          <p className="truncate text-[13px] text-muted" title={video?.topic ?? source.file.name}>
            {currentTitle ?? source.file.name}
            <span className="tabular-nums text-subtle"> · {formatTime(source.info.duration, false)}</span>
            {video && <span className="text-subtle"> · {video.topic}</span>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {showRelaunch &&
            (choosing ? (
              <>
                <div className="w-52">
                  <Segmented<MomentLengthKey> label="Durée des clips" options={LENGTH_OPTIONS} value={length} onChange={setLength} />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setChoosing(false);
                    findBestMoments(length);
                  }}
                  className={button("secondary", "sm")}
                  title="Nouvelle détection : consomme des crédits d'IA seulement si la vidéo n'est pas encore transcrite"
                >
                  <IconSparkle />
                  Relancer
                </button>
              </>
            ) : (
              <button type="button" onClick={() => setChoosing(true)} className={button("ghost", "sm")}>
                Autre durée
              </button>
            ))}
          <button type="button" onClick={editManually} className={button("secondary", "sm")}>
            <IconScissors className="h-4 w-4" />
            Monter à la main
          </button>
          {showCards && (
            <button
              type="button"
              onClick={() => ask({ kind: "export-all" }, "Connectez-vous pour exporter vos clips : c'est gratuit.")}
              disabled={busy || queue.length > 0 || allExported}
              className={button("primary", "sm")}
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

      {status && <div className="shrink-0">{status}</div>}
      {showCards && !signedIn && (
        <div className="shrink-0">
          <SignInPrompt text="Compte gratuit requis pour monter et exporter." reason="Connectez-vous pour monter et exporter vos clips : c'est gratuit." />
        </div>
      )}
      {queue.length > 0 && <p className="shrink-0 text-[13px] text-muted">{t.clips.keepTabOpen}</p>}

      {analysis.status === "running" && (
        <ol className={gridClass} style={grid} aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <li key={i} className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-line bg-surface">
              <div className="h-[60vh] animate-pulse bg-raised/60 sm:h-auto sm:min-h-0 sm:flex-1" />
              <div className="shrink-0 space-y-2 p-3">
                <div className="h-4 w-3/4 animate-pulse rounded bg-raised" />
                <div className="h-3 w-1/2 animate-pulse rounded bg-raised" />
                <div className="h-9 animate-pulse rounded-full bg-raised" />
              </div>
            </li>
          ))}
        </ol>
      )}

      {showCards && (
        <ol className={gridClass} style={grid}>
          {moments.map((m, i) => {
            const action = actionFor(m);
            const clipId = action.kind === "create" ? null : action.clipId;
            const ex = clipId ? state.exports[clipId] : undefined;
            return (
              <ClipCard
                key={`${m.start}-${m.end}`}
                moment={m}
                clip={previewClip(m)}
                montage={montages[momentKey(m)]?.status ?? "idle"}
                rank={i + 1}
                url={source.url}
                info={source.info}
                exportState={ex}
                waiting={clipId !== null && queued.has(clipId) && ex?.status !== "running"}
                note={action.kind === "overlap" ? `Chevauche votre extrait ${action.number} : c'est lui qui sera exporté.` : null}
                locked={!signedIn}
                exportDisabled={busy && ex?.status !== "running"}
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
const RATIO: Record<Clip["aspect"], [number, number]> = { "9:16": [9, 16], "1:1": [1, 1], "16:9": [16, 9] };

/**
 * Carte d'un clip : aperçu tel qu'il sera exporté (recadrage, accroche, sous-titres karaoké),
 * lisible sur place du début à la fin, puis « Exporter ». L'aperçu prend toute la hauteur
 * disponible en gardant le format du clip.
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
  onExport,
  onCancel,
  montage,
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
  onExport: () => void;
  onCancel: () => void;
  /** Montage automatique de ce clip : en cours, prêt, en échec (aperçu en recadrage simple). */
  montage: "idle" | MontageState["status"];
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  /** « Pourquoi cette note ? » ouvert par-dessus l'aperçu (la page reste sans défilement). */
  const [why, setWhy] = useState(false);
  const whyPanel = usePresence(why);
  const { state: transcriptState } = useTranscript();
  const transcript = transcriptState.status === "done" ? transcriptState.transcript : null;
  const [family, setFamily] = useState<string | null>(null);
  const length = clip.end - clip.start;
  const format = m.editorial?.formats[0];
  const [rw, rh] = RATIO[clip.aspect];

  useEffect(() => {
    loadOverlayFont().then(setFamily);
  }, []);

  // Image affichée : la vidéo recadrée, puis accroche et sous-titres, par les fonctions de l'export.
  const clipRef = useRef(clip);
  clipRef.current = clip;
  const scratch = useRef<Scratch | null>(null);
  const draw = () => {
    const v = videoRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!v || !canvas || !ctx || v.readyState < 2 || !family) return;
    const c = clipRef.current;
    const t = Math.min(Math.max(v.currentTime, c.start), c.end);
    if (c.composition?.segments.length) {
      // Montage automatique : composition 9:16, comme à l'export.
      const W = PREVIEW_SHORT_SIDE;
      const H = Math.round((PREVIEW_SHORT_SIDE * 16) / 9);
      if (canvas.width !== W) canvas.width = W;
      if (canvas.height !== H) canvas.height = H;
      scratch.current ??= createScratch(W, H);
      drawComposition(ctx, W, H, videoDraw(v), info.width, info.height, c.composition, t, scratch.current);
      drawOverlays(ctx, W, H, c, t, family);
      return;
    }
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
    <li className="group flex min-h-0 flex-col overflow-hidden rounded-2xl border border-line bg-surface transition-colors hover:border-line-strong animate-fade-in">
      {/* Zone d'aperçu : prend la hauteur libre ; l'image garde le format du clip, centrée. */}
      <div className="relative h-[65vh] bg-canvas/60 sm:h-auto sm:min-h-0 sm:flex-1" style={{ containerType: "size" }}>
        <div
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-xl bg-black"
          style={{ width: `min(100cqw, calc(100cqh * ${rw} / ${rh}))`, aspectRatio: `${rw} / ${rh}` }}
        >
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
          {montage === "running" && (
            <span className="absolute left-2.5 top-2.5 z-10 flex items-center gap-1.5 rounded-full bg-black/70 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur">
              <IconSpinner className="h-3 w-3" />
              Montage automatique…
            </span>
          )}
          <span
            title="Potentiel estimé sur 100 : une estimation argumentée, pas une prédiction de viralité"
            className={`absolute bottom-2.5 left-2.5 z-10 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${scoreTone(m.score)}`}
          >
            {m.score}/100
          </span>
          <span className="absolute bottom-2.5 right-2.5 z-10 rounded-full bg-black/70 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-white">
            {formatTime(length, false)}
          </span>
          <button
            type="button"
            onClick={toggle}
            aria-label={playing ? `Mettre en pause l'aperçu du clip ${rank}` : `Lire l'aperçu du clip ${rank}`}
            className="absolute inset-0 grid place-items-center bg-black/0 transition-colors hover:bg-black/10 focus-visible:bg-black/10"
          >
            <span
              className={`grid h-11 w-11 place-items-center rounded-full bg-black/60 text-white backdrop-blur transition-opacity ${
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
        {whyPanel.mounted && (
          <div
            role="dialog"
            aria-label={`Pourquoi cette note : clip ${rank}`}
            className={`absolute inset-0 z-20 overflow-y-auto bg-surface/95 p-3 text-xs text-muted backdrop-blur ${
              whyPanel.leaving ? "pointer-events-none animate-fade-out" : "animate-fade-in"
            }`}
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="font-display text-sm font-bold text-fg">
                Pourquoi {m.score}/100 ?
              </p>
              <button type="button" onClick={() => setWhy(false)} className={button("ghost", "sm")}>
                Fermer
              </button>
            </div>
            <ScoreExplanation moment={m} transcript={transcript} />
          </div>
        )}
      </div>

      <div className="flex shrink-0 flex-col gap-1.5 p-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="truncate font-display text-sm font-bold tracking-tight" title={m.title || `Clip ${rank}`}>
            {m.title || `Clip ${rank}`}
          </h2>
          {format && (
            <span className="shrink-0 rounded-full border border-line px-2 py-0.5 text-[10px] font-semibold text-muted" title={FORMATS[format.id].hint}>
              {FORMATS[format.id].label}
            </span>
          )}
        </div>
        <p className="text-[11px] tabular-nums text-subtle">
          {formatTime(clip.start, false)} – {formatTime(clip.end, false)} · {Math.round(length)} s
          {clip.composition && ` · montage auto, ${clip.composition.segments.length} plan${clip.composition.segments.length > 1 ? "s" : ""}`}
          {" · "}
          <button
            type="button"
            onClick={() => setWhy((w) => !w)}
            aria-expanded={why}
            className="font-semibold text-fg underline-offset-4 hover:underline"
          >
            Pourquoi cette note ?
          </button>
        </p>
        {m.reason && (
          <p className="line-clamp-2 text-xs leading-snug text-muted" title={m.reason}>
            {m.reason}
          </p>
        )}
        {note && <p className="text-[11px] text-warning">{note}</p>}

        {running ? (
          <div className="flex items-center gap-2">
            <ProgressBar className="flex-1" value={ex.progress} />
            <span className="text-[11px] tabular-nums text-muted">{Math.round(ex.progress * 100)} %</span>
          </div>
        ) : waiting ? (
          <p className="text-[11px] text-muted">En attente d&apos;export…</p>
        ) : ex?.status === "done" ? (
          <p className="text-[11px] tabular-nums text-success">
            Exporté · {ex.width} × {ex.height} · {(ex.bytes / 1_000_000).toFixed(1)} Mo
          </p>
        ) : ex?.status === "error" ? (
          <p role="alert" className="line-clamp-2 text-[11px] text-danger" title={ex.message}>
            {ex.message}
          </p>
        ) : null}

        {running ? (
          <button type="button" onClick={onCancel} className={button("secondary", "sm", "w-full")}>
            Annuler l&apos;export
          </button>
        ) : ex?.status === "done" ? (
          <a href={ex.url} download={ex.fileName} className={button("inverse", "sm", "w-full")}>
            <IconDownload className="h-4 w-4" />
            Télécharger
          </a>
        ) : (
          <button
            type="button"
            onClick={onExport}
            disabled={exportDisabled || waiting}
            title={locked ? "Compte gratuit requis pour exporter" : undefined}
            className={button("primary", "sm", "w-full")}
          >
            <IconDownload className="h-4 w-4" />
            Exporter
          </button>
        )}
      </div>
    </li>
  );
}
