"use client";

/**
 * Onglet « Exportation » du studio (remplace la liste des extraits et l'ancienne page Exporter) :
 * le clip ouvert s'exporte en un clic, en MP4 1080 × 1920, et se télécharge tout seul.
 * L'export continue si l'on change de page (il vit dans l'état partagé du projet).
 */
import { useEffect, useState } from "react";
import { button } from "@/components/ui/button";
import { IconAlert, IconCheck, IconDownload } from "@/components/ui/icons";
import ProgressBar from "@/components/ui/ProgressBar";
import { t } from "@/i18n";
import type { Clip } from "@/lib/edit-plan";
import { SHORTCUTS, withShortcut } from "@/lib/shortcuts";
import { formatTime } from "@/lib/time";
import { outputDuration } from "@/lib/tighten";
import { checkCapabilities, type Capabilities } from "@/lib/video/capabilities";
import { isExportSupported } from "@/lib/video/export-clip";
import { useProject } from "@/state/project";
import { useIsMac, useShortcuts } from "@/state/useShortcuts";
import { useClipExport } from "@/state/useClipExport";

export default function ExportPanel({ clip }: { clip: Clip }) {
  const { state, busy, cancelExport } = useProject();
  const { exportAndDownload } = useClipExport();
  const ex = state.exports[clip.id];
  const running = ex?.status === "running";
  const mac = useIsMac();

  // Garde-fous : ce que le navigateur sait encoder (1080p), mémoire de l'appareil.
  const supported = typeof window === "undefined" || isExportSupported();
  const [caps, setCaps] = useState<Capabilities | null>(null);
  useEffect(() => {
    checkCapabilities().then(setCaps).catch(() => setCaps(null));
  }, []);
  const blocked = !supported || (caps !== null && !caps.h2641080);
  // Un seul export à la fois : un autre clip en cours bloque le bouton.
  const canExport = !blocked && !busy && ex?.status !== "done";
  const run = () => void exportAndDownload(clip.id);

  // Ctrl/⌘ + Entrée : même fonction que le bouton, seulement quand il est actif.
  useShortcuts({ exportClip: () => (canExport ? run() : false) });

  const plans = clip.composition?.segments.length ?? 0;

  return (
    <section className="rounded-2xl border border-line bg-surface p-4" aria-labelledby="export-title">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="export-title" className="font-display text-base font-bold tracking-tight">
          Exportation
        </h2>
        <span className="text-xs tabular-nums text-subtle">
          9:16 · 1080 × 1920 · {formatTime(outputDuration(clip), false)}
          {plans > 0 && ` · ${plans} plan${plans > 1 ? "s" : ""}`}
        </span>
      </div>

      {running ? (
        <div className="mt-3" aria-live="polite">
          <div className="flex items-center gap-2">
            <ProgressBar className="flex-1" value={ex.progress} />
            <span className="text-xs tabular-nums text-muted">{Math.round(ex.progress * 100)} %</span>
          </div>
          <p className="mt-2 text-[13px] text-muted">{t.clips.keepTabOpen}</p>
          <button type="button" onClick={() => cancelExport(clip.id)} className={button("secondary", "md", "mt-3 w-full")}>
            Annuler l&apos;export
          </button>
        </div>
      ) : ex?.status === "done" ? (
        <div className="mt-3 animate-fade-in">
          <p className="flex items-center gap-2 text-[13px] text-success">
            <IconCheck className="h-4 w-4" />
            Exporté et téléchargé · {(ex.bytes / 1_000_000).toFixed(1).replace(".", ",")} Mo
          </p>
          {ex.warnings.map((w) => (
            <p key={w} className="mt-1 text-xs text-warning">
              {w}
            </p>
          ))}
          <a
            href={ex.url}
            download={ex.fileName}
            data-testid="download-link"
            data-width={ex.width}
            data-height={ex.height}
            className={button("inverse", "md", "mt-3 w-full")}
          >
            <IconDownload />
            Télécharger à nouveau
          </a>
          <p className="mt-2 text-xs text-subtle">Une modification du clip demandera un nouvel export.</p>
        </div>
      ) : (
        <div className="mt-3">
          {ex?.status === "error" && (
            <p role="alert" className="mb-3 flex items-start gap-2 text-[13px] text-danger">
              <IconAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {ex.message}
            </p>
          )}
          {caps?.lowMemory && (
            <p className="mb-3 flex items-start gap-2 text-[13px] text-warning">
              <IconAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Peu de mémoire ({caps.memoryGb} Go) : fermez les autres onglets pendant l&apos;export.
            </p>
          )}
          <button
            type="button"
            onClick={run}
            disabled={!canExport}
            title={blocked ? "Export impossible dans ce navigateur" : withShortcut("Exporter le clip", "exportClip", mac)}
            aria-keyshortcuts={SHORTCUTS.exportClip.aria(mac)}
            className={button("primary", "md", "w-full")}
          >
            <IconDownload />
            {ex?.status === "error" ? "Réessayer l'export" : "Exporter le clip"}
          </button>
          {busy && <p className="mt-2 text-xs text-muted">Un autre clip est en cours d&apos;export : patientez.</p>}
        </div>
      )}
    </section>
  );
}
