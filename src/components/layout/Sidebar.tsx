"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import Logo from "@/components/Logo";
import { iconButton } from "@/components/ui/button";
import { IconAlert, IconClock, IconClose, IconPencil, IconPlus, IconSidebar, IconTrash } from "@/components/ui/icons";
import { groupByRecency, projectTitle, type ProjectRecord } from "@/lib/project-history";
import { formatTime } from "@/lib/time";
import CreditMeter from "@/components/auth/CreditMeter";
import { useAuth } from "@/state/auth";
import { useProject } from "@/state/project";
import { useResume } from "@/state/useResume";

interface Props {
  /** Ordinateur : barre réductible. Téléphone : tiroir qui se ferme. */
  variant: "desktop" | "mobile";
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  onClose?: () => void;
}

/**
 * Barre latérale : nouveau projet, vidéos importées pendant cette visite, historique des
 * projets (avec un compte) et compte. Cliquer sur un projet rouvre directement son montage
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
      aria-label={`Renommer « ${name} »`}
      title="Renommer (F2)"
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
        {session.length > 0 && (
          <section className="mb-4" aria-labelledby="session-title">
            <h3 id="session-title" className="px-2.5 pb-1 text-xs font-medium text-subtle">
              Importées pendant cette visite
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
                          go("/studio");
                        }}
                        onKeyDown={onItemKey("import", v.id)}
                        disabled={busy && !active}
                        aria-current={active ? "true" : undefined}
                        title={name !== v.file.name ? `Fichier : ${v.file.name}` : undefined}
                        className={`w-full rounded-lg py-1.5 pl-2.5 pr-16 text-left transition-colors disabled:opacity-50 ${
                          active ? "bg-raised" : "hover:bg-raised/60"
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          {active && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />}
                          <span className="block truncate text-sm text-fg">{name}</span>
                        </span>
                        <span className="block truncate text-xs tabular-nums text-subtle">
                          {formatTime(v.info.duration, false)} · {v.info.width}×{v.info.height}
                          {!v.info.hasAudio && " · sans son"}
                        </span>
                      </button>
                    ) : (
                      <div className="rounded-lg py-1.5 pl-2.5 pr-9" title={v.message}>
                        <span className="flex items-center gap-1.5">
                          <IconAlert className="h-3.5 w-3.5 shrink-0 text-danger" />
                          <span className="block truncate text-sm text-muted">{v.file.name}</span>
                        </span>
                        <span className="block text-xs leading-snug text-danger">{v.message}</span>
                      </div>
                    )}
                    {v.status === "ok" && renameButton("import", v.id, name, active ? "right-1 top-1.5" : "right-8 top-1.5")}
                    {!active && (
                      <button
                        type="button"
                        aria-label={`Retirer « ${name} » de la liste`}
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
          <div className="mx-1 rounded-xl border border-dashed border-line px-3 py-4">
            <p className="text-[13px] font-medium text-fg">Gardez vos projets</p>
            <p className="mt-1 text-xs leading-relaxed text-subtle">
              Connectez-vous (gratuit) pour retrouver ici vos projets, utiliser l&apos;IA et exporter sans limite.
            </p>
            {accountsAvailable && (
              <div className="mt-3 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => requireAccount()}
                  className="h-8 rounded-full bg-fg px-3.5 text-xs font-semibold text-canvas transition-opacity hover:opacity-90"
                >
                  Se connecter
                </button>
                <Link href="/offres" onClick={onClose} className="text-xs text-muted underline-offset-2 hover:text-fg hover:underline">
                  Voir les offres
                </Link>
              </div>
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
                        onClick={() => openProject(p)}
                        onKeyDown={onItemKey("project", p.id)}
                        title={name !== p.name ? `Fichier : ${p.name}` : undefined}
                        disabled={(busy && !active) || opening !== null}
                        aria-busy={opening === p.id}
                        aria-current={active ? "true" : undefined}
                        className={`w-full rounded-lg py-1.5 pl-2.5 pr-16 text-left transition-colors disabled:opacity-50 ${
                          active ? "bg-raised" : "hover:bg-raised/60"
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          {active && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />}
                          <span className="block truncate text-sm text-fg">{name}</span>
                        </span>
                        <span className="block truncate text-xs text-subtle">
                          {p.clips.length} extrait{p.clips.length > 1 ? "s" : ""} ·{" "}
                          {formatTime(p.duration, false)}
                          {p.exportedCount > 0 &&
                            ` · ${p.exportedCount} exporté${p.exportedCount > 1 ? "s" : ""}`}
                          {opening === p.id && " · ouverture…"}
                        </span>
                      </button>

                      {!asking && renameButton("project", p.id, name, active ? "right-1 top-1/2 -translate-y-1/2" : "right-8 top-1/2 -translate-y-1/2")}
                      {!active && !asking && (
                        <button
                          type="button"
                          aria-label={`Retirer « ${name} » de l'historique`}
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

      {account === "signed-in" && <CreditMeter onNavigate={onClose} />}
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
      aria-label="Nouveau nom du projet"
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
      className="my-px block h-11 w-full rounded-lg border border-accent bg-canvas px-2.5 text-sm text-fg outline-none"
    />
  );
}
