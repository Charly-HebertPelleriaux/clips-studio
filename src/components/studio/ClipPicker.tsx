"use client";

import Link from "next/link";
import { t } from "@/i18n";
import type { Clip } from "@/lib/edit-plan";
import { formatTime } from "@/lib/time";
import { useProject } from "@/state/project";

/** Liste compacte des extraits dans le studio, et passage à l'export. */
export default function ClipPicker({
  clips,
  activeId,
  onSelect,
}: {
  clips: Clip[];
  activeId: string | null;
  onSelect: (id: string) => void;
}) {
  const { state } = useProject();
  const total = clips.reduce((s, c) => s + (c.end - c.start), 0);

  return (
    <section className="rounded-2xl bg-panel p-5">
      <div className="flex items-baseline justify-between">
        <h2 className="font-display text-lg font-bold">Extraits ({clips.length})</h2>
        {clips.length > 0 && (
          <span className="text-sm tabular-nums text-dim">{formatTime(total, false)} au total</span>
        )}
      </div>

      {clips.length === 0 ? (
        <p className="mt-3 text-sm leading-relaxed text-dim">
          Réglez le début et la fin, puis cliquez sur « Ajouter à la liste ». Vous pourrez en
          ajouter autant que vous voulez.
        </p>
      ) : (
        <ol className="mt-3 space-y-1.5">
          {clips.map((c, i) => {
            const done = state.exports[c.id]?.status === "done";
            return (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => onSelect(c.id)}
                  aria-current={c.id === activeId ? "true" : undefined}
                  className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left text-sm transition ${
                    c.id === activeId
                      ? "border-accent bg-accent/10"
                      : "border-transparent bg-panel-2 hover:border-edge"
                  }`}
                >
                  <span className="font-semibold">Extrait {i + 1}</span>
                  <span className="rounded bg-white/10 px-1.5 py-0.5 text-[11px] font-semibold">
                    {c.aspect}
                  </span>
                  <span className="ml-auto tabular-nums text-dim">
                    {formatTime(c.start, false)} → {formatTime(c.end, false)}
                  </span>
                  {done && (
                    <span title="Déjà exporté" className="text-emerald-400">
                      ✓
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ol>
      )}

      {clips.length > 0 && (
        <Link
          href="/clips"
          className="mt-4 block w-full rounded-full bg-white py-2.5 text-center text-sm font-semibold text-ink hover:bg-white/90"
        >
          {t.studio.goToExport(clips.length)} →
        </Link>
      )}
    </section>
  );
}
