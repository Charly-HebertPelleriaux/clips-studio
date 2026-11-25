"use client";

/**
 * Page « Résultats » : juste après l'analyse, tous les clips détectés sur un seul écran, sans
 * défilement (sur ordinateur), chacun déjà prêt à publier (format 9:16, 15 à 45 s, accroche,
 * sous-titres karaoké). Pour chaque clip : « Exporter » (MP4 1080p téléchargé directement) ou
 * « Modifier » (le studio s'ouvre sur ce clip seul). En haut : « Tout exporter ».
 *
 * L'aperçu de chaque carte est dessiné par les mêmes fonctions que l'export (recadrage,
 * accroche, sous-titres) : ce que l'on voit est ce que l'on télécharge.
 * Analyse faite avec une consigne (« Que souhaitez-vous retrouver ? ») : elle est rappelée sous le
 * titre, les clips qui y correspondent viennent d'abord, les autres portent « Hors de votre
 * demande », et un bandeau prévient honnêtement quand peu ou aucun passage n'y correspond.
 * En haut, « Rechercher » ouvre un tiroir de recherche dans la transcription (sans IA, hors ligne) :
 * retrouver un passage, l'écouter, l'ouvrir dans son clip ou en faire un nouveau clip.
 * Sous chaque carte, deux liens discrets ouvrent un panneau par-dessus l'aperçu :
 * « Pourquoi cette note ? » et « Textes de publication » (titre, description et hashtags pour
 * TikTok, Reels et Shorts, rédigés pendant l'analyse : aucun appel à l'IA en plus).
 * « Partager » ouvre le même genre de panneau (SharePanel) : copier le texte de publication, puis
 * envoyer la vidéo par le menu de partage du téléphone (TikTok, Instagram, YouTube, messageries),
 * ou la télécharger si le navigateur ne sait pas partager de fichiers. Une vidéo préparée pour le
 * partage n'est pas téléchargée automatiquement.
 *
 * - Avec un compte : la détection par l'IA démarre toute seule, une seule fois par vidéo ; les
 *   résultats sont gardés (changement de page, retour plus tard) et jamais recalculés sans demande.
 * - Sans compte : la page reste visible (clips déjà détectés dans ce navigateur), mais monter ou
 *   exporter ouvre la fenêtre de connexion ; une fois connecté, l'action demandée se poursuit.
 */
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import SignInPrompt from "@/components/auth/SignInPrompt";
import Link from "next/link";
import PublishPanel from "@/components/results/PublishPanel";
import SharePanel from "@/components/results/SharePanel";
import ScoreExplanation from "@/components/studio/ScoreExplanation";
import TranscriptSearch from "@/components/studio/TranscriptSearch";
import { button, iconButton } from "@/components/ui/button";
import ProgressBar from "@/components/ui/ProgressBar";
import EmptyState from "@/components/ui/EmptyState";
import {
  IconAlert,
  IconCheck,
  IconClock,
  IconClose,
  IconDownload,
  IconFilm,
  IconPauseFill,
  IconPlayFill,
  IconSearch,
  IconSparkle,
  IconSpinner,
} from "@/components/ui/icons";
import OffersLink from "@/components/ui/OffersLink";
import { t } from "@/i18n";
import { FORMATS } from "@/lib/ai/editorial";
import type { Moment } from "@/lib/ai/moments";
import { isPublishTexts } from "@/lib/ai/publish";
import { framingAt, type Clip, type Composition, type Tighten } from "@/lib/edit-plan";
import { autoMontage } from "@/lib/montage/engine";
import { autoTighten } from "@/lib/speech/engine";
import { createScratch, drawComposition, videoDraw, type Scratch } from "@/lib/montage/render";
import { shouldAutoDetect } from "@/lib/journey";
import { srtStatus } from "@/lib/srt";
import { formatTime } from "@/lib/time";
import { displayClip, needsTightening, outputDuration, outputToSource, skipTarget, sourceToOutput } from "@/lib/tighten";
import { computeCrop } from "@/lib/video/crop";
import { drawOverlays } from "@/lib/video/overlays";
import { useActiveOverlayFace, useBrandOverlay } from "@/state/useBrandMark";
import type { VideoInfo } from "@/lib/video/probe";
import { performanceHref } from "@/lib/performance";
import { useAuth } from "@/state/auth";
import { downloadSubtitles } from "@/state/useClipExport";
import { useMomentClips } from "@/state/useMomentClips";
import { useEditingPreferences } from "@/state/useEditingPreferences";
import { framingOf } from "@/lib/preferences";
import { useProject, type ExportState } from "@/state/project";
import { useTranscript } from "@/state/transcript";
import { usePresence } from "@/state/usePresence";
import { useDismiss, useShortcuts } from "@/state/useShortcuts";
import { claimPlayback, currentPreview, registerPreview, requestSeek } from "@/lib/playback";

/** Panneau ouvert par-dessus l'aperçu d'une carte. */
type Panel = "why" | "publish" | "share";

/** Montage automatique d'un clip détecté. */
type MontageState = { status: "running" } | { status: "done"; composition: Composition; plans: number } | { status: "error" };
const momentKey = (m: { start: number; end: number }) => `${m.start.toFixed(2)}-${m.end.toFixed(2)}`;

/** Action demandée sans compte, poursuivie dès la connexion. */
type Pending =
  | { kind: "export"; moment: Moment }
  /** « Préparer la vidéo » du panneau Partager : export sans téléchargement. */
  | { kind: "share"; moment: Moment }
  | { kind: "edit"; moment: Moment }
  | { kind: "export-all" }
  /** Recherche dans la transcription : ouvrir un clip sur un passage, ou en créer un autour. */
  | { kind: "open-at"; clipId: string; at: number }
  | { kind: "create-at"; range: { start: number; end: number }; at: number };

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
  const { state, exportOne, cancelExport, busy, setComposition, select } = useProject();
  const { status: account, requireAccount } = useAuth();
  const transcript = useTranscript();
  const { analysis, ready, hasAudio, available, findBestMoments, cancelAnalysis, hintsChanged } = transcript;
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
    findBestMoments();
  }, [source, account, ready, analysis.status, hasAudio, available, findBestMoments]);

  const moments = useMemo(() => (analysis.status === "done" ? analysis.moments : []), [analysis]);
  const video = analysis.status === "done" ? analysis.video : null;
  // Classement (4 clips ou plus) : le clip ouvert à côté de la liste ; par défaut le mieux noté.
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const current = moments.find((m) => momentKey(m) === selectedKey) ?? moments[0];
  const detailRef = useRef<HTMLDivElement>(null);

  // ---------- Montage automatique de chaque clip (dans le navigateur, un à la fois, gardé) ----------
  const [montages, setMontages] = useState<Record<string, MontageState>>({});
  const montageJobs = useRef(new Map<string, Promise<Composition | null>>());
  const done = transcript.state.status === "done" ? transcript.state.transcript : null;
  /** Préférences de cadrage de la vidéo (générales + réglages propres) : le montage les respecte. */
  const editing = useEditingPreferences();
  const framing = useMemo(() => framingOf(editing), [editing]);
  const montageOf = useCallback(
    (m: Moment): Promise<Composition | null> => {
      const key = momentKey(m);
      const known = montageJobs.current.get(key);
      if (known) return known;
      if (!source) return Promise.resolve(null);
      setMontages((s) => ({ ...s, [key]: { status: "running" } }));
      const job = autoMontage(source.file, m.start, m.end, { loudness: done?.loudness, framing })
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

  // ---------- Silences et hésitations de chaque clip (d'après son son, dans le navigateur) ----------
  const [tightens, setTightens] = useState<Record<string, Tighten>>({});
  const tightenJobs = useRef(new Map<string, Promise<Tighten | null>>());
  const tightenOf = useCallback(
    (m: Moment): Promise<Tighten | null> => {
      const base = clipFor(m);
      if (!source || !done || !base.tighten || !needsTightening(base)) return Promise.resolve(null);
      const key = `${momentKey(m)}|${JSON.stringify(base.tighten.settings ?? null)}`;
      const known = tightenJobs.current.get(key);
      if (known) return known;
      const job = autoTighten({
        file: source.file,
        start: base.start,
        end: base.end,
        words: done.words,
        loudness: done.loudness,
        settings: base.tighten.settings,
        enabled: base.tighten.enabled,
      })
        .then((r) => {
          setTightens((s) => ({ ...s, [momentKey(m)]: r.tighten }));
          return r.tighten;
        })
        .catch((e) => {
          console.error(e);
          tightenJobs.current.delete(key);
          return null;
        });
      tightenJobs.current.set(key, job);
      return job;
    },
    [source, done, clipFor],
  );
  useEffect(() => {
    tightenJobs.current = new Map();
    setTightens({});
  }, [source, done]);
  useEffect(() => {
    for (const m of moments) void tightenOf(m);
  }, [moments, tightenOf]);

  /** Extrait tel qu'il sera exporté : réglages du montage, sinon montage automatique s'il est prêt. */
  const previewClip = (m: Moment): Clip => {
    const base = clipFor(m);
    const mont = montages[momentKey(m)];
    const tight = tightens[momentKey(m)];
    // Recadrage simple choisi (null) : on le respecte, comme l'export.
    const framed = base.composition === undefined && mont?.status === "done" ? { ...base, aspect: "9:16" as const, composition: mont.composition } : base;
    // Silences et hésitations calculés d'après le son (l'interrupteur du clip reste maître).
    return framed.tighten && needsTightening(framed) && tight ? { ...framed, tighten: { ...tight, enabled: framed.tighten.enabled } } : framed;
  };

  // ---------- Exports (file d'attente : un clip à la fois, téléchargé dès qu'il est prêt) ----------
  const [queue, setQueue] = useState<string[]>([]);
  const exporting = useRef(false);
  /** Clips exportés pour être partagés : pas de téléchargement automatique à la fin. */
  const forShare = useRef(new Set<string>());
  useEffect(() => {
    if (exporting.current || queue.length === 0) return;
    const id = queue[0];
    if (!state.clips.some((c) => c.id === id)) return; // extrait tout juste créé : au prochain rendu
    // Déjà exporté entre-temps (double demande) : pas de second téléchargement.
    if (state.exports[id]?.status === "done") {
      setQueue((q) => q.slice(1));
      return;
    }
    exporting.current = true;
    void exportOne(id)
      .then((r) => {
        if (r?.status === "done" && !forShare.current.has(id)) download(r.url, r.fileName);
        forShare.current.delete(id);
        const cancelled = r?.status === "error" && r.message === t.errors.exportCancelled;
        setQueue((q) => (cancelled || r === null ? [] : q.slice(1)));
      })
      .finally(() => {
        exporting.current = false;
      });
  }, [queue, state.clips, state.exports, exportOne]);

  /**
   * Prépare l'extrait du moment (avec son montage automatique) et le met dans la file ;
   * déjà exporté → simple téléchargement.
   */
  const prepare = async (m: Moment): Promise<string | null> => {
    const [composition, tighten] = await Promise.all([montageOf(m), tightenOf(m)]);
    const id = ensureClip(m, { composition, tighten });
    // Extrait créé avant le montage automatique : on lui ajoute le montage.
    const existing = id ? state.clips.find((c) => c.id === id) : null;
    if (id && existing && existing.composition === undefined && composition) setComposition(id, composition);
    return id;
  };
  /** `share` : export pour le panneau Partager (rien n'est téléchargé, la vidéo attend le geste). */
  const queueExport = async (m: Moment, share = false) => {
    const id = await prepare(m);
    if (!id) return;
    const ex = state.exports[id];
    if (share) forShare.current.add(id);
    else forShare.current.delete(id);
    if (ex?.status === "done") return share ? undefined : download(ex.url, ex.fileName);
    if (ex?.status === "running") return;
    // File lue à jour (un double clic arrivait avec une file périmée : clip exporté deux fois).
    setQueue((q) => (q.includes(id) ? q : [...q, id]));
  };

  /** « Tout exporter » en cours de préparation : un second clic est ignoré. */
  const preparingAll = useRef(false);
  const exportAll = async () => {
    if (preparingAll.current) return;
    preparingAll.current = true;
    try {
      const ids: string[] = [];
      for (const m of moments) {
        const id = await prepare(m);
        if (!id || ids.includes(id)) continue;
        ids.push(id);
      }
      const todo = ids.filter((id) => state.exports[id]?.status !== "done");
      if (todo.length) setQueue((q) => [...q, ...todo.filter((id) => !q.includes(id))]);
    } finally {
      preparingAll.current = false;
    }
  };

  // ---------- Actions (sans compte : connexion d'abord, puis l'action continue) ----------
  const [pending, setPending] = useState<Pending | null>(null);
  /**
   * « Modifier » : le clip (avec son montage automatique s'il est déjà prêt) s'ouvre seul dans le
   * studio. Montage pas encore prêt : le studio le termine (useAutoMontage).
   */
  const edit = (m: Moment) => {
    const mont = montages[momentKey(m)];
    const id = ensureClip(m, { select: true, composition: mont?.status === "done" ? mont.composition : null, tighten: tightens[momentKey(m)] ?? null });
    if (id) router.push("/studio");
  };
  /** Recherche : le studio s'ouvre sur le clip, placé sur le passage retrouvé. */
  const openAt = (clipId: string, at: number) => {
    if (!state.clips.some((c) => c.id === clipId)) return;
    requestSeek(clipId, at);
    select(clipId);
    router.push("/studio");
  };
  /** Recherche : nouveau clip (15 à 45 s, sans accroche) autour du passage, ouvert dans le studio. */
  const createAt = (range: { start: number; end: number }, at: number) => {
    const id = ensureClip({ ...range, score: 0, title: "", reason: "", hook: "" }, { select: true });
    if (!id) return;
    requestSeek(id, at);
    router.push("/studio");
  };
  const run = (action: Pending) => {
    if (action.kind === "export") void queueExport(action.moment);
    else if (action.kind === "share") void queueExport(action.moment, true);
    else if (action.kind === "edit") edit(action.moment);
    else if (action.kind === "open-at") openAt(action.clipId, action.at);
    else if (action.kind === "create-at") createAt(action.range, action.at);
    else void exportAll();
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

  // ---------- Recherche dans la transcription (tiroir) ----------
  const [searchOpen, setSearchOpen] = useState(false);
  const closeSearch = useCallback(() => setSearchOpen(false), []);
  useDismiss(searchOpen, closeSearch, { modal: true });
  // Autre vidéo : le tiroir se ferme.
  useEffect(() => setSearchOpen(false), [source]);
  const searchable = Boolean(source && hasAudio && transcript.state.status === "done");
  /** Un passage écouté dans la recherche : l'aperçu des cartes qui jouait s'arrête. */
  const pauseCards = useCallback(() => {
    const p = currentPreview();
    if (p && !p.media.paused) p.media.pause();
  }, []);

  // Espace : lecture / pause de l'aperçu courant (celui qui joue, le dernier lancé, sinon le premier).
  useShortcuts(
    {
      playPause: () => {
        const p = currentPreview();
        if (!p) return false;
        p.toggle();
      },
    },
    moments.length > 0,
  );

  if (!source) {
    return (
      <EmptyState icon={<IconFilm className="h-5 w-5" />} title={t.studio.noVideoTitle} href="/" action={t.studio.noVideoAction} />
    );
  }

  // ---------- Bandeau d'état ----------
  let status: ReactNode = null;
  if (account === "loading" || (signedIn && !ready && analysis.status === "idle")) {
    status = <StatusLine icon={<IconSpinner className="h-4 w-4 text-accent" />} text={t.results.loading} />;
  } else if (!hasAudio) {
    status = <StatusLine icon={<IconAlert className="h-4 w-4 text-warning" />} text={t.results.noAudio} />;
  } else if (!available) {
    status = <StatusLine icon={<IconAlert className="h-4 w-4 text-warning" />} text={t.results.notConfigured} />;
  } else if (analysis.status === "running") {
    const p = transcript.state.status === "running" ? transcript.state.progress : null;
    const step =
      analysis.step === "analysis"
        ? t.results.selecting
        : analysis.step === "visual"
          ? t.results.visualStep
        : p?.step === "transcription"
          ? t.results.transcribing(Math.round(p.progress * 100))
          : p
            ? t.results.extracting(Math.round(p.progress * 100))
            : t.results.preparing;
    status = (
      <div className="flex flex-wrap items-center gap-3" aria-live="polite">
        <StatusLine icon={<IconSpinner className="h-4 w-4 text-accent" />} text={`${step} ${t.results.stayHere}`} />
        <button type="button" onClick={cancelAnalysis} className={button("ghost", "sm")}>
          {t.common.cancel}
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
          <button type="button" onClick={() => findBestMoments()} className={button("secondary", "sm")}>
            {t.results.retry}
          </button>
        )}
      </div>
    );
  } else if (!signedIn && analysis.status !== "done") {
    status = (
      <div className="rounded-2xl border border-line bg-surface p-5">
        <p className="font-display text-base font-bold tracking-tight">{t.results.promoTitle}</p>
        <div className="mt-3">
          <SignInPrompt text={t.results.freeAccount} reason={t.results.signInDetect} />
        </div>
      </div>
    );
  } else if (analysis.status === "done" && moments.length === 0) {
    status = (
      <StatusLine
        icon={<IconAlert className="h-4 w-4 text-muted" />}
        text={
          analysis.basis === "sound"
            ? t.results.noneSound
            : t.results.none
        }
      />
    );
  } else if (analysis.status === "done" && analysis.basis === "sound") {
    status = (
      <StatusLine
        icon={<IconAlert className="h-4 w-4 text-muted" />}
        text={analysis.focus ? `${t.results.soundBasis} ${t.results.focusUnused}` : t.results.soundBasis}
      />
    );
  } else if (analysis.status === "done" && analysis.focus) {
    // Consigne : on dit franchement si peu ou aucun passage n'y correspond (jamais de faux positif).
    const matching = moments.filter((m) => m.focusMatch === true).length;
    const text = !analysis.focusApplied
      ? t.results.focusUnused
      : matching === 0
        ? t.results.focusNoMatch
        : matching < moments.length
          ? t.results.focusPartial(matching, moments.length)
          : null;
    if (text) status = <StatusLine icon={<IconSparkle className="h-4 w-4 text-muted" />} text={text} />;
  }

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

  /** Carte complète d'un clip : aperçu, liens et actions (identique en grille et dans le classement). */
  const card = (m: Moment, i: number, as?: "div") => {
    const action = actionFor(m);
    const clipId = action.kind === "create" ? null : action.clipId;
    const ex = clipId ? state.exports[clipId] : undefined;
    const shown = previewClip(m);
    // Numéro du clip dans le projet (celui de la vidéo exportée) ; pas encore créé : le suivant.
    const index = clipId ? state.clips.findIndex((c) => c.id === clipId) : -1;
    const clipNumber = index >= 0 ? index + 1 : state.clips.length + 1;
    return (
      <ClipCard
        key={`${m.start}-${m.end}`}
        as={as}
        moment={m}
        clip={shown}
        montage={montages[momentKey(m)]?.status ?? "idle"}
        rank={i + 1}
        url={source.url}
        info={source.info}
        exportState={ex}
        waiting={clipId !== null && queued.has(clipId) && ex?.status !== "running"}
        note={action.kind === "overlap" ? t.results.overlapNote(action.number) : null}
        resultsHref={signedIn && clipId && state.projectId ? performanceHref({ projectId: state.projectId, clipId }) : null}
        locked={!signedIn}
        exportDisabled={busy && ex?.status !== "running"}
        onExport={() => ask({ kind: "export", moment: m }, t.results.signInExportOne)}
        onPrepareShare={() => ask({ kind: "share", moment: m }, t.share.signIn)}
        onEdit={() => ask({ kind: "edit", moment: m }, t.results.signInEditOne)}
        onSubtitles={() => downloadSubtitles(shown, source.file.name, clipNumber)}
        onCancel={() => {
          if (clipId) cancelExport(clipId);
        }}
      />
    );
  };

  /** Classement : ouvre un clip ; sur téléphone, la carte (au-dessus de la liste) revient à l'écran. */
  const open = (m: Moment) => {
    setSelectedKey(momentKey(m));
    if (window.matchMedia("(max-width: 639.98px)").matches) {
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      detailRef.current?.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" });
    }
  };
  /** Flèches, Début, Fin : passer d'un clip à l'autre sans la souris (comparaison rapide). */
  const onRankingKey = (e: KeyboardEvent<HTMLOListElement>) => {
    const i = current ? moments.indexOf(current) : 0;
    const next = ({ ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: moments.length - 1 } as Record<string, number>)[e.key];
    if (next === undefined) return;
    e.preventDefault();
    const j = Math.max(0, Math.min(moments.length - 1, next));
    setSelectedKey(momentKey(moments[j]));
    e.currentTarget.querySelectorAll<HTMLButtonElement>("button[data-row]")[j]?.focus();
  };

  return (
    <main className="flex w-full flex-1 flex-col gap-3 px-4 py-4 sm:h-[calc(100dvh-3.5rem)] sm:overflow-hidden sm:px-6">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-xl font-bold tracking-tight sm:text-2xl">{t.results.title}</h1>
          {video && (
            <p className="truncate text-[13px] text-subtle" title={video.topic}>
              {video.topic}
            </p>
          )}
          {analysis.status === "done" && analysis.focusApplied && analysis.basis !== "sound" && (
            <p className="truncate text-[13px] text-muted" title={analysis.focusApplied}>
              {t.results.focus(analysis.focusApplied)}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {searchable && (
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-haspopup="dialog"
              aria-expanded={searchOpen}
              className={button("secondary", "sm")}
            >
              <IconSearch />
              {t.search.open}
            </button>
          )}
          {showCards && (
            <button
              type="button"
              onClick={() => ask({ kind: "export-all" }, t.journey.signInToExport)}
              disabled={busy || queue.length > 0 || allExported}
              className={button("primary", "sm")}
            >
              {queue.length > 0 ? <IconSpinner /> : <IconDownload />}
              {allExported
                ? t.results.allExported
                : queue.length > 0
                  ? t.results.exportingQueue(queue.length)
                  : t.results.exportAll(moments.length)}
            </button>
          )}
        </div>
      </div>

      {status && <div className="shrink-0">{status}</div>}
      {/* Préférences IA changées depuis l'analyse : jamais relancée seule (quota), proposé ici. */}
      {signedIn && hintsChanged && analysis.status === "done" && (
        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-muted">
          <span className="flex items-center gap-2">
            <IconSparkle className="h-4 w-4 shrink-0 text-muted" />
            {t.results.prefsChanged}
          </span>
          <button type="button" onClick={() => findBestMoments()} title={t.results.rerunHint} className={button("secondary", "sm")}>
            {t.results.rerunWithPrefs}
          </button>
        </div>
      )}
      {analysis.status === "done" && (analysis.visual === "failed" || analysis.visual === "quota") && moments.length > 0 && (
        // Analyse visuelle demandée mais impossible : on le dit, les clips restent ceux du moteur habituel.
        <div className="shrink-0">
          <StatusLine
            icon={<IconAlert className="h-4 w-4 text-muted" />}
            text={analysis.visual === "quota" ? t.results.visualQuota : t.results.visualFailed}
          />
        </div>
      )}
      {showCards && !signedIn && (
        <div className="shrink-0">
          <SignInPrompt text={t.results.accountRequired} reason={t.results.signInEditExport} />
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

      {showCards && moments.length < RANKING_FROM && (
        <ol className={gridClass} style={grid}>
          {moments.map((m, i) => card(m, i))}
        </ol>
      )}

      {/* 4 clips ou plus : classement compact à gauche, un seul aperçu complet à droite (une seule
          vidéo chargée à la fois, au lieu d'une par carte). */}
      {showCards && moments.length >= RANKING_FROM && current && (
        <div className="grid gap-4 sm:min-h-0 sm:flex-1 sm:justify-center sm:[grid-template-columns:minmax(0,560px)_minmax(300px,400px)]">
          <ol aria-label={t.results.ranking} onKeyDown={onRankingKey} className="flex flex-col gap-1 sm:min-h-0 sm:overflow-y-auto">
            {moments.map((m, i) => {
              const action = actionFor(m);
              const ex = action.kind === "create" ? undefined : state.exports[action.clipId];
              const waiting = action.kind !== "create" && queued.has(action.clipId);
              return (
                <ClipRow
                  key={`${m.start}-${m.end}`}
                  moment={m}
                  rank={i + 1}
                  length={outputDuration(previewClip(m))}
                  selected={m === current}
                  status={ex?.status === "running" ? ex.progress : ex?.status === "done" ? "done" : waiting ? "waiting" : null}
                  onSelect={() => open(m)}
                />
              );
            })}
          </ol>
          <div ref={detailRef} className="flex scroll-mt-4 flex-col max-sm:order-first sm:min-h-0 [&>*]:flex-1">
            {card(current, moments.indexOf(current), "div")}
          </div>
        </div>
      )}

      {searchOpen && searchable && (
        <div className="fixed inset-0 z-40 flex justify-end">
          <button
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            onClick={closeSearch}
            className="absolute inset-0 cursor-default bg-canvas/60 backdrop-blur-[2px] animate-fade-in"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="results-search-title"
            className="relative flex h-full w-full max-w-md flex-col border-l border-line bg-surface shadow-2xl animate-fade-in"
          >
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-4 py-3">
              <h2 id="results-search-title" className="flex items-center gap-2 font-display text-base font-bold tracking-tight">
                <IconSearch className="h-4 w-4 text-accent" />
                {t.search.title}
              </h2>
              <button type="button" onClick={closeSearch} aria-label={t.search.close} title={t.search.close} className={iconButton("sm")}>
                <IconClose className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4 [&_ol]:max-h-none">
              <TranscriptSearch
                autoFocus
                onPreviewPlay={pauseCards}
                onOpenClip={(clipId, at) => ask({ kind: "open-at", clipId, at }, t.search.signInOpen)}
                onCreateClip={(range, at) => ask({ kind: "create-at", range, at }, t.search.signInCreate)}
              />
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

/** Au-delà de 3 clips, les cartes côte à côte deviennent illisibles : classement + un aperçu. */
const RANKING_FROM = 4;

/**
 * Ligne du classement : rang, titre, format, passage, durée et note (chiffre et barre, pour
 * comparer d'un coup d'œil). Toute la ligne ouvre le clip dans la carte voisine.
 */
function ClipRow({
  moment: m,
  rank,
  length,
  selected,
  status,
  onSelect,
}: {
  moment: Moment;
  rank: number;
  /** Durée du clip monté (hésitations et silences retirés). */
  length: number;
  selected: boolean;
  /** Export : progression (0 à 1), terminé, en file d'attente, ou rien. */
  status: number | "done" | "waiting" | null;
  onSelect: () => void;
}) {
  const format = m.editorial?.formats[0];
  const [text, bar] = m.score >= 80 ? ["text-success", "bg-success"] : m.score >= 60 ? ["text-warning", "bg-warning"] : ["text-muted", "bg-subtle"];
  return (
    <li>
      <button
        type="button"
        data-row
        onClick={onSelect}
        aria-current={selected || undefined}
        // Une seule ligne dans l'ordre de tabulation ; les flèches passent aux autres.
        tabIndex={selected ? 0 : -1}
        className={`grid w-full grid-cols-[1.25rem_minmax(0,1fr)_3.25rem] items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors ${
          selected ? "border-line-strong bg-raised" : "border-transparent hover:bg-raised/50"
        }`}
      >
        <span className={`text-[13px] font-semibold tabular-nums ${selected ? "text-fg" : "text-subtle"}`}>{rank}</span>
        <span className="min-w-0">
          <span className="flex items-center gap-1.5">
            <span className="truncate font-display text-sm font-bold tracking-tight text-fg">{m.title || t.results.clip(rank)}</span>
            {status === "done" ? (
              <span className="shrink-0 text-success"><IconCheck className="h-3.5 w-3.5" /><span className="sr-only">{t.results.rowExported}</span></span>
            ) : status === "waiting" ? (
              <span className="shrink-0 text-muted"><IconClock className="h-3.5 w-3.5" /><span className="sr-only">{t.results.rowWaiting}</span></span>
            ) : typeof status === "number" ? (
              <span className="flex shrink-0 items-center gap-1 text-[11px] tabular-nums text-muted">
                <IconSpinner className="h-3 w-3" />
                {Math.round(status * 100)} %
              </span>
            ) : null}
          </span>
          <span className="mt-0.5 flex min-w-0 items-center gap-2 text-[11px] tabular-nums text-subtle">
            {format && <span className="shrink-0 text-muted">{FORMATS[format.id].label}</span>}
            <span className="shrink-0">{formatTime(m.start, false)}</span>
            <span className="shrink-0">{Math.round(length)} s</span>
            {m.focusMatch === false && <span className="truncate">{t.results.offFocus}</span>}
          </span>
        </span>
        <span className="flex flex-col items-end gap-1" title={t.results.scoreTitle}>
          <span className={`text-sm font-bold tabular-nums ${text}`}>
            {m.score}
            <span className="sr-only"> {t.results.outOf100}</span>
          </span>
          <span className="h-1 w-full overflow-hidden rounded-full bg-line" aria-hidden="true">
            <span className={`block h-full rounded-full ${bar}`} style={{ width: `${m.score}%` }} />
          </span>
        </span>
      </button>
    </li>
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
  as: Root = "li",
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
  onPrepareShare,
  onEdit,
  onSubtitles,
  onCancel,
  montage,
  resultsHref,
}: {
  /** « div » : carte seule, à côté du classement (hors d'une liste). */
  as?: "li" | "div";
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
  /** Panneau Partager : exporter le clip sans le télécharger. */
  onPrepareShare: () => void;
  /** Ouvrir ce clip seul dans le studio. */
  onEdit: () => void;
  /** Télécharger les sous-titres seuls (.srt), minutés comme la vidéo montée. */
  onSubtitles: () => void;
  onCancel: () => void;
  /** Montage automatique de ce clip : en cours, prêt, en échec (aperçu en recadrage simple). */
  montage: "idle" | MontageState["status"];
  /** Page Performances, saisie de ce clip (clip créé, avec un compte) ; null sinon. */
  resultsHref: string | null;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  /**
   * Panneau ouvert par-dessus l'aperçu (la page reste sans défilement) : « Pourquoi cette note ? »,
   * « Textes de publication » ou « Partager ».
   */
  const [panel, setPanel] = useState<Panel | null>(null);
  const publish = isPublishTexts(m.publish) ? m.publish : null;
  // Contenu gardé pendant l'animation de fermeture.
  const shownPanel = useRef<Panel>("why");
  if (panel) shownPanel.current = panel;
  const overlay = usePresence(panel !== null);
  const whyButton = useRef<HTMLButtonElement>(null);
  const publishButton = useRef<HTMLButtonElement>(null);
  const shareButton = useRef<HTMLButtonElement>(null);
  const panelClose = useRef<HTMLButtonElement>(null);
  /** Ferme le panneau ; le focus revient sur le lien qui l'a ouvert. */
  const closePanel = useCallback(() => {
    setPanel(null);
    const from = { why: whyButton, publish: publishButton, share: shareButton }[shownPanel.current];
    from.current?.focus({ preventScroll: true });
  }, []);
  const togglePanel = (which: Panel) => (panel === which ? closePanel() : setPanel(which));
  // Échap ferme le panneau (le plus récent d'abord, s'il y en a plusieurs).
  useDismiss(panel !== null, closePanel);
  // Ouverture : le focus va sur « Fermer » (le panneau recouvre l'aperçu).
  useEffect(() => {
    if (panel) panelClose.current?.focus({ preventScroll: true });
  }, [panel]);
  const { state: transcriptState } = useTranscript();
  const transcript = transcriptState.status === "done" ? transcriptState.transcript : null;
  const family = useActiveOverlayFace();
  const brand = useBrandOverlay();
  // Durée du clip monté (hésitations et silences retirés).
  const length = outputDuration(clip);
  // Sous-titres seuls (.srt) : lien discret à côté de « Pourquoi cette note ? » (avec un compte).
  const srt = useMemo(() => (locked ? "none" : srtStatus(clip)), [clip, locked]);
  const format = m.editorial?.formats[0];
  const [rw, rh] = RATIO[clip.aspect];


  // Image affichée : la vidéo recadrée, puis accroche et sous-titres, par les fonctions de l'export.
  const clipRef = useRef(clip);
  clipRef.current = clip;
  const scratch = useRef<Scratch | null>(null);
  const draw = () => {
    const v = videoRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!v || !canvas || !ctx || v.readyState < 2 || !family) return;
    const c = displayClip(clipRef.current);
    // Lecture : les passages retirés (hésitations, silences) sont sautés, comme à l'export.
    const to = v.paused ? null : skipTarget(c, v.currentTime, 0.03);
    if (to !== null) v.currentTime = to;
    const t = Math.min(Math.max(v.currentTime, c.start), c.end);
    if (c.composition?.segments.length) {
      // Montage automatique : composition 9:16, comme à l'export.
      const W = PREVIEW_SHORT_SIDE;
      const H = Math.round((PREVIEW_SHORT_SIDE * 16) / 9);
      if (canvas.width !== W) canvas.width = W;
      if (canvas.height !== H) canvas.height = H;
      scratch.current ??= createScratch(W, H);
      drawComposition(ctx, W, H, videoDraw(v), info.width, info.height, c.composition, t, scratch.current);
      drawOverlays(ctx, W, H, c, t, family, brand);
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
    drawOverlays(ctx, W, H, c, t, family, brand);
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
      setProgress(Math.min(1, Math.max(0, sourceToOutput(clipRef.current, v.currentTime) / length)));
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
  }, [playing, family, clip, brand]);

  const toggle = () => {
    const v = videoRef.current;
    if (!v) return;
    const c = clipRef.current;
    if (v.paused) {
      if (v.currentTime < c.start || v.currentTime >= c.end - 0.1) v.currentTime = outputToSource(c, 0);
      // Pause demandée avant le début effectif de la lecture : pas une erreur.
      v.play().catch((e: unknown) => {
        if ((e as { name?: string } | null)?.name !== "AbortError") console.error(e);
      });
    } else {
      v.pause();
    }
  };
  const toggleRef = useRef(toggle);
  toggleRef.current = toggle;
  // Inscrit l'aperçu : un seul joue à la fois, et Espace le commande (page Résultats).
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    return registerPreview({ media: v, toggle: () => toggleRef.current() });
  }, []);

  const running = ex?.status === "running";

  return (
    <Root className="group flex min-h-0 flex-col overflow-hidden rounded-2xl border border-line bg-surface transition-colors hover:border-line-strong animate-fade-in">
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
            onPlay={(e) => {
              claimPlayback(e.currentTarget);
              setPlaying(true);
            }}
            onPause={() => setPlaying(false)}
            className="absolute inset-0 h-full w-full object-cover opacity-0"
            aria-hidden="true"
            tabIndex={-1}
          />
          <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-label={t.results.previewLabel(rank)} />
          {montage === "running" && (
            <span className="absolute left-2.5 top-2.5 z-10 flex items-center gap-1.5 rounded-full bg-black/70 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur">
              <IconSpinner className="h-3 w-3" />
              {t.results.autoMontage}
            </span>
          )}
          <span
            title={t.results.scoreTitle}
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
            aria-label={playing ? t.results.pause(rank) : t.results.play(rank)}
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
        {overlay.mounted && (
          <div
            role="dialog"
            aria-label={
              shownPanel.current === "share"
                ? t.share.label(rank)
                : shownPanel.current === "publish"
                  ? t.publish.label(rank)
                  : t.results.whyLabel(rank)
            }
            className={`absolute inset-0 z-20 overflow-y-auto bg-surface/95 p-3 text-xs text-muted backdrop-blur ${
              overlay.leaving ? "pointer-events-none animate-fade-out" : "animate-fade-in"
            }`}
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="font-display text-sm font-bold text-fg">
                {shownPanel.current === "share"
                  ? t.share.title
                  : shownPanel.current === "publish"
                    ? t.publish.open
                    : t.results.whyTitle(m.score)}
              </p>
              <button ref={panelClose} type="button" onClick={closePanel} className={button("ghost", "sm")}>
                {t.common.close}
              </button>
            </div>
            {shownPanel.current === "share" ? (
              <SharePanel
                ex={ex}
                texts={publish}
                title={m.title}
                waiting={waiting}
                exportDisabled={exportDisabled}
                onPrepare={onPrepareShare}
                onCancel={onCancel}
              />
            ) : shownPanel.current === "publish" && publish ? (
              <PublishPanel texts={publish} />
            ) : (
              <ScoreExplanation moment={m} transcript={transcript} />
            )}
          </div>
        )}
      </div>

      <div className="flex shrink-0 flex-col gap-1.5 p-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="truncate font-display text-sm font-bold tracking-tight" title={m.title || t.results.clip(rank)}>
            {m.title || t.results.clip(rank)}
          </h2>
          {format && (
            <span className="shrink-0 rounded-full border border-line px-2 py-0.5 text-[10px] font-semibold text-muted" title={FORMATS[format.id].hint}>
              {FORMATS[format.id].label}
            </span>
          )}
        </div>
        <p className="text-[11px] tabular-nums text-subtle">
          {formatTime(clip.start, false)} – {formatTime(clip.end, false)} · {Math.round(length)} s
          {clip.composition && t.results.autoShots(clip.composition.segments.length)}
          {" · "}
          <button
            ref={whyButton}
            type="button"
            onClick={() => togglePanel("why")}
            aria-expanded={panel === "why"}
            className="font-semibold text-fg underline-offset-4 hover:underline"
          >
            {t.results.why}
          </button>
          {publish && (
            <>
              {" · "}
              <button
                ref={publishButton}
                type="button"
                onClick={() => togglePanel("publish")}
                aria-expanded={panel === "publish"}
                className="font-semibold text-fg underline-offset-4 hover:underline"
              >
                {t.publish.open}
              </button>
            </>
          )}
          {srt !== "none" && (
            <>
              {" · "}
              <button
                type="button"
                onClick={onSubtitles}
                disabled={srt === "pending"}
                aria-label={t.results.srtLabel(rank)}
                title={srt === "pending" ? t.studio.srtPending : undefined}
                className="font-semibold text-fg underline-offset-4 hover:underline disabled:cursor-wait disabled:text-subtle disabled:no-underline"
              >
                {t.results.srt}
              </button>
            </>
          )}
          {resultsHref && (
            <>
              {" · "}
              <Link
                href={resultsHref}
                title={t.performance.resultsLinkTitle}
                className="font-semibold text-fg underline-offset-4 hover:underline"
              >
                {t.performance.resultsLink}
              </Link>
            </>
          )}
        </p>
        {m.reason && (
          <p className="line-clamp-2 text-xs leading-snug text-muted" title={m.reason}>
            {m.reason}
          </p>
        )}
        {note && <p className="text-[11px] text-warning">{note}</p>}
        {m.focusMatch === false && <p className="text-[11px] text-subtle">{t.results.offFocus}</p>}

        {running ? (
          <div className="flex items-center gap-2">
            <ProgressBar className="flex-1" value={ex.progress} />
            <span className="text-[11px] tabular-nums text-muted">{Math.round(ex.progress * 100)} %</span>
          </div>
        ) : waiting ? (
          <p className="text-[11px] text-muted">{t.results.waiting}</p>
        ) : ex?.status === "done" ? (
          <p className="text-[11px] tabular-nums text-success">
            {t.results.exported(ex.width, ex.height, (ex.bytes / 1_000_000).toFixed(1).replace(".", t.units.decimal))}
          </p>
        ) : ex?.status === "error" ? (
          <p role="alert" className="line-clamp-2 text-[11px] text-danger" title={ex.message}>
            {ex.message}
          </p>
        ) : null}

        {/* Trois actions sur une ligne : libellés sans icône pour tenir dans une carte de téléphone. */}
        <div className="grid grid-cols-3 gap-1.5">
          {running ? (
            <button type="button" onClick={onCancel} aria-label={t.results.cancelExport} title={t.results.cancelExport} className={button("secondary", "sm", "px-2")}>
              {t.common.cancel}
            </button>
          ) : ex?.status === "done" ? (
            <a href={ex.url} download={ex.fileName} className={button("inverse", "sm", "px-2")}>
              {t.results.download}
            </a>
          ) : (
            <button
              type="button"
              onClick={onExport}
              disabled={exportDisabled || waiting}
              title={locked ? t.results.exportLocked : undefined}
              className={button("primary", "sm", "px-2")}
            >
              {t.results.export}
            </button>
          )}
          <button
            ref={shareButton}
            type="button"
            onClick={() => togglePanel("share")}
            aria-expanded={panel === "share"}
            className={button("secondary", "sm", "px-2")}
          >
            {t.share.open}
          </button>
          <button
            type="button"
            onClick={onEdit}
            disabled={running}
            title={locked ? t.results.editLocked : undefined}
            className={button("secondary", "sm", "px-2")}
          >
            {t.results.edit}
          </button>
        </div>
      </div>
    </Root>
  );
}
