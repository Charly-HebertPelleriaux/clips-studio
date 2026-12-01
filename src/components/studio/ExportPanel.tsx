"use client";

/**
 * Onglet « Exportation » du studio (remplace la liste des extraits et l'ancienne page Exporter) :
 * le clip ouvert s'exporte en un clic, en MP4 1080 × 1920, et se télécharge tout seul.
 * L'export continue si l'on change de page (il vit dans l'état partagé du projet).
 * Avant le bouton (et après l'export) : « Améliorer la qualité » (EnhancePanel), réglage par défaut dans les Préférences. La voix se
 * règle dans l'onglet Son.
 * Une fois exporté : le partage s'ouvre en fenêtre (SharePanel, mode « déjà téléchargé ») — texte de
 * publication par réseau, puis le réseau (menu de partage du téléphone, ou sa page d'envoi sur
 * ordinateur), « Partager autrement », « Exporter à nouveau ». Le bouton « Partager » la rouvre.
 * En bas, discret : « Sous-titres (.srt) », les sous-titres seuls, minutés comme la vidéo montée
 * (lib/srt.ts) ; absent si le clip n'a pas de sous-titres. À côté, « Image de couverture » (JPEG
 * 1080 × 1920 de l'instant le plus expressif, avec l'accroche : lib/video/cover.ts).
 */
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { button } from "@/components/ui/button";
import { IconAlert, IconCheck, IconDownload, IconShare } from "@/components/ui/icons";
import ProgressBar from "@/components/ui/ProgressBar";
import { t } from "@/i18n";
import type { Clip } from "@/lib/edit-plan";
import { SHORTCUTS, withShortcut } from "@/lib/shortcuts";
import { srtStatus } from "@/lib/srt";
import { formatTime } from "@/lib/time";
import { outputDuration } from "@/lib/tighten";
import { checkCapabilities, type Capabilities } from "@/lib/video/capabilities";
import { isExportSupported } from "@/lib/video/export-clip";
import { useProject } from "@/state/project";
import { useIsMac, useShortcuts } from "@/state/useShortcuts";
import SharePanel from "@/components/results/SharePanel";
import { isPublishTexts } from "@/lib/ai/publish";
import type { Moment } from "@/lib/ai/moments";
import { stripEmojis } from "@/lib/emoji";
import { downloadSubtitles, useClipExport, useCoverDownload } from "@/state/useClipExport";
import { usePresence } from "@/state/usePresence";
import EnhancePanel from "./EnhancePanel";
import { MomentDialog } from "./MomentsPanel";

function ExportPanel({ clip, moment }: { clip: Clip; moment?: Moment }) {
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

  // Sous-titres seuls (.srt) : même nom que la vidéo, numéro du clip dans le projet.
  const srt = useMemo(() => srtStatus(clip), [clip]);
  const sourceName = state.source?.file.name ?? "video";
  const clipNumber = Math.max(1, state.clips.findIndex((c) => c.id === clip.id) + 1);

  // Image de couverture : rendue à la demande (une image, une à deux secondes).
  const downloadCover = useCoverDownload();
  const [cover, setCover] = useState<"idle" | "busy" | "error">("idle");
  const makeCover = () => {
    setCover("busy");
    downloadCover(clip, clipNumber).then(
      () => setCover("idle"),
      (e) => {
        console.error(e);
        setCover("error");
      },
    );
  };

  // Fin d'un export lancé ici : le partage s'ouvre en fenêtre.
  const [shareOpen, setShareOpen] = useState(false);
  const presence = usePresence(shareOpen && ex?.status === "done");
  const lastStatus = useRef(ex?.status);
  useEffect(() => {
    if (lastStatus.current === "running" && ex?.status === "done") setShareOpen(true);
    if (ex?.status !== "done") setShareOpen(false);
    lastStatus.current = ex?.status;
  }, [ex?.status]);

  // Ctrl/⌘ + Entrée : même fonction que le bouton, seulement quand il est actif.
  useShortcuts({ exportClip: () => (canExport ? run() : false) });

  return (
    <section className="rounded-card border border-line bg-surface p-4" aria-labelledby="export-title">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="export-title" className="font-display text-lead font-semibold tracking-tight">
          {t.studio.exportTitle}
        </h2>
        <span className="text-caption tabular-nums text-subtle">
          9:16 · 1080 × 1920 · {formatTime(outputDuration(clip), false)}
        </span>
      </div>

      {/* Avant comme après l'export : le changer invalide l'export (state/project.tsx › updateActive). */}
      {!running && (
        <div>
        </div>
      )}

      {running ? (
        <div className="mt-3" aria-live="polite">
          <div className="flex items-center gap-2">
            <ProgressBar className="flex-1" value={ex.progress} />
            <span className="text-caption tabular-nums text-muted">{Math.round(ex.progress * 100)} %</span>
          </div>
          <p className="mt-2 text-ui text-muted">{t.clips.keepTabOpen}</p>
          <button type="button" onClick={() => cancelExport(clip.id)} className={button("secondary", "md", "mt-3 w-full")}>
            {t.results.cancelExport}
          </button>
        </div>
      ) : ex?.status === "done" ? (
        <div className="animate-fade-in">
          <p className="flex items-center gap-2 text-ui text-success">
            <IconCheck className="h-4 w-4" />
            {t.studio.exportedDownloaded((ex.bytes / 1_000_000).toFixed(1).replace(".", t.units.decimal))}
          </p>
          {ex.warnings.map((w) => (
            <p key={w} className="mt-1 text-caption text-warning">
              {w}
            </p>
          ))}
          <button type="button" onClick={() => setShareOpen(true)} aria-haspopup="dialog" className={button("primary", "md", "mt-3 w-full")}>
            <IconShare />
            {t.share.open}
          </button>
          {presence.mounted && (
            <MomentDialog moment={moment} title={t.share.title} leaving={presence.leaving} onClose={() => setShareOpen(false)}>
              <SharePanel
                ex={ex}
                texts={isPublishTexts(moment?.publish) ? moment.publish : null}
                fallback={{ title: (moment && (stripEmojis(moment.hook) || moment.title)) || "" }}
                waiting={false}
                exportDisabled={busy}
                onPrepare={run}
                onCancel={() => cancelExport(clip.id)}
                downloaded
              />
            </MomentDialog>
          )}
        </div>
      ) : (
        <div className="mt-3">
          <EnhancePanel clip={clip} disabled={blocked} />
          {ex?.status === "error" && (
            <p role="alert" className="mb-3 flex items-start gap-2 text-ui text-danger">
              <IconAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {ex.message}
            </p>
          )}
          {caps?.lowMemory && (
            <p className="mb-3 flex items-start gap-2 text-ui text-warning">
              <IconAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {t.studio.lowMemory(caps.memoryGb)}
            </p>
          )}
          <button
            type="button"
            onClick={run}
            disabled={!canExport}
            title={blocked ? t.studio.exportBlocked : withShortcut(t.studio.exportClip, "exportClip", mac)}
            aria-keyshortcuts={SHORTCUTS.exportClip.aria(mac)}
            className={button("primary", "md", "w-full")}
          >
            <IconDownload />
            {ex?.status === "error" ? t.studio.retryExport : t.studio.exportClip}
          </button>
          {busy && <p className="mt-2 text-caption text-muted">{t.studio.otherExporting}</p>}
        </div>
      )}

      <div className="mt-2 flex gap-2">
        {srt !== "none" && (
          <button
            type="button"
            onClick={() => downloadSubtitles(clip, sourceName, clipNumber)}
            disabled={srt === "pending"}
            title={srt === "pending" ? t.studio.srtPending : undefined}
            data-testid="srt-download"
            className={button("ghost", "sm", "flex-1")}
          >
            <IconDownload className="h-4 w-4" />
            {t.studio.srtDownload}
          </button>
        )}
        <button
          type="button"
          onClick={makeCover}
          disabled={cover === "busy"}
          aria-busy={cover === "busy"}
          title={t.studio.coverHint}
          data-testid="cover-download"
          className={button("ghost", "sm", "flex-1")}
        >
          <IconDownload className="h-4 w-4" />
          {t.studio.coverDownload}
        </button>
      </div>
      {cover === "error" && (
        <p role="alert" className="mt-1 text-caption text-danger">
          {t.studio.coverFailed}
        </p>
      )}
    </section>
  );
}

/** Mémorisé : pendant la lecture, le studio se redessine à chaque image ; ce panneau, qui ne dépend pas de la position de lecture, n'est redessiné que si ses données changent. */
export default memo(ExportPanel);
