"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import Logo from "@/components/Logo";
import { iconButton } from "@/components/ui/button";
import { IconClock, IconClose, IconPlus, IconSidebar, IconTrash } from "@/components/ui/icons";
import { groupByRecency, type ProjectRecord } from "@/lib/project-history";
import { formatTime } from "@/lib/time";
import { useAuth } from "@/state/auth";
import { useProject } from "@/state/project";

interface Props {
  /** Ordinateur : barre réductible. Téléphone : tiroir qui se ferme. */
  variant: "desktop" | "mobile";
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  onClose?: () => void;
}

/**
 * Barre latérale : nouveau projet, historique des projets (avec un compte) et compte.
 * Cliquer sur un projet le rouvre (il faut resélectionner la vidéo, jamais stockée).
 */
export default function Sidebar({ variant, collapsed = false, onToggleCollapse, onClose }: Props) {
  const router = useRouter();
  const { state, history, historySync, busy, close, setPendingResume, deleteFromHistory } = useProject();
  const { status: account, user, available: accountsAvailable, requireAccount, signOut } = useAuth();
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => setNow(new Date()), [history]);
  const groups = useMemo(() => (now ? groupByRecency(history, now) : []), [history, now]);

  const go = (href: string) => {
    router.push(href);
    onClose?.();
  };

  const newProject = () => {
    close();
    setPendingResume(null);
    go("/");
  };

  const openProject = (p: ProjectRecord) => {
    if (state.source && state.projectId === p.id) return go("/studio");
    setPendingResume(p.id);
    go("/");
  };

  const iconAction = (label: string, onClick: (() => void) | undefined, icon: ReactNode, disabled = false) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={iconButton()}
    >
      {icon}
    </button>
  );

  // ---------- Version réduite : une colonne d'icônes ----------
  if (variant === "desktop" && collapsed) {
    return (
      <nav aria-label="Projets" className="flex h-full flex-col items-center gap-1 py-3">
        {iconAction("Ouvrir la barre latérale", onToggleCollapse, <IconSidebar />)}
        <span className="my-1 h-px w-6 bg-line" aria-hidden="true" />
        {iconAction("Nouveau projet", newProject, <IconPlus />, busy)}
        {iconAction("Historique", onToggleCollapse, <IconClock />)}
      </nav>
    );
  }

  // ---------- Version complète ----------
  return (
    <nav aria-label="Projets" className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between gap-2 pl-4 pr-2.5">
        <Logo small />
        {variant === "desktop"
          ? iconAction("Réduire la barre latérale", onToggleCollapse, <IconSidebar />)
          : iconAction("Fermer le menu", onClose, <IconClose />)}
      </div>

      <div className="px-2.5">
        <button
          type="button"
          onClick={newProject}
          disabled={busy}
          className="group flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium text-fg transition-colors hover:bg-raised disabled:opacity-50"
        >
          <span className="grid h-5 w-5 place-items-center rounded-md border border-line-strong text-muted transition-colors group-hover:border-accent group-hover:bg-accent group-hover:text-on-accent">
            <IconPlus className="h-3.5 w-3.5" />
          </span>
          Nouveau projet
        </button>
      </div>

      <div className="mt-4 min-h-0 flex-1 overflow-y-auto px-2.5 pb-4">
        {account === "signed-out" ? (
          <div className="mx-1 rounded-xl border border-dashed border-line px-3 py-4">
            <p className="text-[13px] font-medium text-fg">Gardez vos projets</p>
            <p className="mt-1 text-xs leading-relaxed text-subtle">
              Connectez-vous (gratuit) pour retrouver ici vos projets, utiliser l&apos;IA et exporter sans limite.
            </p>
            {accountsAvailable && (
              <button
                type="button"
                onClick={() => requireAccount()}
                className="mt-3 h-8 rounded-full bg-fg px-3.5 text-xs font-semibold text-canvas transition-opacity hover:opacity-90"
              >
                Se connecter
              </button>
            )}
          </div>
        ) : history.length === 0 && historySync === "loading" ? (
          <p className="px-2.5 text-xs text-subtle">Chargement de vos projets…</p>
        ) : history.length === 0 ? (
          account === "signed-in" && (
            <div className="mx-1 rounded-xl border border-dashed border-line px-3 py-4">
              <p className="text-[13px] font-medium text-fg">Aucun projet pour l&apos;instant</p>
              <p className="mt-1 text-xs leading-relaxed text-subtle">
                Vos projets apparaîtront ici dès votre premier extrait.
              </p>
            </div>
          )
        ) : (
          groups.map((g) => (
            <section key={g.label} className="mb-4">
              <h3 className="px-2.5 pb-1 text-xs font-medium text-subtle">{g.label}</h3>
              <ul className="space-y-px">
                {g.items.map((p) => {
                  const active = state.source !== null && state.projectId === p.id;
                  const asking = confirmId === p.id;
                  return (
                    <li key={p.id} className="group relative">
                      <button
                        type="button"
                        onClick={() => openProject(p)}
                        disabled={busy && !active}
                        aria-current={active ? "true" : undefined}
                        className={`w-full rounded-lg py-1.5 pl-2.5 pr-9 text-left transition-colors disabled:opacity-50 ${
                          active ? "bg-raised" : "hover:bg-raised/60"
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          {active && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />}
                          <span className="block truncate text-sm text-fg">{p.name}</span>
                        </span>
                        <span className="block truncate text-xs text-subtle">
                          {p.clips.length} extrait{p.clips.length > 1 ? "s" : ""} ·{" "}
                          {formatTime(p.duration, false)}
                          {p.exportedCount > 0 &&
                            ` · ${p.exportedCount} exporté${p.exportedCount > 1 ? "s" : ""}`}
                        </span>
                      </button>

                      {!active && !asking && (
                        <button
                          type="button"
                          aria-label={`Retirer « ${p.name} » de l'historique`}
                          onClick={() => setConfirmId(p.id)}
                          className={iconButton(
                            "sm",
                            "absolute right-1 top-1/2 -translate-y-1/2 opacity-0 focus:opacity-100 group-hover:opacity-100",
                          )}
                        >
                          <IconTrash className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {asking && (
                        <div className="absolute inset-y-0 right-0 flex items-center gap-1 rounded-lg bg-surface pl-2 pr-1 animate-fade-in">
                          <button
                            type="button"
                            onClick={() => {
                              deleteFromHistory(p.id);
                              setConfirmId(null);
                            }}
                            className="h-7 rounded-md bg-danger/15 px-2 text-xs font-semibold text-danger hover:bg-danger/25"
                          >
                            Retirer
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmId(null)}
                            className="h-7 rounded-md px-2 text-xs text-muted hover:text-fg"
                          >
                            Annuler
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        )}
      </div>

      {account === "signed-in" && user ? (
        <div className="flex items-center gap-2.5 border-t border-line px-4 py-3">
          <span
            aria-hidden="true"
            className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-accent text-xs font-bold uppercase text-on-accent"
          >
            {user.email.slice(0, 1) || "?"}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] text-fg" title={user.email}>
              {user.email}
            </span>
            <span className={`block text-[11px] ${historySync === "error" ? "text-warning" : "text-subtle"}`}>
              {historySync === "error"
                ? "Historique non synchronisé (connexion ?)"
                : "Les vidéos ne sont jamais enregistrées."}
            </span>
          </span>
          <button
            type="button"
            onClick={() => void signOut()}
            disabled={busy}
            className="shrink-0 rounded-md px-1.5 py-1 text-[11px] text-muted transition-colors hover:bg-raised hover:text-fg disabled:opacity-50"
          >
            Se déconnecter
          </button>
        </div>
      ) : (
        <p className="border-t border-line px-4 py-3 text-[11px] leading-snug text-subtle">
          Les vidéos ne sont jamais enregistrées.
        </p>
      )}
    </nav>
  );
}
