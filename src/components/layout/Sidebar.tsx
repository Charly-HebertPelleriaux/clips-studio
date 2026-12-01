"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { startTransition, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import Logo from "@/components/Logo";
import { iconButton } from "@/components/ui/button";
import { IconAlert, IconChart, IconClock, IconClose, IconPencil, IconPlus, IconSidebar, IconTrash } from "@/components/ui/icons";
import { performanceHref } from "@/lib/performance";
import { groupByRecency, projectTitle, type ProjectRecord } from "@/lib/project-history";
import { formatTime } from "@/lib/time";
import CreditMeter from "@/components/auth/CreditMeter";
import { useAuth } from "@/state/auth";
import { useProject } from "@/state/project";
import { useResume } from "@/state/useResume";
import { t } from "@/i18n";
import AccountMenu from "./AccountMenu";

interface Props {
  /** Ordinateur : barre réductible. Téléphone : tiroir qui se ferme. */
  variant: "desktop" | "mobile";
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  onClose?: () => void;
}

/**
 * Barre latérale : nouveau projet, vidéos importées pendant cette visite, historique des
 * projets (avec un compte), crédits et menu du profil (paramètres, langue, aide, déconnexion). Cliquer sur un projet rouvre directement son montage
 * quand la vidéo est accessible (voir useResume), sinon propose de la resélectionner.
 */
export default function Sidebar({ variant, collapsed = false, onToggleCollapse, onClose }: Props) {
  const router = useRouter();
  const { state, history, historySync, busy, close, setPendingResume, deleteFromHistory, imports, removeImport, open, rename } =
    useProject();
  // Renommage en place : crayon au survol, ou F2 sur un projet sélectionné au clavier.
  const [renaming, setRenaming] = useState<{ kind: "project" | "import"; id: string } | null>(null);
  const isRenaming = (kind: "project" | "import", id: string) => renaming?.kind === kind && renaming.id === id;
  const onItemKey = (kind: "project" | "import", id: string) => (e: ReactKeyboardEvent) => {
    if (e.key === "F2") {
      e.preventDefault();
      setRenaming({ kind, id });
    }
  };
  const renameButton = (kind: "project" | "import", id: string, name: string, position: string) => (
    <button
      type="button"
      aria-label={t.sidebar.renameLabel(name)}
      title={t.sidebar.rename}
      onClick={() => setRenaming({ kind, id })}
      className={iconButton("sm", `absolute ${position} opacity-0 focus:opacity-100 group-hover:opacity-100`)}
    >
      <IconPencil className="h-3.5 w-3.5" />
    </button>
  );
  const { resume, opening } = useResume(onClose);
  // Vidéos importées pendant cette visite et pas encore dans l'historique (anciennement « Vidéos analysées »).
  const session = imports.filter(
    (v) => !(v.status === "ok" && history.some((p) => p.name === v.file.name && p.size === v.file.size)),
  );
  const { status: account, available: accountsAvailable, requireAccount } = useAuth();
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const pathname = usePathname();
  /** Annule la suppression d'un projet ; au clavier, le focus revient sur sa ligne. */
  const cancelRemove = (id: string, byKeyboard: boolean) => {
    setConfirmId(null);
    if (!byKeyboard) return;
    // (la barre existe en double : ordinateur et tiroir du téléphone ; on prend celle qui est visible)
    requestAnimationFrame(() =>
      Array.from(document.querySelectorAll<HTMLElement>(`[data-project="${CSS.escape(id)}"]`))
        .find((el) => el.offsetParent !== null)
        ?.focus({ preventScroll: true }),
    );
  };
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => setNow(new Date()), [history]);
  const groups = useMemo(() => (now ? groupByRecency(history, now) : []), [history, now]);

  const go = (href: string) => {
    router.push(href);
    onClose?.();
  };

  // Même transition que la navigation : la page quittée ne s'affiche pas un instant vide (« Importer une vidéo »).
  const newProject = () =>
    startTransition(() => {
      close();
      setPendingResume(null);
      go("/");
    });

  const openProject = (p: ProjectRecord) => void resume(p);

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
      <nav aria-label={t.sidebar.nav} className="flex h-full flex-col items-center gap-1 py-3">
        {iconAction(t.sidebar.expand, onToggleCollapse, <IconSidebar />)}
        <span className="my-1 h-px w-6 bg-line" aria-hidden="true" />
        {iconAction(t.sidebar.newProject, newProject, <IconPlus />, busy)}
        {iconAction(t.sidebar.history, onToggleCollapse, <IconClock />)}
        {account === "signed-in" && iconAction(t.sidebar.performances, () => go(performanceHref()), <IconChart className="h-5 w-5" />)}
        <div className="mt-auto">
          <AccountMenu compact />
        </div>
      </nav>
    );
  }

  // ---------- Version complète ----------
  return (
    <nav aria-label={t.sidebar.nav} className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between gap-2 pl-4 pr-2.5">
        <Logo small />
        {variant === "desktop"
          ? iconAction(t.sidebar.collapse, onToggleCollapse, <IconSidebar />)
          : iconAction(t.sidebar.closeMenu, onClose, <IconClose />)}
      </div>

      <div className="px-2.5">
        <button
          type="button"
          onClick={newProject}
          disabled={busy}
          className="group flex h-9 w-full items-center gap-2.5 rounded-control px-2.5 text-body font-medium text-fg transition-colors hover:bg-raised disabled:opacity-50"
        >
          <span className="grid h-5 w-5 place-items-center rounded-control border border-line-strong text-muted transition-colors group-hover:border-accent group-hover:bg-accent group-hover:text-on-accent">
            <IconPlus className="h-3.5 w-3.5" />
          </span>
          {t.sidebar.newProject}
        </button>
        {account === "signed-in" && (
          <Link
            href={performanceHref()}
            onClick={onClose}
            aria-current={pathname === "/performances" ? "page" : undefined}
            className={`group mt-px flex h-9 w-full items-center gap-2.5 rounded-control px-2.5 text-body font-medium text-fg transition-colors hover:bg-raised ${
              pathname === "/performances" ? "bg-raised" : ""
            }`}
          >
            <span className="grid h-5 w-5 place-items-center text-muted transition-colors group-hover:text-fg">
              <IconChart className="h-4 w-4" />
            </span>
            {t.sidebar.performances}
          </Link>
        )}
      </div>

      <div className="mt-4 min-h-0 flex-1 overflow-y-auto px-2.5 pb-4">
        {session.length > 0 && (
          <section className="mb-4" aria-labelledby="session-title">
            <h3 id="session-title" className="px-2.5 pb-1 text-caption font-medium text-subtle">
              {t.sidebar.session}
            </h3>
            <ul className="space-y-px">
              {session.map((v) => {
                const active = state.source?.file === v.file;
                const name = v.title ?? v.file.name;
                if (v.status === "ok" && isRenaming("import", v.id)) {
                  return (
                    <li key={v.id}>
                      <RenameInput
                        initial={name}
                        fileName={v.file.name}
                        onDone={(value) => {
                          if (value !== null) rename({ kind: "import", id: v.id }, value);
                          setRenaming(null);
                        }}
                      />
                    </li>
                  );
                }
                return (
                  <li key={v.id} className="group relative">
                    {v.status === "ok" ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (!active) open({ file: v.file, info: v.info });
                          go("/resultats");
                        }}
                        onKeyDown={onItemKey("import", v.id)}
                        disabled={busy && !active}
                        aria-current={active ? "true" : undefined}
                        title={name !== v.file.name ? t.sidebar.fileTitle(v.file.name) : undefined}
                        className={`w-full rounded-control py-1.5 pl-2.5 pr-16 text-left transition-colors disabled:opacity-50 ${
                          active ? "bg-raised" : "hover:bg-raised/60"
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          {active && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />}
                          <span className="block truncate text-body text-fg">{name}</span>
                        </span>
                        <span className="block truncate text-caption tabular-nums text-subtle">
                          {formatTime(v.info.duration, false)} · {v.info.width}×{v.info.height}
                          {!v.info.hasAudio && t.sidebar.noAudio}
                        </span>
                      </button>
                    ) : (
                      <div className="rounded-control py-1.5 pl-2.5 pr-9" title={v.message}>
                        <span className="flex items-center gap-1.5">
                          <IconAlert className="h-3.5 w-3.5 shrink-0 text-danger" />
                          <span className="block truncate text-body text-muted">{v.file.name}</span>
                        </span>
                        <span className="block text-caption leading-snug text-danger">{v.message}</span>
                      </div>
                    )}
                    {v.status === "ok" && renameButton("import", v.id, name, active ? "right-1 top-1.5" : "right-8 top-1.5")}
                    {!active && (
                      <button
                        type="button"
                        aria-label={t.sidebar.removeImport(name)}
                        onClick={() => removeImport(v.id)}
                        className={iconButton(
                          "sm",
                          "absolute right-1 top-1.5 opacity-0 focus:opacity-100 group-hover:opacity-100",
                        )}
                      >
                        <IconClose className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        {account === "signed-out" ? (
          <div className="mx-1 rounded-field border border-dashed border-line px-3 py-3.5">
            <p className="text-ui text-muted">{t.sidebar.keepProjects}</p>
            {accountsAvailable && (
              <div className="mt-2.5 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => requireAccount()}
                  className="h-8 rounded-full bg-fg px-3.5 text-caption font-semibold text-canvas transition-opacity hover:opacity-90"
                >
                  {t.common.signIn}
                </button>
                <Link href="/offres" onClick={onClose} className="text-caption text-muted underline-offset-2 hover:text-fg hover:underline">
                  {t.common.seeOffers}
                </Link>
              </div>
            )}
          </div>
        ) : history.length === 0 && historySync === "loading" ? (
          <p className="px-2.5 text-caption text-subtle">{t.sidebar.loadingProjects}</p>
        ) : history.length === 0 ? (
          account === "signed-in" && session.length === 0 && (
            <div className="mx-1 rounded-field border border-dashed border-line px-3 py-4">
              <p className="text-ui text-subtle">{t.sidebar.noProjects}</p>
            </div>
          )
        ) : (
          groups.map((g) => (
            <section key={g.label} className="mb-4">
              <h3 className="px-2.5 pb-1 text-caption font-medium text-subtle">{g.label}</h3>
              <ul className="space-y-px">
                {g.items.map((p) => {
                  const active = state.source !== null && state.projectId === p.id;
                  const asking = confirmId === p.id;
                  const name = projectTitle(p);
                  if (isRenaming("project", p.id)) {
                    return (
                      <li key={p.id}>
                        <RenameInput
                          initial={name}
                          fileName={p.name}
                          onDone={(value) => {
                            if (value !== null) rename({ kind: "project", id: p.id }, value);
                            setRenaming(null);
                          }}
                        />
                      </li>
                    );
                  }
                  return (
                    <li key={p.id} className="group relative">
                      <button
                        type="button"
                        data-project={p.id}
                        onClick={() => openProject(p)}
                        onKeyDown={onItemKey("project", p.id)}
                        title={name !== p.name ? t.sidebar.fileTitle(p.name) : undefined}
                        disabled={(busy && !active) || opening !== null}
                        aria-busy={opening === p.id}
                        aria-current={active ? "true" : undefined}
                        className={`w-full rounded-control py-1.5 pl-2.5 text-left transition-colors disabled:opacity-50 ${
                          p.exportedCount > 0 ? "pr-[5.75rem]" : "pr-16"
                        } ${active ? "bg-raised" : "hover:bg-raised/60"}`}
                      >
                        <span className="flex items-center gap-2">
                          {active && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />}
                          <span className="block truncate text-body text-fg">{name}</span>
                        </span>
                        <span className="block truncate text-caption text-subtle">
                          {t.sidebar.clipCount(p.clips.length)} · {formatTime(p.duration, false)}
                          {p.exportedCount > 0 && ` · ${t.sidebar.exportedCount(p.exportedCount)}`}
                          {opening === p.id && t.sidebar.opening}
                        </span>
                      </button>

                      {!asking && renameButton("project", p.id, name, active ? "right-1 top-1/2 -translate-y-1/2" : "right-8 top-1/2 -translate-y-1/2")}
                      {/* Résultats publiés des clips de ce projet (projets avec au moins un export). */}
                      {!asking && p.exportedCount > 0 && (
                        <Link
                          href={performanceHref({ projectId: p.id })}
                          onClick={onClose}
                          aria-label={t.sidebar.performancesOf(name)}
                          title={t.sidebar.performances}
                          className={iconButton(
                            "sm",
                            `absolute top-1/2 -translate-y-1/2 opacity-0 focus:opacity-100 group-hover:opacity-100 ${active ? "right-8" : "right-[3.75rem]"}`,
                          )}
                        >
                          <IconChart className="h-3.5 w-3.5" />
                        </Link>
                      )}
                      {!active && !asking && (
                        <button
                          type="button"
                          aria-label={t.sidebar.removeProject(name)}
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
                        // Confirmation : le focus va sur « Annuler » (Entrée ne supprime pas par
                        // mégarde) ; Échap annule et rend le focus au projet.
                        <div
                          className="absolute inset-y-0 right-0 flex items-center gap-1 rounded-control bg-surface pl-2 pr-1 animate-fade-in"
                          onKeyDown={(e) => {
                            if (e.key !== "Escape") return;
                            e.preventDefault();
                            cancelRemove(p.id, true);
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              deleteFromHistory(p.id);
                              setConfirmId(null);
                            }}
                            className="h-7 rounded-control bg-danger/15 px-2 text-caption font-semibold text-danger hover:bg-danger/25"
                          >
                            {t.sidebar.remove}
                          </button>
                          <button
                            type="button"
                            autoFocus
                            onClick={(e) => cancelRemove(p.id, e.detail === 0)}
                            className="h-7 rounded-control px-2 text-caption text-muted hover:text-fg"
                          >
                            {t.common.cancel}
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

      {account === "signed-in" && <CreditMeter onNavigate={onClose} />}
      <AccountMenu onNavigate={onClose} />
    </nav>
  );
}

/**
 * Champ de renommage, à la place de la ligne : Entrée ou clic ailleurs = enregistrer,
 * Échap = annuler, champ vide = revenir au nom du fichier.
 */
function RenameInput({
  initial,
  fileName,
  onDone,
}: {
  initial: string;
  fileName: string;
  onDone: (value: string | null) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const finished = useRef(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    // Comme l'explorateur de fichiers : nom sélectionné, sans l'extension.
    const dot = initial === fileName ? initial.lastIndexOf(".") : -1;
    el.setSelectionRange(0, dot > 0 ? dot : initial.length);
  }, [initial, fileName]);
  const finish = (value: string | null) => {
    if (finished.current) return;
    finished.current = true;
    onDone(value);
  };
  return (
    <input
      ref={ref}
      defaultValue={initial}
      maxLength={120}
      aria-label={t.sidebar.renameInput}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          finish(e.currentTarget.value);
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          finish(null);
        }
      }}
      onBlur={(e) => finish(e.currentTarget.value)}
      className="my-px block h-11 w-full rounded-control border border-accent bg-canvas px-2.5 text-body text-fg outline-none"
    />
  );
}
