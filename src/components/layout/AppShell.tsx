"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import Logo from "@/components/Logo";
import { APP_STEPS, type StepKey } from "@/config/navigation";
import { t } from "@/i18n";
import { formatTime } from "@/lib/time";
import { useProject } from "@/state/project";

/**
 * Cadre des pages de travail : en-tête avec les étapes du parcours
 * (Importer → Monter → Exporter) et la vidéo ouverte.
 */
export default function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { state, busy, close } = useProject();
  const { source, clips } = state;

  const lockReason = (key: StepKey): string | null => {
    if (key === "import") return null;
    if (!source) return t.steps.lockedNoVideo;
    if (key === "export" && clips.length === 0) return t.steps.lockedNoClip;
    return null;
  };

  return (
    <div className="min-h-screen bg-studio text-white">
      <header className="sticky top-0 z-20 border-b border-edge bg-studio/95 backdrop-blur">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-5">
          <Logo small tone="dark" />

          <nav aria-label="Étapes" className="order-3 w-full sm:order-none sm:w-auto">
            <ol className="flex items-center gap-1">
              {APP_STEPS.map((step, i) => {
                const current = pathname.startsWith(step.href);
                const locked = lockReason(step.key);
                const label = (
                  <>
                    <span
                      className={`grid h-5 w-5 place-items-center rounded-full text-[11px] font-bold ${
                        current ? "bg-accent text-accent-ink" : "bg-panel-2 text-dim"
                      }`}
                    >
                      {i + 1}
                    </span>
                    {step.label}
                    {step.key === "export" && clips.length > 0 && (
                      <span className="rounded-full bg-white/10 px-1.5 text-[11px] tabular-nums">
                        {clips.length}
                      </span>
                    )}
                  </>
                );
                const base =
                  "flex items-center gap-1.5 rounded-full px-2 py-1.5 text-sm font-semibold transition sm:gap-2 sm:px-3";
                return (
                  <li key={step.key} className="flex items-center gap-1">
                    {i > 0 && (
                      <span aria-hidden="true" className="hidden text-edge sm:inline">
                        ›
                      </span>
                    )}
                    {locked ? (
                      <span title={locked} aria-disabled="true" className={`${base} cursor-not-allowed text-dim/50`}>
                        {label}
                      </span>
                    ) : (
                      <Link
                        href={step.href}
                        aria-current={current ? "step" : undefined}
                        className={`${base} ${current ? "bg-white/10 text-white" : "text-dim hover:text-white"}`}
                      >
                        {label}
                      </Link>
                    )}
                  </li>
                );
              })}
            </ol>
          </nav>

          <div className="ml-auto flex min-w-0 items-center gap-3">
            {busy && (
              <span className="flex items-center gap-1.5 rounded-full bg-accent/15 px-2.5 py-1 text-xs font-semibold text-accent">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />
                {t.header.exportingBadge}
              </span>
            )}
            {source && (
              <>
                <p className="hidden min-w-0 truncate text-sm text-dim xl:block">
                  <span className="text-white">{source.file.name}</span> ·{" "}
                  {formatTime(source.info.duration, false)}
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    close();
                    router.push("/nouveau");
                  }}
                  className="shrink-0 rounded-full border border-edge px-3 py-1.5 text-xs font-semibold hover:border-dim disabled:opacity-50"
                >
                  {t.header.changeVideo}
                </button>
              </>
            )}
          </div>
        </div>
      </header>
      {children}
    </div>
  );
}
