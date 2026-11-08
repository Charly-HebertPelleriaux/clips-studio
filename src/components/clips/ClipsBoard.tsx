"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import Segmented from "@/components/ui/Segmented";
import { t } from "@/i18n";
import { ASPECT_RATIOS, RESOLUTIONS, type Clip, type Resolution } from "@/lib/edit-plan";
import { formatTime } from "@/lib/time";
import { isExportSupported } from "@/lib/video/export-clip";
import { useProject, type ExportState } from "@/state/project";

/**
 * Étape 3 du parcours : vérifier, exporter et télécharger les clips.
 * Les exports continuent si l'on change de page (ils vivent dans l'état partagé).
 */
export default function ClipsBoard() {
  const router = useRouter();
  const { state, busy, exportOne, exportAll, cancelExport, removeClip, select, setResolution } =
    useProject();
  const { source, clips, exports, resolution } = state;
  const supported = typeof window === "undefined" || isExportSupported();

  if (!source) {
    return (
      <EmptyState
        title={t.studio.noVideoTitle}
        text={t.studio.noVideoText}
        href="/nouveau"
        action={t.studio.noVideoAction}
      />
    );
  }
  if (clips.length === 0) {
    return <EmptyState title={t.clips.empty} href="/studio" action={t.clips.emptyAction} />;
  }

  const total = clips.reduce((s, c) => s + (c.end - c.start), 0);
  const doneCount = clips.filter((c) => exports[c.id]?.status === "done").length;
  const allDone = doneCount === clips.length;

  const exportAndDownload = async (id: string) => {
    const r = await exportOne(id);
    if (r?.status === "done") download(r.url, r.fileName);
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight">{t.clips.title}</h1>
          <p className="mt-1 text-sm text-dim">
            {clips.length} clip{clips.length > 1 ? "s" : ""} · {formatTime(total, false)} au total ·{" "}
            {doneCount} prêt{doneCount > 1 ? "s" : ""} à télécharger
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="w-44">
            <Segmented<Resolution>
              label="Qualité d'export"
              options={RESOLUTIONS.map((r) => ({ value: r, label: r }))}
              value={resolution}
              onChange={setResolution}
              disabled={busy}
            />
          </div>
          {!allDone && (
            <button
              type="button"
              disabled={busy || !supported}
              onClick={exportAll}
              className="rounded-full bg-accent px-5 py-3 text-sm font-semibold text-accent-ink hover:brightness-105 disabled:opacity-50"
            >
              {t.clips.exportAll(clips.length - doneCount)}
            </button>
          )}
        </div>
      </div>

      {!supported && (
        <p className="mt-4 rounded-xl bg-amber-500/15 px-4 py-3 text-sm text-amber-200">
          Ce navigateur ne permet pas l&apos;export vidéo. Utilisez une version récente de Chrome ou
          Edge.
        </p>
      )}
      {busy && <p className="mt-4 text-sm text-dim">{t.clips.keepTabOpen}</p>}

      {allDone && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-400/30 bg-emerald-400/10 px-5 py-4">
          <div>
            <p className="font-semibold">{t.clips.allReadyTitle}</p>
            <p className="text-sm text-dim">{t.clips.allReadyText}</p>
          </div>
          <Link
            href="/studio"
            onClick={() => select(null)}
            className="rounded-full border border-edge px-4 py-2 text-sm font-semibold hover:border-dim"
          >
            {t.clips.another}
          </Link>
        </div>
      )}

      <ol className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {clips.map((clip, i) => (
          <ClipCard
            key={clip.id}
            clip={clip}
            number={i + 1}
            exportState={exports[clip.id]}
            canExport={!busy && supported}
            onExport={() => exportAndDownload(clip.id)}
            onCancel={() => cancelExport(clip.id)}
            onEdit={() => {
              select(clip.id);
              router.push("/studio");
            }}
            onRemove={() => removeClip(clip.id)}
          />
        ))}
      </ol>
    </main>
  );
}

function ClipCard({
  clip,
  number,
  exportState: ex,
  canExport,
  onExport,
  onCancel,
  onEdit,
  onRemove,
}: {
  clip: Clip;
  number: number;
  exportState: ExportState | undefined;
  canExport: boolean;
  onExport: () => void;
  onCancel: () => void;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const { w, h } = ASPECT_RATIOS[clip.aspect];
  return (
    <li className="flex flex-col overflow-hidden rounded-2xl bg-panel">
      <div className="grid h-64 place-items-center bg-black/40 p-3">
        <div
          className="relative grid h-full max-w-full place-items-center overflow-hidden rounded-lg bg-panel-2"
          style={{ aspectRatio: `${w} / ${h}` }}
        >
          {ex?.status === "done" ? (
            <video
              src={ex.url}
              controls
              playsInline
              preload="metadata"
              className="absolute inset-0 h-full w-full bg-black"
              aria-label={`Aperçu du clip ${number}`}
            />
          ) : (
            <span className="px-2 text-center text-xs text-dim">
              <span className="block font-display text-lg font-bold text-white">{clip.aspect}</span>
              {formatTime(clip.end - clip.start)}
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-display font-bold">Clip {number}</h2>
          <span className="text-xs tabular-nums text-dim">
            {formatTime(clip.start)} → {formatTime(clip.end)}
          </span>
        </div>

        {ex?.status === "running" && (
          <div>
            <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full bg-accent transition-[width]"
                style={{ width: `${Math.round(ex.progress * 100)}%` }}
              />
            </div>
            <p className="mt-1 text-xs text-dim">Export en cours… {Math.round(ex.progress * 100)} %</p>
          </div>
        )}
        {ex?.status === "done" && (
          <p className="text-xs text-dim">
            {ex.width} × {ex.height} · {(ex.bytes / 1_000_000).toFixed(1)} Mo
            {ex.warnings.map((w) => (
              <span key={w} className="block text-amber-300">
                {w}
              </span>
            ))}
          </p>
        )}
        {ex?.status === "error" && (
          <p role="alert" className="text-xs text-red-300">
            {ex.message}
          </p>
        )}

        <div className="mt-auto flex flex-wrap items-center gap-2">
          {ex?.status === "running" ? (
            <button
              type="button"
              onClick={onCancel}
              className="rounded-full border border-edge px-4 py-2 text-sm font-semibold hover:border-dim"
            >
              Annuler
            </button>
          ) : ex?.status === "done" ? (
            <a
              href={ex.url}
              download={ex.fileName}
              data-testid="download-link"
              data-width={ex.width}
              data-height={ex.height}
              className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-ink hover:bg-white/90"
            >
              Télécharger
            </a>
          ) : (
            <button
              type="button"
              disabled={!canExport}
              onClick={onExport}
              className="rounded-full bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-105 disabled:opacity-50"
            >
              Exporter
            </button>
          )}
          <button
            type="button"
            onClick={onEdit}
            disabled={ex?.status === "running"}
            className="rounded-full px-3 py-2 text-sm font-semibold text-dim hover:text-white disabled:opacity-50"
          >
            {t.clips.edit}
          </button>
          <button
            type="button"
            onClick={onRemove}
            className="ml-auto rounded-full px-3 py-2 text-sm font-semibold text-red-300 hover:bg-red-500/15"
          >
            {t.clips.remove}
          </button>
        </div>
      </div>
    </li>
  );
}

function EmptyState({
  title,
  text,
  href,
  action,
}: {
  title: string;
  text?: string;
  href: string;
  action: string;
}) {
  return (
    <main className="mx-auto max-w-lg px-6 py-20 text-center">
      <h1 className="font-display text-2xl font-bold">{title}</h1>
      {text && <p className="mt-3 text-dim">{text}</p>}
      <Link
        href={href}
        className="mt-8 inline-block rounded-full bg-accent px-6 py-3 font-semibold text-accent-ink hover:brightness-105"
      >
        {action}
      </Link>
    </main>
  );
}

function download(url: string, fileName: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
}
