"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type DragEvent, type FormEvent, type ReactNode } from "react";
import { button, iconButton } from "@/components/ui/button";
import {
  IconChevronRight,
  IconClose,
  IconCloud,
  IconFilm,
  IconFolder,
  IconLink,
  IconPlus,
  IconSparkle,
  IconSpinner,
} from "@/components/ui/icons";
import { section, t } from "@/i18n";
import { FOCUS_MAX_LENGTH, setAnalysisFocus } from "@/lib/ai/focus";
import {
  CLOUD_PROVIDERS,
  CloudError,
  isAbort,
  isCloudReady,
  looksLikeMegaLink,
  megaItemFromLink,
  missingSettings,
  pickFromCloud,
  type CloudItem,
  type CloudProviderId,
} from "@/lib/cloud";
import {
  canPickDirectory,
  canPickFiles,
  handlesFromDrop,
  pickVideoFiles,
  pickVideoFolder,
  rememberDroppedHandles,
} from "@/lib/storage/file-handles";
import { collectDroppedFiles, formatBytes, isVideoFile, MAX_FILES, mergeFiles, VIDEO_ACCEPT } from "@/lib/video-files";
import { visualAllowed } from "@/lib/offer";
import { useAuth } from "@/state/auth";
import { usePreferences } from "@/state/preferences";
import { useProject } from "@/state/project";
import { usePresence } from "@/state/usePresence";
import { useShortcuts } from "@/state/useShortcuts";
import { useVideoAnalysis } from "@/state/useVideoAnalysis";

const tx = section("composer");

/** Classes réutilisées (couleurs issues des jetons du thème). */
const c = {
  capsule:
    "border-line-strong bg-surface shadow-[0_1px_0_0_rgb(255_255_255/0.04)_inset,0_24px_60px_-28px_rgb(0_0_0/0.7)]",
  plus: "border-line-strong text-fg hover:border-fg/30 hover:bg-raised",
  main:
    "bg-accent text-on-accent shadow-[0_10px_28px_-12px_var(--color-accent)] hover:bg-accent-hover " +
    "disabled:pointer-events-none disabled:opacity-60 disabled:shadow-none",
  chip: "border-line bg-raised/60",
  chipIcon: "bg-canvas/60 text-muted",
  menu: "border-line-strong bg-surface shadow-[var(--shadow-pop)]",
  menuItem: "hover:bg-raised focus:bg-raised",
  dim: "text-subtle",
  info: "text-muted",
  error: "text-danger",
} as const;

type Notice = { kind: "info" | "error"; text: string };

/** Import depuis un drive en cours : choix (ou connexion) dans le service, puis téléchargement. */
type CloudState =
  | { phase: "open"; service: string }
  | { phase: "download"; service: string; name?: string; index: number; count: number; received: number; total?: number };

/**
 * Drives proposés dans le menu « + ». En développement, ceux qui ne sont pas encore configurés
 * apparaissent aussi (« À configurer ») ; sur le site publié, ils sont masqués.
 */
const SHOW_UNCONFIGURED = process.env.NODE_ENV !== "production";
const MENU_PROVIDERS = CLOUD_PROVIDERS.filter((p) => SHOW_UNCONFIGURED || isCloudReady(p.id));

/** Progression lisible : « 42 % » si la taille est connue, sinon « 120 Mo ». */
function progressText(received: number, total?: number): string {
  return total ? `${Math.min(99, Math.floor((received / total) * 100))} %` : formatBytes(received);
}

/** Délai avant de refermer le sous-menu des drives quand la souris le quitte (trajet en diagonale). */
const DRIVE_CLOSE_MS = 220;

/**
 * Import des vidéos, au centre de l'accueil : une capsule symétrique, « + » (fichiers, dossier,
 * drives) collé au bouton principal. Les drives sont regroupés sous « Depuis un drive », qui
 * ouvre un sous-menu au survol (ou au clic, au doigt, avec Entrée ou →). Sans vidéo, le bouton ouvre le sélecteur de
 * fichiers ; dès qu'une vidéo est ajoutée, il devient « Analyser ». Glisser-déposer sur toute la
 * zone, et coller un fichier ou un lien MEGA (Ctrl+V), restent possibles (sans phrase d'aide).
 * Une fois une vidéo ajoutée, un champ facultatif apparaît sous le bouton : « Que souhaitez-vous
 * retrouver dans cette vidéo ? » (consigne pour l'IA, voir lib/ai/focus.ts). Entrée y lance l'analyse.
 */
export default function Composer() {
  const router = useRouter();
  const pathname = usePathname();
  const { busy } = useProject();
  const { analyze, running, progress } = useVideoAnalysis();

  const [files, setFiles] = useState<File[]>([]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menu = usePresence(menuOpen);
  const [dragOver, setDragOver] = useState(false);
  const [canPickFolder, setCanPickFolder] = useState(false);
  const [cloud, setCloud] = useState<CloudState | null>(null);
  /** Sous-menu « Depuis un drive » ouvert. */
  const [driveOpen, setDriveOpen] = useState(false);
  const driveClose = useRef<number | null>(null);
  const driveButton = useRef<HTMLButtonElement>(null);
  const driveMenu = useRef<HTMLDivElement>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [link, setLink] = useState("");
  /** Consigne facultative pour l'IA (« Que souhaitez-vous retrouver ? »). */
  const [focus, setFocus] = useState("");
  const focusInputId = useId();
  const focusHintId = useId();
  /** Import depuis un drive en cours (pour l'annuler). */
  const cloudAbort = useRef<AbortController | null>(null);
  const linkInput = useRef<HTMLInputElement>(null);

  const filesRef = useRef(files);
  filesRef.current = files;
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const plusButton = useRef<HTMLButtonElement>(null);
  const mainButton = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  /** Analyse en cours de lancement : évite un double départ (Entrée et clic rapprochés). */
  const submitting = useRef(false);

  // « / » n'importe où sur la page : on revient au bouton d'import.
  useShortcuts({
    focusImport: () => {
      const el = mainButton.current;
      if (!el || el.disabled) return false;
      el.focus();
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
    },
  });

  // Capacité du navigateur (connue seulement côté navigateur) : choisir un dossier.
  useEffect(() => {
    const input = document.createElement("input");
    setCanPickFolder("webkitdirectory" in input && !window.matchMedia("(pointer: coarse)").matches);
  }, []);

  // L'attribut « dossier » n'existe pas dans React : on le pose à la main.
  useEffect(() => {
    folderInput.current?.setAttribute("webkitdirectory", "");
  }, [canPickFolder]);

  // Menu « + » : fermeture au clic à côté ou avec Échap, focus sur le premier choix.
  useEffect(() => {
    if (!menuOpen) return;
    /** Choix du menu (ou du sous-menu) qui contient le focus. */
    const items = (within?: Element | null) => {
      const menuEl = within?.closest('[role="menu"]') ?? menuRef.current?.querySelector('[role="menu"]');
      return Array.from(menuEl?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []).filter(
        (el) => el.closest('[role="menu"]') === menuEl,
      );
    };
    items()[0]?.focus();
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === "Escape") {
        // Géré ici : Échap ne ferme que ce menu (pas le tiroir ni une autre couche).
        e.preventDefault();
        setMenuOpen(false);
        plusButton.current?.focus();
      }
      // Tab sort du menu : il se ferme (comme le menu du profil), au lieu de rester ouvert derrière.
      if (e.key === "Tab") setMenuOpen(false);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const list = items(document.activeElement);
        const i = list.indexOf(document.activeElement as HTMLElement);
        const next = e.key === "ArrowDown" ? (i + 1) % list.length : (i - 1 + list.length) % list.length;
        list[next]?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  // Menu refermé : le sous-menu aussi.
  useEffect(() => {
    if (menuOpen) return;
    setDriveOpen(false);
    if (driveClose.current) window.clearTimeout(driveClose.current);
  }, [menuOpen]);

  // ---------- Fichiers ----------

  const addFiles = (incoming: File[], fromFolder = false) => {
    if (incoming.length === 0) return;
    const r = mergeFiles(filesRef.current, incoming);
    filesRef.current = r.files;
    setFiles(r.files);
    const msgs: string[] = [];
    if (fromFolder && !incoming.some(isVideoFile)) msgs.push(tx.noVideoInFolder);
    else {
      if (r.duplicates) msgs.push(tx.duplicateFiles(r.duplicates));
      if (r.notVideo) msgs.push(tx.notVideo(r.notVideo));
      if (r.overflow) msgs.push(tx.overflow(MAX_FILES));
    }
    setNotice(msgs.length ? { kind: "info", text: msgs.join(" ") } : null);
    // Le bouton principal devient « Analyser » : on y place le focus (Entrée lance l'analyse).
    if (r.files.length > 0 && !window.matchMedia("(pointer: coarse)").matches) {
      requestAnimationFrame(() => mainButton.current?.focus({ preventScroll: true }));
    }
  };

  const fileList = useRef<HTMLUListElement>(null);
  const removeFile = (file: File, byKeyboard = false) => {
    const index = filesRef.current.indexOf(file);
    const next = filesRef.current.filter((f) => f !== file);
    filesRef.current = next;
    setFiles(next);
    if (next.length === 0) {
      setNotice(null);
      setFocus("");
    }
    // Au clavier, le bouton activé disparaît : le focus passe au « × » suivant (ou au précédent),
    // sinon au bouton principal, au lieu de retomber sur la page. (À la souris, on ne déplace
    // rien : Espace ou Entrée ne doivent pas lancer une action que l'on n'a pas visée.)
    if (!byKeyboard) return;
    requestAnimationFrame(() => {
      const buttons = fileList.current?.querySelectorAll<HTMLButtonElement>("button[data-remove]") ?? [];
      const target = buttons[Math.min(index, buttons.length - 1)] ?? mainButton.current;
      target?.focus({ preventScroll: true });
    });
  };

  // ---------- Drives (Google Drive, Dropbox, MEGA) ----------

  const startCloud = (state: CloudState) => {
    cloudAbort.current?.abort();
    const ctrl = new AbortController();
    cloudAbort.current = ctrl;
    setNotice(null);
    setCloud(state);
    return ctrl;
  };

  const endCloud = (ctrl: AbortController) => {
    if (cloudAbort.current !== ctrl) return;
    cloudAbort.current = null;
    setCloud(null);
    // Le bouton principal redevient utilisable : il devient « Analyser » s'il y a des vidéos.
    if (filesRef.current.length > 0 && !window.matchMedia("(pointer: coarse)").matches) {
      requestAnimationFrame(() => mainButton.current?.focus({ preventScroll: true }));
    }
  };

  const cloudFailed = (e: unknown, ctrl: AbortController, service: string) => {
    if (ctrl.signal.aborted || isAbort(e)) setNotice({ kind: "info", text: tx.cloudCancelled });
    else if (e instanceof CloudError) setNotice({ kind: "error", text: e.message });
    else {
      console.error(e);
      setNotice({ kind: "error", text: t.cloud.unexpected(service) });
    }
  };

  /** Télécharge les vidéos choisies l'une après l'autre ; chacune est ajoutée dès qu'elle est prête. */
  const downloadItems = async (items: CloudItem[], service: string, ctrl: AbortController) => {
    let already = 0;
    for (const [index, item] of items.entries()) {
      if (ctrl.signal.aborted) break;
      // Même nom et même taille qu'une vidéo déjà ajoutée : inutile de la télécharger.
      if (item.name && item.size !== undefined && filesRef.current.some((f) => f.name === item.name && f.size === item.size)) {
        already++;
        continue;
      }
      setCloud({ phase: "download", service, name: item.name, index, count: items.length, received: 0, total: item.size });
      const file = await item.download(ctrl.signal, (received, total) =>
        setCloud((c) => (c?.phase === "download" && c.index === index ? { ...c, received, total: total ?? c.total } : c)),
      );
      addFiles([file]);
    }
    if (already > 0) setNotice({ kind: "info", text: tx.cloudAlreadyAdded(already) });
  };

  const fromCloud = (id: CloudProviderId) => {
    const provider = CLOUD_PROVIDERS.find((p) => p.id === id)!;
    const missing = missingSettings(id);
    if (missing.length > 0) {
      setNotice({ kind: "info", text: tx.cloudNotConfigured(provider.label, missing.join(", ")) });
      return;
    }
    if (provider.kind === "link") {
      setNotice(null);
      setLinkOpen(true);
      requestAnimationFrame(() => linkInput.current?.focus());
      return;
    }
    const ctrl = startCloud({ phase: "open", service: provider.label });
    // Appel immédiat, dans le clic : Google y ouvre sa fenêtre de connexion (sinon bloquée).
    const picking = pickFromCloud(id as Exclude<CloudProviderId, "mega">, ctrl.signal);
    void (async () => {
      try {
        const items = await picking;
        if (items?.length) await downloadItems(items, provider.label, ctrl);
      } catch (e) {
        cloudFailed(e, ctrl, provider.label);
      } finally {
        endCloud(ctrl);
      }
    })();
  };

  /** Lien MEGA collé dans le champ, ou n'importe où sur la page (Ctrl+V). */
  const fromMegaLink = (text: string) => {
    const service = "MEGA";
    const ctrl = startCloud({ phase: "open", service });
    void (async () => {
      try {
        const item = await megaItemFromLink(text, ctrl.signal);
        setLinkOpen(false);
        setLink("");
        await downloadItems([item], service, ctrl);
      } catch (e) {
        cloudFailed(e, ctrl, service);
      } finally {
        endCloud(ctrl);
      }
    })();
  };

  const submitLink = (e: FormEvent) => {
    e.preventDefault();
    if (link.trim() && !cloud) fromMegaLink(link);
  };

  const closeLink = () => {
    setLinkOpen(false);
    setLink("");
    if (notice?.kind === "error") setNotice(null);
    plusButton.current?.focus();
  };

  // Changement de page pendant un téléchargement : on l'arrête.
  useEffect(() => () => cloudAbort.current?.abort(), []);

  // Coller un fichier vidéo, ou un lien MEGA (Ctrl+V), n'importe où sur la page, hors champ de saisie.
  const addFilesRef = useRef(addFiles);
  addFilesRef.current = addFiles;
  const pasteLinkRef = useRef<(text: string) => void>(() => {});
  pasteLinkRef.current = (text: string) => {
    if (!running && !cloudAbort.current) fromMegaLink(text);
  };
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const el = document.activeElement;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el as HTMLElement | null)?.isContentEditable) return;
      const pasted = Array.from(e.clipboardData?.files ?? []);
      if (pasted.length === 0) {
        const text = e.clipboardData?.getData("text") ?? "";
        if (!looksLikeMegaLink(text)) return;
        e.preventDefault();
        pasteLinkRef.current(text.trim());
        return;
      }
      e.preventDefault();
      addFilesRef.current(pasted);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);

  // ---------- Sélection de fichiers ----------
  // Chrome et Edge : sélecteur du système, qui permet de retenir l'accès au fichier (reprise
  // d'un montage depuis l'historique sans réimport). Ailleurs : sélecteur classique.
  const chooseFiles = async () => {
    if (!canPickFiles()) return fileInput.current?.click();
    try {
      const picked = await pickVideoFiles(true);
      if (picked) addFiles(picked);
    } catch (e) {
      console.error(e);
      fileInput.current?.click();
    }
  };
  const chooseFolder = async () => {
    if (!canPickDirectory()) return folderInput.current?.click();
    try {
      const picked = await pickVideoFolder();
      if (picked) addFiles(picked, true);
    } catch (e) {
      console.error(e);
      folderInput.current?.click();
    }
  };

  // ---------- Glisser-déposer ----------

  const accepts = (e: DragEvent) => e.dataTransfer.types.includes("Files");

  const onDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    if (running) return;
    const data = e.dataTransfer;
    if (!data.types.includes("Files")) return;
    // Accès aux fichiers déposés (Chrome, Edge), pour rouvrir le montage plus tard sans réimport.
    // À demander tout de suite : le navigateur ne le donne plus après la première attente.
    const handles = handlesFromDrop(data.items);
    const fromFolder = Array.from(data.items ?? []).some((i) => i.webkitGetAsEntry?.()?.isDirectory);
    addFiles(await collectDroppedFiles(data), fromFolder);
    void rememberDroppedHandles(handles);
  };

  // ---------- Analyse ----------

  const hasFiles = files.length > 0;
  const canSubmit = hasFiles && !running && !busy && !cloud;

  const submit = async () => {
    if (!canSubmit || submitting.current) return;
    submitting.current = true;
    setNotice(null);
    // Consigne retenue pour chaque vidéo de cet envoi (vide : analyse habituelle).
    for (const f of files) setAnalysisFocus(f, focus);
    let result: Awaited<ReturnType<typeof analyze>>;
    try {
      result = await analyze(files);
    } finally {
      submitting.current = false;
    }
    if (!result) return;
    if (result.status === "error") {
      setNotice({ kind: "error", text: result.message });
      return;
    }
    setFiles([]);
    setFocus("");
    if (result.destination !== pathname) router.push(result.destination);
  };

  /** Bouton principal : sans vidéo, il ouvre le sélecteur ; avec des vidéos, il lance l'analyse. */
  const onMain = () => (hasFiles ? void submit() : void chooseFiles());

  // Entrée sur la page (après avoir choisi un fichier) : lance aussi l'analyse.
  const submitRef = useRef(submit);
  submitRef.current = submit;
  useEffect(() => {
    if (!canSubmit || menuOpen) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Enter" || e.repeat || e.isComposing || e.defaultPrevented) return;
      if (e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return;
      const el = document.activeElement;
      const onPage = !el || el === document.body || el === document.documentElement;
      if (!onPage && el !== plusButton.current) return;
      if (document.querySelector('[role="dialog"], [aria-modal="true"]')) return;
      e.preventDefault();
      void submitRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canSubmit, menuOpen]);

  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
  const hint: Notice | null = notice ?? (busy ? { kind: "info", text: tx.busyExport } : null);
  const working = running || cloud !== null;

  /** Texte du bouton principal pendant un import depuis un drive. */
  const cloudLabel = (s: CloudState) => {
    if (s.phase !== "download") return tx.cloudConnecting(s.service);
    const progress = progressText(s.received, s.total);
    return s.count > 1 ? tx.cloudDownloadingCount(s.index + 1, s.count, progress) : tx.cloudDownloading(progress);
  };
  /** Ligne sous la capsule pendant un import depuis un drive. */
  const cloudStatus = (s: CloudState) => (s.phase === "download" && s.name ? tx.cloudFile(s.name, s.service) : s.service);

  const cloudMenuItem = (id: CloudProviderId, label: string, isLink: boolean) => {
    const ready = isCloudReady(id);
    const sub = !ready ? tx.cloudToConfigure : isLink ? tx.megaHint : "";
    return (
      <button
        key={id}
        type="button"
        role="menuitem"
        onClick={() => {
          setMenuOpen(false);
          fromCloud(id);
        }}
        onKeyDown={(e) => {
          // ← ou Échap : retour à « Depuis un drive » (le menu principal reste ouvert).
          if (e.key === "ArrowLeft" || e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            closeDrives(true);
          }
        }}
        className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left outline-none transition-colors ${c.menuItem}`}
      >
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-line bg-raised text-muted">
          {isLink ? <IconLink className="h-4 w-4" /> : <IconCloud className="h-4 w-4" />}
        </span>
        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-fg">{label}</span>
        {sub && <span className={`shrink-0 text-xs ${ready ? c.dim : "text-warning"}`}>{sub}</span>}
      </button>
    );
  };

  // ---------- Sous-menu « Depuis un drive » ----------

  const cancelDriveClose = () => {
    if (driveClose.current) window.clearTimeout(driveClose.current);
    driveClose.current = null;
  };
  /** Ouvre le sous-menu ; `focus` : place le focus sur le premier drive (clavier). */
  const openDrives = (focus = false) => {
    cancelDriveClose();
    setDriveOpen(true);
    if (focus) requestAnimationFrame(() => driveMenu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus());
  };
  const closeDrives = (focusParent = false) => {
    cancelDriveClose();
    setDriveOpen(false);
    if (focusParent) driveButton.current?.focus();
  };
  // Souris seulement (pas au doigt : le toucher simule un survol juste avant le clic).
  const isMouse = (e: { pointerType: string }) => e.pointerType === "mouse";

  const driveItem = (
    <div
      className="relative"
      onPointerEnter={(e) => isMouse(e) && openDrives()}
      onPointerLeave={(e) => {
        if (!isMouse(e)) return;
        cancelDriveClose();
        driveClose.current = window.setTimeout(() => setDriveOpen(false), DRIVE_CLOSE_MS);
      }}
    >
      <button
        ref={driveButton}
        type="button"
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={driveOpen}
        onClick={() => (driveOpen ? closeDrives() : openDrives())}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight" || e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            openDrives(true);
          }
        }}
        className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left outline-none transition-colors ${c.menuItem} ${
          driveOpen ? "bg-raised" : ""
        }`}
      >
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-line bg-raised text-muted">
          <IconCloud className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1 text-sm font-semibold text-fg">{tx.fromCloud}</span>
        <IconChevronRight
          className={`h-4 w-4 shrink-0 text-subtle transition-transform duration-200 ${driveOpen ? "max-sm:rotate-90" : ""}`}
        />
      </button>
      {driveOpen && (
        // Grand écran : à droite du menu (la marge transparente garde le survol en passant de l'un
        // à l'autre). Petit écran : juste en dessous, dans le menu.
        <div className="max-sm:pl-3 max-sm:pt-1 sm:absolute sm:left-full sm:top-[-6px] sm:pl-2.5">
          <div
            ref={driveMenu}
            role="menu"
            aria-label={tx.fromCloud}
            className={`w-full rounded-2xl p-1.5 animate-pop-in sm:w-60 sm:origin-top-left sm:border ${c.menu} max-sm:border-0 max-sm:bg-transparent max-sm:p-0 max-sm:shadow-none`}
          >
            {MENU_PROVIDERS.map((p) => cloudMenuItem(p.id, p.label, p.kind === "link"))}
          </div>
        </div>
      )}
    </div>
  );

  const menuItem = (icon: ReactNode, label: string, sub: string, onClick: () => void) => (
    <button
      type="button"
      role="menuitem"
      onClick={() => {
        setMenuOpen(false);
        onClick();
      }}
      onPointerEnter={(e) => isMouse(e) && driveOpen && closeDrives()}
      className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left outline-none transition-colors ${c.menuItem}`}
    >
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-line bg-raised text-muted">{icon}</span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-fg">{label}</span>
        {sub && <span className={`block text-xs ${c.dim}`}>{sub}</span>}
      </span>
    </button>
  );

  return (
    <div
      onDragEnter={(e) => accepts(e) && (e.preventDefault(), setDragOver(true))}
      onDragOver={(e) => accepts(e) && e.preventDefault()}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
      }}
      onDrop={onDrop}
      className="relative flex w-full flex-col items-center rounded-[28px] px-3 py-4"
    >
      {dragOver && (
        <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center rounded-[28px] border-2 border-dashed border-accent bg-accent/10 px-4 text-center text-sm font-semibold text-accent backdrop-blur-[1px] animate-fade-in">
          {tx.dropHere}
        </div>
      )}

      {/* Capsule : même marge intérieure à gauche et à droite, « + » et bouton de même hauteur,
          centrée sur l'axe de la page (comme le titre). Pas de « transform » ici : il ferait passer
          le menu « + » sous le texte qui suit (menu transparent, sous-menu qui clignote).
          z-20 : le menu et son sous-menu restent toujours au-dessus du reste de la page. */}
      <div className={`relative z-20 inline-flex items-center gap-1.5 rounded-full border p-1.5 ${c.capsule}`}>
        <div ref={menuRef} className="relative">
          <button
            ref={plusButton}
            type="button"
            aria-label={tx.add}
            title={tx.add}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            disabled={running || cloud !== null}
            onClick={() => setMenuOpen((o) => !o)}
            className={`grid h-12 w-12 place-items-center rounded-full border transition-[background-color,border-color,transform] active:scale-95 disabled:opacity-40 ${c.plus}`}
          >
            <IconPlus className={`h-5 w-5 transition-transform duration-200 ${menuOpen ? "rotate-45" : ""}`} />
          </button>
          {menu.mounted && (
            <div
              role="menu"
              aria-label={tx.add}
              className={`absolute left-0 top-full z-30 mt-3 w-64 origin-top-left rounded-2xl border p-1.5 text-left ${
                menu.leaving ? "pointer-events-none animate-pop-out" : "animate-pop-in"
              } ${c.menu}`}
            >
              {menuItem(<IconFilm className="h-5 w-5" />, tx.addFiles, tx.addFilesHint, () => void chooseFiles())}
              {canPickFolder && menuItem(<IconFolder />, tx.addFolder, tx.addFolderHint, () => void chooseFolder())}
              {MENU_PROVIDERS.length > 0 && driveItem}
            </div>
          )}
        </div>

        <button
          ref={mainButton}
          type="button"
          aria-keyshortcuts="/"
          onClick={onMain}
          disabled={working || (hasFiles && !canSubmit)}
          aria-busy={working}
          title={hasFiles && !running ? tx.submitTitle : undefined}
          className={`inline-flex h-12 min-w-[13.5rem] items-center justify-center gap-2 rounded-full px-7 text-[15px] font-semibold tracking-[-0.01em] outline-none transition-[background-color,transform,box-shadow] focus-visible:ring-4 focus-visible:ring-accent/30 active:scale-[0.98] ${c.main}`}
        >
          {running && progress ? (
            <>
              <IconSpinner />
              {tx.analyzing(progress.done, progress.total)}
            </>
          ) : cloud ? (
            <>
              <IconSpinner />
              <span className="tabular-nums">{cloudLabel(cloud)}</span>
            </>
          ) : hasFiles ? (
            files.length > 1 ? tx.submitCount(files.length) : tx.submit
          ) : (
            <>
              <IconFilm className="h-5 w-5" />
              {tx.importVideo}
            </>
          )}
        </button>
      </div>

      {hasFiles && !cloud && (
        // Consigne facultative : n'apparaît qu'une fois une vidéo ajoutée (accueil inchangé sinon).
        // Entrée lance l'analyse, comme le bouton.
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          className="group mt-3 w-full max-w-md animate-pop-in"
        >
          <label htmlFor={focusInputId} className="sr-only">
            {tx.focusLabel(files.length)}
          </label>
          <div
            className={`flex items-center gap-2 rounded-full border py-1 pl-3.5 pr-1 transition-colors focus-within:border-fg/30 ${c.capsule}`}
          >
            <IconSparkle className="h-4 w-4 shrink-0 text-muted" />
            <input
              id={focusInputId}
              type="text"
              autoComplete="off"
              enterKeyHint="go"
              maxLength={FOCUS_MAX_LENGTH}
              value={focus}
              onChange={(e) => setFocus(e.target.value)}
              disabled={running}
              aria-describedby={focusHintId}
              placeholder={tx.focusLabel(files.length)}
              className="h-9 min-w-0 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-subtle disabled:opacity-60"
            />
            {focus && !running && (
              <button
                type="button"
                aria-label={tx.focusClear}
                title={tx.focusClear}
                onClick={() => setFocus("")}
                className={iconButton("sm", "rounded-full")}
              >
                <IconClose className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          {/* Exemples visibles seulement pendant la saisie (lus par les lecteurs d'écran dans tous les cas). */}
          <p
            id={focusHintId}
            className={`mt-1.5 px-3 text-center text-[12px] leading-snug ${c.dim} sr-only group-focus-within:not-sr-only`}
          >
            {tx.focusHint}
          </p>
        </form>
      )}

      {hasFiles && !cloud && !running && <VisualConsent />}

      {cloud ? (
        <p role="status" className={`mt-3 flex max-w-md items-center justify-center gap-2 text-center text-[12.5px] ${c.dim}`}>
          <span className="min-w-0 truncate">{cloudStatus(cloud)}</span>
          <button
            type="button"
            onClick={() => cloudAbort.current?.abort()}
            className="shrink-0 font-semibold text-muted underline-offset-2 transition-colors hover:text-fg hover:underline"
          >
            {tx.cloudCancel}
          </button>
        </p>
      ) : (
        hasFiles && (
          <p className={`mt-3 text-center text-[12.5px] ${c.dim}`}>
            {tx.videoCount(files.length)} · {formatBytes(totalBytes)}
          </p>
        )
      )}

      {linkOpen && (
        <form
          onSubmit={submitLink}
          className={`mt-3 flex w-full max-w-md items-center gap-1.5 rounded-full border py-1 pl-3.5 pr-1 animate-pop-in ${c.capsule}`}
        >
          <IconLink className="h-4 w-4 shrink-0 text-muted" />
          <input
            ref={linkInput}
            type="text"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            value={link}
            onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => {
              // Échap ferme le champ du lien (et seulement lui).
              if (e.key !== "Escape") return;
              e.preventDefault();
              closeLink();
            }}
            disabled={cloud !== null}
            aria-label={tx.megaLabel}
            placeholder={tx.megaPlaceholder}
            className="h-9 min-w-0 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-subtle disabled:opacity-60"
          />
          <button type="submit" disabled={!link.trim() || cloud !== null} className={button("primary", "md")}>
            {tx.megaImport}
          </button>
          <button
            type="button"
            aria-label={tx.megaClose}
            title={tx.megaClose}
            onClick={closeLink}
            className={iconButton("md", "rounded-full")}
          >
            <IconClose className="h-4 w-4" />
          </button>
        </form>
      )}

      {hasFiles && (
        <ul ref={fileList} aria-label={tx.added} className="mt-3 flex max-h-48 w-full flex-wrap justify-center gap-2 overflow-y-auto">
          {files.map((f) => (
            <li
              key={`${f.name}|${f.size}|${f.lastModified}`}
              className={`flex max-w-full items-center gap-2.5 rounded-xl border py-1.5 pl-1.5 pr-1 text-left animate-pop-in ${c.chip}`}
            >
              <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${c.chipIcon}`}>
                <IconFilm />
              </span>
              <span className="min-w-0">
                <span className="block max-w-[13rem] truncate text-sm font-medium text-fg" title={f.name}>
                  {f.name}
                </span>
                <span className={`block text-xs ${c.dim}`}>{formatBytes(f.size)}</span>
              </span>
              <button
                type="button"
                aria-label={tx.remove(f.name)}
                title={tx.remove(f.name)}
                data-remove=""
                // detail = 0 : clic produit par le clavier (Entrée ou Espace).
                onClick={(e) => removeFile(f, e.detail === 0)}
                disabled={running}
                className={iconButton("sm", "rounded-full")}
              >
                <IconClose className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {hint && (
        <p
          role={hint.kind === "error" ? "alert" : "status"}
          className={`mt-3 max-w-md text-center text-[13px] leading-relaxed ${hint.kind === "error" ? c.error : c.info}`}
        >
          {hint.text}
        </p>
      )}

      <input
        ref={fileInput}
        type="file"
        multiple
        accept={VIDEO_ACCEPT}
        className="hidden"
        onChange={(e) => {
          addFiles(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
      {canPickFolder && (
        <input
          ref={folderInput}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            addFiles(Array.from(e.target.files ?? []), true);
            e.target.value = "";
          }}
        />
      )}
    </div>
  );
}

/**
 * Analyse visuelle (Pro, Ultra) : la question est posée UNE fois, sous le champ de consigne, tant que
 * l'utilisateur n'a pas choisi. Sans réponse, aucune image n'est envoyée. Le choix se change ensuite
 * dans Paramètres › Montage.
 */
function VisualConsent() {
  const { offer } = useAuth();
  const { preferences, setPreference } = usePreferences();
  if (!visualAllowed(offer) || preferences.visualAnalysis !== "ask") return null;
  return (
    <div role="group" aria-label={tx.visualConsentTitle} className="mt-3 w-full max-w-md animate-pop-in rounded-2xl border border-line bg-surface/80 px-4 py-3 text-left">
      <p className="text-[12.5px] leading-relaxed text-muted">
        <span className="font-semibold text-fg">{tx.visualConsentTitle} · </span>
        {tx.visualConsentText}{" "}
        <Link href="/aide#analyse-visuelle" className="text-fg underline underline-offset-2 hover:text-accent">
          {tx.visualConsentMore}
        </Link>
      </p>
      <div className="mt-2.5 flex justify-end gap-2">
        <button type="button" onClick={() => setPreference("visualAnalysis", "off")} className={button("ghost", "sm")}>
          {tx.visualConsentDecline}
        </button>
        <button type="button" onClick={() => setPreference("visualAnalysis", "on")} className={button("secondary", "sm")}>
          {tx.visualConsentAccept}
        </button>
      </div>
    </div>
  );
}
