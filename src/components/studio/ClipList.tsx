"use client";

import { RESOLUTIONS, type Clip, type Resolution } from "@/lib/edit-plan";
import { formatTime } from "@/lib/time";

export type ExportState =
  | { status: "running"; progress: number }
  | { status: "done"; url: string; fileName: string; bytes: number; width: number; height: number; warnings: string[] }
  | { status: "error"; message: string };

interface Props {
  clips: Clip[];
  activeId: string | null;
  exports: Record<string, ExportState>;
  resolution: Resolution;
  busy: boolean;
  onResolution: (r: Resolution) => void;
  onSelect: (id: string) => void;
  onExport: (id: string) => void;
  onExportAll: () => void;
  onCancel: (id: string) => void;
}

/** Liste des extraits et leur export. */
export default function ClipList({
  clips,
  activeId,
  exports,
  resolution,
  busy,
  onResolution,
  onSelect,
  onExport,
  onExportAll,
  onCancel,
}: Props) {
  return (
    <section className="rounded-2xl bg-panel p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-lg font-bold">Extraits ({clips.length})</h2>
        <label className="flex items-center gap-2 text-sm text-dim">
          Qualité
          <select
            value={resolution}
            disabled={busy}
            onChange={(e) => onResolution(e.target.value as Resolution)}
            className="rounded-lg border border-edge bg-panel-2 px-2 py-1 text-white"
          >
            {RESOLUTIONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>
      </div>

      {clips.length === 0 ? (
        <p className="mt-4 text-sm leading-relaxed text-dim">
          Aucun extrait pour l&apos;instant. Réglez le début et la fin à gauche, puis cliquez sur
          « Ajouter à la liste ».
        </p>
      ) : (
        <ol className="mt-4 space-y-2">
          {clips.map((c, i) => {
            const ex = exports[c.id];
            return (
              <li
                key={c.id}
                className={`rounded-xl border p-3 transition ${
                  c.id === activeId ? "border-accent bg-accent/10" : "border-edge bg-panel-2"
                }`}
              >
                <div className="flex items-center gap-3">
                  <button type="button" onClick={() => onSelect(c.id)} className="flex-1 text-left">
                    <span className="font-semibold">Extrait {i + 1}</span>
                    <span className="ml-2 rounded bg-white/10 px-1.5 py-0.5 text-[11px] font-semibold">
                      {c.aspect}
                    </span>
                    <span className="mt-0.5 block text-xs tabular-nums text-dim">
                      {formatTime(c.start)} → {formatTime(c.end)} · {formatTime(c.end - c.start)}
                    </span>
                  </button>
                  {ex?.status === "running" ? (
                    <button
                      type="button"
                      onClick={() => onCancel(c.id)}
                      className="rounded-full px-3 py-1.5 text-xs font-semibold text-dim hover:text-white"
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
                      className="rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-ink"
                    >
                      Télécharger
                    </a>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onExport(c.id)}
                      className="rounded-full bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink disabled:opacity-50"
                    >
                      Exporter
                    </button>
                  )}
                </div>

                {ex?.status === "running" && (
                  <div className="mt-2.5">
                    <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full bg-accent transition-[width]"
                        style={{ width: `${Math.round(ex.progress * 100)}%` }}
                      />
                    </div>
                    <p className="mt-1 text-[11px] text-dim">
                      Export en cours… {Math.round(ex.progress * 100)} % — gardez cet onglet ouvert
                    </p>
                  </div>
                )}
                {ex?.status === "done" && (
                  <p className="mt-1.5 text-[11px] text-dim">
                    {ex.width} × {ex.height} · {(ex.bytes / 1_000_000).toFixed(1)} Mo
                    {ex.warnings.map((w) => (
                      <span key={w} className="block text-amber-300">
                        {w}
                      </span>
                    ))}
                  </p>
                )}
                {ex?.status === "error" && (
                  <p role="alert" className="mt-1.5 text-xs text-red-300">
                    {ex.message}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      )}

      {clips.length > 1 && (
        <button
          type="button"
          disabled={busy}
          onClick={onExportAll}
          className="mt-4 w-full rounded-full bg-white py-2.5 text-sm font-semibold text-ink hover:bg-white/90 disabled:opacity-50"
        >
          Tout exporter ({clips.length})
        </button>
      )}
    </section>
  );
}
