"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { button } from "@/components/ui/button";
import EmptyState from "@/components/ui/EmptyState";
import { IconAlert, IconCheck, IconDownload, IconFilm, IconScissors } from "@/components/ui/icons";
import Segmented from "@/components/ui/Segmented";
import { t } from "@/i18n";
import { ASPECT_RATIOS, RESOLUTIONS, type Clip, type Resolution } from "@/lib/edit-plan";
import { formatTime } from "@/lib/time";
import { checkCapabilities, type Capabilities } from "@/lib/video/capabilities";
import { isExportSupported } from "@/lib/video/export-clip";
import { anonymousExportsLeft } from "@/lib/anonymous-usage";
import { SHORTCUTS, withShortcut } from "@/lib/shortcuts";
import { useAuth } from "@/state/auth";
import { useIsMac, useShortcuts } from "@/state/useShortcuts";
import { useProject, type ExportState } from "@/state/project";

/**
 * Étape « Exporter » : vérifier, exporter et télécharger les clips.
 * Les exports continuent si l'on change de page (ils vivent dans l'état partagé).
 */
export default function ClipsBoard() {
  const router = useRouter();
  const { state, busy, exportOne, exportAll, cancelExport, removeClip, select, setResolution } =
    useProject();
  const { source, clips, exports, resolution } = state;
  const supported = typeof window === "undefined" || isExportSupported();

  // Garde-fous : ce que le navigateur sait encoder, mémoire de l'appareil.
  const [caps, setCaps] = useState<Capabilities | null>(null);
  useEffect(() => {
    checkCapabilities().then(setCaps).catch(() => setCaps(null));
  }, []);
  // Sans compte : un seul export (compteur gardé dans ce navigateur).
  const { status: account, requireAccount } = useAuth();
  const [freeLeft, setFreeLeft] = useState<number | null>(null);
  const doneSoFar = Object.values(state.exports).filter((e) => e.status === "done").length;
  useEffect(() => setFreeLeft(anonymousExportsLeft()), [doneSoFar]);
  const no1080 = caps !== null && caps.h264720 && !caps.h2641080;
  // Export impossible dans ce navigateur (le bandeau du haut l'explique) : boutons désactivés.
  const exportBlocked = !supported || (caps !== null && !caps.h264720);
  useEffect(() => {
    if (no1080 && resolution === "1080p" && !busy) setResolution("720p");
  }, [no1080, resolution, busy, setResolution]);

  // Ctrl/⌘ + Entrée : « Exporter les clips », seulement quand ce bouton est affiché et actif.
  const mac = useIsMac();
  const remaining = clips.filter((c) => exports[c.id]?.status !== "done").length;
  const canExportAll = Boolean(source) && remaining > 0 && !busy && !exportBlocked;
  useShortcuts({ exportAll: () => (canExportAll ? void exportAll() : false) });

  if (!source) {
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
  if (clips.length === 0) {
    return (
      <EmptyState
        icon={<IconScissors className="h-5 w-5" />}
        title={t.clips.empty}
        href="/studio"
        action={t.clips.emptyAction}
      />
    );
  }

  const total = clips.reduce((s, c) => s + (c.end - c.start), 0);
  const doneCount = clips.filter((c) => exports[c.id]?.status === "done").length;
  const allDone = doneCount === clips.length;

  const exportAndDownload = async (id: string) => {
    const r = await exportOne(id);
    if (r?.status === "done") download(r.url, r.fileName);
  };

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">{t.clips.title}</h1>
          <p className="mt-1 text-sm tabular-nums text-muted">
            {clips.length} clip{clips.length > 1 ? "s" : ""} · {formatTime(total, false)} au total ·{" "}
            {doneCount} prêt{doneCount > 1 ? "s" : ""} à télécharger
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="w-40">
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
              disabled={busy || exportBlocked}
              onClick={exportAll}
              title={withShortcut("Tout exporter", "exportAll", mac)}
              aria-keyshortcuts={SHORTCUTS.exportAll.aria(mac)}
              className={button("primary")}
            >
              <IconDownload />
              {t.clips.exportAll(clips.length - doneCount)}
            </button>
          )}
        </div>
      </div>

      {account === "signed-out" && freeLeft !== null && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3">
          <p className="text-[13px] text-muted">
            {freeLeft > 0
              ? "Sans compte, vous pouvez exporter 1 clip. Connectez-vous (gratuit) pour exporter sans limite et garder vos projets."
              : "Vous avez utilisé votre export sans compte. Connectez-vous (gratuit) pour exporter vos autres clips."}
          </p>
          <button type="button" onClick={() => requireAccount()} className={button("secondary", "sm")}>
            Se connecter
          </button>
        </div>
      )}
      {no1080 && (
        <p className="mt-4 flex items-start gap-2 text-[13px] text-warning">
          <IconAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Ce navigateur ne sait pas encoder en 1080p : les clips sont exportés en 720p.
        </p>
      )}
      {caps?.lowMemory && (
        <p className="mt-4 flex items-start gap-2 text-[13px] text-warning">
          <IconAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Appareil avec peu de mémoire ({caps.memoryGb} Go) : préférez le 720p et exportez un clip à la fois.
        </p>
      )}
      {busy && <p className="mt-4 text-[13px] text-muted">{t.clips.keepTabOpen}</p>}

      {allDone && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-success/25 bg-success/[0.07] px-4 py-3.5 animate-fade-in">
          <div className="flex items-center gap-3">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-success/15 text-success">
              <IconCheck />
            </span>
            <div>
              <p className="text-sm font-semibold text-fg">{t.clips.allReadyTitle}</p>
              <p className="text-[13px] text-muted">{t.clips.allReadyText}</p>
            </div>
          </div>
          <Link href="/studio" onClick={() => select(null)} className={button("secondary", "sm")}>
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
            canExport={!busy && !exportBlocked}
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
  const status =
    ex?.status === "done"
      ? { label: "Prêt", cls: "bg-success/15 text-success" }
      : ex?.status === "running"
        ? { label: "Export…", cls: "bg-accent/15 text-accent" }
        : ex?.status === "error"
          ? { label: "Échec", cls: "bg-danger/15 text-danger" }
          : null;

  return (
    <li className="flex flex-col overflow-hidden rounded-2xl border border-line bg-surface">
      <div className="relative grid h-64 place-items-center border-b border-line bg-canvas/70 p-4">
        {status && (
          <span className={`absolute left-3 top-3 z-10 rounded-full px-2 py-0.5 text-[11px] font-semibold backdrop-blur ${status.cls}`}>
            {status.label}
          </span>
        )}
        <div
          className="relative grid h-full max-w-full place-items-center overflow-hidden rounded-lg border border-line bg-raised/60"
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
            <span className="px-2 text-center text-xs tabular-nums text-subtle">
              <span className="block font-display text-base font-bold text-fg">{clip.aspect}</span>
              {formatTime(clip.end - clip.start)}
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-display font-bold tracking-tight">Clip {number}</h2>
          <span className="text-xs tabular-nums text-subtle">
            {formatTime(clip.start)} – {formatTime(clip.end)}
          </span>
        </div>

        {ex?.status === "running" && (
          <div>
            <div className="h-1 overflow-hidden rounded-full bg-raised">
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-300"
                style={{ width: `${Math.round(ex.progress * 100)}%` }}
              />
            </div>
            <p className="mt-1.5 text-xs tabular-nums text-muted">Export en cours… {Math.round(ex.progress * 100)} %</p>
          </div>
        )}
        {ex?.status === "done" && (
          <p className="text-xs tabular-nums text-subtle">
            {ex.width} × {ex.height} · {(ex.bytes / 1_000_000).toFixed(1)} Mo
            {ex.warnings.map((w) => (
              <span key={w} className="block text-warning">
                {w}
              </span>
            ))}
          </p>
        )}
        {ex?.status === "error" && (
          <p role="alert" className="text-xs text-danger">
            {ex.message}
          </p>
        )}

        <div className="mt-auto flex flex-wrap items-center gap-1.5">
          {ex?.status === "running" ? (
            <button type="button" onClick={onCancel} className={button("secondary", "sm")}>
              Annuler
            </button>
          ) : ex?.status === "done" ? (
            <a
              href={ex.url}
              download={ex.fileName}
              data-testid="download-link"
              data-width={ex.width}
              data-height={ex.height}
              className={button("inverse", "sm")}
            >
              <IconDownload className="h-3.5 w-3.5" />
              Télécharger
            </a>
          ) : (
            <button type="button" disabled={!canExport} onClick={onExport} className={button("primary", "sm")}>
              Exporter
            </button>
          )}
          <button
            type="button"
            onClick={onEdit}
            disabled={ex?.status === "running"}
            className={button("ghost", "sm")}
          >
            {t.clips.edit}
          </button>
          <button type="button" onClick={onRemove} className={button("danger", "sm", "ml-auto")}>
            {t.clips.remove}
          </button>
        </div>
      </div>
    </li>
  );
}

function download(url: string, fileName: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
}
