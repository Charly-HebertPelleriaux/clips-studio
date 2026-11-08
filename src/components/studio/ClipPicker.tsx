"use client";

import Link from "next/link";
import { button } from "@/components/ui/button";
import { IconArrowRight, IconCheck } from "@/components/ui/icons";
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
    <section className="rounded-2xl border border-line bg-surface p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-display text-base font-bold tracking-tight">
          Extraits <span className="font-medium text-subtle">{clips.length}</span>
        </h2>
        {clips.length > 0 && (
          <span className="text-xs tabular-nums text-subtle">{formatTime(total, false)} au total</span>
        )}
      </div>

      {clips.length === 0 ? (
        <p className="mt-2 text-[13px] leading-relaxed text-muted">
          Réglez le début et la fin, puis « Ajouter à la liste ». Ajoutez-en autant que vous voulez.
        </p>
      ) : (
        <ol className="mt-3 space-y-1">
          {clips.map((c, i) => {
            const done = state.exports[c.id]?.status === "done";
            const active = c.id === activeId;
            return (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => onSelect(c.id)}
                  aria-current={active ? "true" : undefined}
                  className={`flex h-10 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm transition-colors ${
                    active ? "bg-raised ring-1 ring-accent/60" : "hover:bg-raised/70"
                  }`}
                >
                  <span
                    className={`grid h-5 min-w-5 place-items-center rounded-md px-1 text-[11px] font-bold tabular-nums ${
                      active ? "bg-accent text-on-accent" : "bg-accent/20 text-accent"
                    }`}
                  >
                    {i + 1}
                  </span>
                  <span className="font-medium text-fg">{c.aspect}</span>
                  <span className="ml-auto text-xs tabular-nums text-subtle">
                    {formatTime(c.start, false)} – {formatTime(c.end, false)}
                  </span>
                  {done && (
                    <span title="Déjà exporté" className="text-success">
                      <IconCheck className="h-3.5 w-3.5" />
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ol>
      )}

      {clips.length > 0 && (
        <Link href="/clips" className={button("inverse", "md", "mt-4 w-full")}>
          {t.studio.goToExport(clips.length)}
          <IconArrowRight />
        </Link>
      )}
    </section>
  );
}
