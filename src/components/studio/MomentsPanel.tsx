"use client";

import { memo, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { button, iconButton } from "@/components/ui/button";
import {
  IconAlert,
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconClose,
  IconDownload,
  IconPencil,
  IconSparkle,
  IconSpinner,
} from "@/components/ui/icons";
import { usePreferences } from "@/state/preferences";
import { usePresence } from "@/state/usePresence";
import { useDismiss } from "@/state/useShortcuts";
import ProgressBar from "@/components/ui/ProgressBar";
import { HOOK_ANGLES } from "@/lib/ai/hooks";
import type { Moment, VideoInsight } from "@/lib/ai/moments";
import ScoreExplanation from "./ScoreExplanation";
import type { Transcript } from "@/lib/ai/transcript";
import { formatTime } from "@/lib/time";
import SignInPrompt from "@/components/auth/SignInPrompt";
import OffersLink from "@/components/ui/OffersLink";
import { useAuth } from "@/state/auth";
import type { ExportState } from "@/state/project";
import { useTranscript } from "@/state/transcript";
import { t } from "@/i18n";

function scoreColor(score: number): string {
  if (score >= 80) return "bg-success/15 text-success";
  if (score >= 60) return "bg-warning/15 text-warning";
  return "bg-raised text-muted";
}

/**
 * Moments forts proposés par le moteur éditorial, en liste : note, titre, passage, et deux actions
 * (exporter, ouvrir dans le studio). Une ligne se déplie pour le reste : format, raison, accroche,
 * détail de la note.
 */
function MomentsPanel({
  onSelect,
  onExport,
  isCurrent,
  exportOf,
  exportDisabled,
}: {
  /** Ouvrir ce moment dans le studio. */
  onSelect: (m: Moment) => void;
  /** Exporter ce moment (clip créé s'il n'existe pas encore) et le télécharger. */
  onExport: (m: Moment) => void;
  /** Ce moment est-il le clip ouvert dans le studio ? */
  isCurrent: (m: Moment) => boolean;
  /** Export du clip de ce moment (s'il existe). */
  exportOf: (m: Moment) => ExportState | undefined;
  /** Un export est déjà en cours (un seul à la fois). */
  exportDisabled: boolean;
}) {
  const { state: transcriptState, analysis, available, hasAudio, findBestMoments, cancelAnalysis } = useTranscript();
  const transcript = transcriptState.status === "done" ? transcriptState.transcript : null;
  const { status: account, offer } = useAuth();

  if (!available) return null;

  const launcher = !hasAudio ? (
    <p className="text-ui text-subtle">{t.moments.noAudio}</p>
  ) : (
    <div className="animate-fade-in">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={findBestMoments}
          className={button("primary")}
        >
          <IconSparkle />
          {t.moments.find}
        </button>
      </div>
      {offer && offer.momentsPerAnalysis < 10 && (
        <p className="mt-2 text-caption text-subtle">
          {t.moments.planLimit(offer.momentsPerAnalysis)} <OffersLink />
        </p>
      )}
    </div>
  );

  const signedIn = account === "signed-in";
  let body;
  if (!signedIn) {
    body = (
      <SignInPrompt
        text={t.moments.accountRequired}
        reason={t.moments.signIn}
      />
    );
  } else if (analysis.status === "running") {
    body = (
      <div className="flex flex-wrap items-center gap-3 text-ui text-muted" aria-live="polite">
        <IconSpinner className="h-4 w-4 text-accent" />
        {analysis.step === "transcription" ? t.moments.transcribing : t.moments.analyzing}
        <button type="button" onClick={cancelAnalysis} className={button("ghost", "sm")}>
          {t.common.cancel}
        </button>
      </div>
    );
  } else if (analysis.status === "done") {
    body =
      analysis.moments.length === 0 ? (
        <p className="text-ui text-muted">{t.moments.none}</p>
      ) : (
        <>
        {analysis.video && <VideoSummary video={analysis.video} />}
        <ol className="space-y-1.5">
          {analysis.moments.map((m) => (
            <MomentRow
              key={`${m.start}-${m.end}`}
              moment={m}
              transcript={transcript}
              current={isCurrent(m)}
              ex={exportOf(m)}
              exportDisabled={exportDisabled}
              onSelect={onSelect}
              onExport={onExport}
            />
          ))}
        </ol>
        </>
      );
  } else {
    body = (
      <>
        {launcher}
        {analysis.status === "error" && (
          <p role="alert" className="mt-3 flex items-start gap-2 text-ui text-danger">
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
          </p>
        )}
      </>
    );
  }

  return (
    <section className="rounded-card border border-line bg-surface p-4" aria-labelledby="moments-title">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id="moments-title" className="flex items-center gap-2 font-display text-lead font-semibold tracking-tight">
          <IconSparkle className="h-4 w-4 text-accent" />
          {t.moments.title}
          {signedIn && analysis.status === "done" && (
            <span className="font-medium text-subtle">{analysis.moments.length}</span>
          )}
        </h2>
      </div>
      {body}
    </section>
  );
}

/** Sujet de la vidéo selon l'IA, au-dessus des moments ; intervenants et sources de la relecture. */
function VideoSummary({ video }: { video: VideoInsight }) {
  const speakers = video.speakers ?? [];
  const sources = video.sources ?? [];
  return (
    <div className="mb-3 min-w-0">
      <p className="truncate text-ui font-semibold text-fg" title={video.summary || video.topic}>
        {video.topic}
      </p>
      {speakers.length > 0 && (
        <p className="truncate text-caption text-muted">
          {speakers.map((s, i) => (
            <span key={i} title={s.basis}>
              {i > 0 && " · "}
              {s.name ? (
                <>
                  <span className="font-medium text-fg">{s.name}</span>
                  {s.role && `, ${s.role}`}
                </>
              ) : (
                s.role
              )}
            </span>
          ))}
        </p>
      )}
      {speakers.some((s) => s.from === "web") && sources.length > 0 && (
        <p className="truncate text-caption text-subtle">
          {sources.map((s, i) => (
            <span key={s.url}>
              {i > 0 && " · "}
              <a href={s.url} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:text-fg hover:underline">
                {s.title}
              </a>
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

/** Un moment : ligne compacte, dépliable. */
function MomentRow({
  moment: m,
  transcript,
  current,
  ex,
  exportDisabled,
  onSelect,
  onExport,
}: {
  moment: Moment;
  transcript: Transcript | null;
  current: boolean;
  ex: ExportState | undefined;
  exportDisabled: boolean;
  onSelect: (m: Moment) => void;
  onExport: (m: Moment) => void;
}) {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const running = ex?.status === "running";
  return (
    <li
      aria-current={current ? "true" : undefined}
      className={`rounded-field border transition-colors ${current ? "border-accent/60 bg-accent/[0.05]" : "border-line bg-raised/30 hover:border-line-strong"}`}
    >
      <div className="flex items-center gap-1 py-1.5 pl-1.5 pr-2">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={detailsId}
          onClick={() => setOpen((o) => !o)}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-control px-1.5 py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <span
            title={t.moments.scoreTitle}
            className={`grid h-8 min-w-9 shrink-0 place-items-center rounded-control px-1.5 text-ui font-semibold tabular-nums ${scoreColor(m.score)}`}
          >
            {m.score}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-body font-semibold text-fg">{m.title || t.moments.untitled}</span>
            <span className="block text-caption tabular-nums text-subtle">
              {formatTime(m.start, false)} – {formatTime(m.end, false)} · {Math.round(m.end - m.start)} s
            </span>
          </span>
          <IconChevronDown className={`h-4 w-4 shrink-0 text-subtle transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
        {ex?.status === "done" ? (
          <a href={ex.url} download={ex.fileName} aria-label={t.results.download} title={t.results.download} className={iconButton("md", "text-success")}>
            <IconDownload className="h-4 w-4" />
          </a>
        ) : (
          <button
            type="button"
            onClick={() => onExport(m)}
            disabled={exportDisabled}
            aria-label={running ? t.moments.exporting : t.results.export}
            title={ex?.status === "error" ? ex.message : running ? `${Math.round(ex.progress * 100)} %` : t.results.export}
            className={iconButton("md", ex?.status === "error" ? "text-danger" : "text-accent")}
          >
            {running ? (
              <span className="text-micro font-semibold tabular-nums">{Math.round(ex.progress * 100)}</span>
            ) : ex?.status === "error" ? (
              <IconAlert className="h-4 w-4" />
            ) : (
              <IconDownload className="h-4 w-4" />
            )}
          </button>
        )}
        <button
          type="button"
          disabled={current}
          onClick={() => onSelect(m)}
          aria-label={current ? t.moments.selected : t.moments.select}
          title={current ? t.moments.selected : t.moments.select}
          className={iconButton("md", current ? "disabled:opacity-100 text-accent" : "")}
        >
          {current ? <IconCheck className="h-4 w-4" /> : <IconPencil className="h-4 w-4" />}
        </button>
      </div>
      {running && <ProgressBar className="mx-3 mb-2" value={ex.progress} />}
      {open && (
        <div id={detailsId} className="animate-fade-in px-3 pb-3 sm:pl-[3.75rem]">
          {m.reason && <p className="mt-2 text-ui leading-snug text-muted">{m.reason}</p>}
          {m.hook &&
            (m.hooks?.length ? (
              <p className="mt-1.5 text-ui leading-snug text-fg">
                <span className="mr-1.5 rounded bg-raised px-1 py-px text-micro font-semibold text-muted">
                  {t.moments.hookTag}
                  {m.hookAngle ? ` · ${HOOK_ANGLES[m.hookAngle]}` : ""}
                </span>
                {m.hook}
              </p>
            ) : (
              <p className="mt-1.5 text-ui leading-snug text-fg">{t.moments.quoted(m.hook)}</p>
            ))}
          {ex?.status === "error" && (
            <p role="alert" className="mt-2 text-caption text-danger">
              {ex.message}
            </p>
          )}
          <MomentDialogLink moment={m} label={t.results.why}>
            <ScoreExplanation moment={m} transcript={transcript} />
          </MomentDialogLink>
        </div>
      )}
    </li>
  );
}

/** Lien du moment (« Pourquoi cette note ? ») : ouvre une fenêtre, la carte garde sa taille. */
function MomentDialogLink({ moment, label, children }: { moment: Moment; label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const presence = usePresence(open);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className="group mt-2 inline-flex items-center gap-1 self-start text-caption font-semibold text-fg underline-offset-4 hover:underline"
      >
        {label}
        <IconChevronRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
      </button>
      {presence.mounted && (
        <MomentDialog moment={moment} title={label} leaving={presence.leaving} onClose={() => setOpen(false)}>
          {children}
        </MomentDialog>
      )}
    </>
  );
}

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Fenêtre modale (comme les Préférences) : Échap, un clic à côté ou ✕ la ferment, le focus revient ensuite au lien. Sert aussi au partage après export (ExportPanel). */
export function MomentDialog({
  moment,
  title,
  leaving,
  onClose,
  children,
}: {
  moment?: Moment;
  title: string;
  leaving: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const { theme } = usePreferences();
  const dialog = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  useDismiss(!leaving, onClose, { modal: true });

  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    close.current?.focus({ preventScroll: true });
    // Tab et Maj+Tab tournent dans la fenêtre.
    const onKey = (e: KeyboardEvent) => {
      const box = dialog.current;
      if (e.key !== "Tab" || !box) return;
      const items = Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const inside = box.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, []);

  // Portail : la carte du moment est animée, une position fixe à l'intérieur serait relative à elle.
  return createPortal(
    <div data-theme={theme} className={`fixed inset-0 z-50 grid place-items-center p-3 sm:p-4 ${leaving ? "pointer-events-none" : ""}`}>
      <button
        type="button"
        aria-label={t.common.close}
        tabIndex={-1}
        onClick={onClose}
        className={`absolute inset-0 bg-black/60-[2px] ${leaving ? "animate-fade-out" : "animate-fade-in"}`}
      />
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`relative flex max-h-[min(85dvh,680px)] w-full max-w-lg flex-col overflow-hidden rounded-panel border border-line bg-surface text-left text-fg shadow-pop ${
          leaving ? "animate-pop-out" : "animate-pop-in"
        }`}
      >
        <div className="flex items-start gap-3 border-b border-line px-5 py-4 pr-12">
          {moment && (
            <span className={`grid h-10 min-w-12 shrink-0 place-items-center rounded-field px-2 text-heading-sm font-semibold tabular-nums ${scoreColor(moment.score)}`}>
              {moment.score}
            </span>
          )}
          <div className="min-w-0">
            <h2 id={titleId} className="font-display text-lead font-semibold leading-snug tracking-tight">
              {title}
            </h2>
            {moment && (
              <p className="truncate text-caption text-subtle">
                {moment.title || t.moments.untitled} · {formatTime(moment.start, false)} – {formatTime(moment.end, false)}
              </p>
            )}
          </div>
          <button ref={close} type="button" aria-label={t.common.close} onClick={onClose} className={iconButton("sm", "absolute right-3 top-3")}>
            <IconClose className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 text-ui text-muted">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

/** Mémorisé : pendant la lecture, le studio se redessine à chaque image ; ce panneau, qui ne dépend pas de la position de lecture, n'est redessiné que si ses données changent. */
export default memo(MomentsPanel);
