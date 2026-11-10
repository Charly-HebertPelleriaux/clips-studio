"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import Logo from "@/components/Logo";
import { IconFilm } from "@/components/ui/icons";
import { APP_STEPS } from "@/config/navigation";
import { t } from "@/i18n";
import { stepLock } from "@/lib/journey";
import { formatTime } from "@/lib/time";
import { useAuth } from "@/state/auth";
import { useProject } from "@/state/project";
import { AutoMontage } from "@/state/useAutoMontage";
import BrowserNotice from "./BrowserNotice";
import SidebarFrame, { MenuButton } from "./SidebarFrame";

/**
 * Cadre des pages de travail (Clips détectés, Monter, Exporter) :
 * barre latérale + en-tête avec les étapes du parcours.
 */
export default function AppShell({ children }: { children: ReactNode }) {
  return (
    <SidebarFrame
      header={
        <>
          <WorkHeader />
          <BrowserNotice />
        </>
      }
    >
      {/* Montage automatique de chaque extrait, sur toutes les pages de travail. */}
      <AutoMontage />
      {/* Changement d'étape : la nouvelle page apparaît en fondu court (l'en-tête, lui, ne bouge pas). */}
      <PageTransition>{children}</PageTransition>
    </SidebarFrame>
  );
}

function PageTransition({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <div key={pathname} className="flex min-w-0 flex-1 flex-col animate-page-in">
      {children}
    </div>
  );
}

function WorkHeader() {
  const pathname = usePathname();
  const { state, busy, currentTitle } = useProject();
  const { status: account, requireAccount } = useAuth();
  const { source, clips } = state;

  return (
    <header className="sticky top-0 z-20 border-b border-line bg-canvas/85 backdrop-blur-md">
      <div className="flex h-14 items-center gap-3 px-3 sm:px-5">
        <MenuButton />
        {/* Sur téléphone, le logo est dans le menu : on laisse la place aux étapes. */}
        <div className="hidden sm:block lg:hidden">
          <Logo small />
        </div>

        <nav aria-label="Étapes" className="sm:ml-1 lg:ml-0">
          <ol className="flex items-center gap-1">
            {APP_STEPS.map((step, i) => {
              const current = pathname.startsWith(step.href);
              const lock = stepLock(step.key, { hasVideo: Boolean(source), clipCount: clips.length, status: account });
              const label = (
                <>
                  <span
                    className={`grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 text-[11px] font-bold tabular-nums transition-colors ${
                      current ? "bg-accent text-on-accent" : "bg-raised text-muted"
                    }`}
                  >
                    {i + 1}
                  </span>
                  <span>{step.label}</span>
                  {step.key === "export" && clips.length > 0 && (
                    <span className="rounded-full bg-raised px-1.5 text-[11px] tabular-nums text-muted">
                      {clips.length}
                    </span>
                  )}
                </>
              );
              const base = "flex h-8 items-center gap-1.5 rounded-full px-2 text-sm font-semibold transition-colors sm:gap-2 sm:px-2.5";
              return (
                <li key={step.key} className="flex items-center gap-1">
                  {i > 0 && <span aria-hidden="true" className="h-px w-3 bg-line-strong sm:w-5" />}
                  {lock?.signIn ? (
                    // Réservé aux comptes : le clic ouvre la fenêtre de connexion.
                    <button
                      type="button"
                      title={lock.reason}
                      onClick={() => requireAccount(lock.reason)}
                      className={`${base} text-subtle hover:text-fg`}
                    >
                      {label}
                    </button>
                  ) : lock ? (
                    <span title={lock.reason} aria-disabled="true" className={`${base} cursor-not-allowed text-subtle/70`}>
                      {label}
                    </span>
                  ) : (
                    <Link
                      href={step.href}
                      aria-current={current ? "step" : undefined}
                      className={`${base} ${current ? "bg-raised text-fg" : "text-muted hover:text-fg"}`}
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
            <span className="flex items-center gap-1.5 rounded-full bg-accent/12 px-2.5 py-1 text-xs font-semibold text-accent">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />
              {t.header.exportingBadge}
            </span>
          )}
          {source && (
            <p className="hidden min-w-0 items-center gap-2 text-sm text-muted xl:flex">
              <IconFilm className="h-4 w-4 shrink-0 text-subtle" />
              <span className="truncate text-fg" title={source.file.name}>
                {currentTitle ?? source.file.name}
              </span>
              <span className="tabular-nums text-subtle">{formatTime(source.info.duration, false)}</span>
            </p>
          )}
        </div>
      </div>
    </header>
  );
}
