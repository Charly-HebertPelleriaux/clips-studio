"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { iconButton } from "@/components/ui/button";
import { IconClose, IconFilm, IconFolder, IconPlay, IconPlus, IconSpinner } from "@/components/ui/icons";
import { section } from "@/i18n";
import {
  canPickDirectory,
  canPickFiles,
  handlesFromDrop,
  pickVideoFiles,
  pickVideoFolder,
  rememberDroppedHandles,
} from "@/lib/storage/file-handles";
import { collectDroppedFiles, formatBytes, isVideoFile, MAX_FILES, mergeFiles, VIDEO_ACCEPT } from "@/lib/video-files";
import { useProject } from "@/state/project";
import { usePresence } from "@/state/usePresence";
import { useShortcuts } from "@/state/useShortcuts";
import { loadSampleFile, useVideoAnalysis } from "@/state/useVideoAnalysis";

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

/**
 * Import des vidéos, au centre de l'accueil : une capsule symétrique, « + » (fichiers, dossier,
 * vidéo de test) collé au bouton principal. Sans vidéo, le bouton ouvre le sélecteur de fichiers ;
 * dès qu'une vidéo est ajoutée, il devient « Analyser ». Glisser-déposer sur toute la zone, et
 * coller un fichier (Ctrl+V), restent possibles.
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
  const [sampleLoading, setSampleLoading] = useState(false);
  const [canPickFolder, setCanPickFolder] = useState(false);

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
    const items = () => Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    items()[0]?.focus();
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        plusButton.current?.focus();
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const list = items();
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

  const removeFile = (file: File) => {
    const next = filesRef.current.filter((f) => f !== file);
    filesRef.current = next;
    setFiles(next);
    if (next.length === 0) setNotice(null);
  };

  const addSample = async () => {
    setSampleLoading(true);
    try {
      addFiles([await loadSampleFile()]);
    } catch (e) {
      console.error(e);
      setNotice({ kind: "error", text: tx.sampleError });
    } finally {
      setSampleLoading(false);
    }
  };

  // Coller un fichier vidéo (Ctrl+V) n'importe où sur la page, hors champ de saisie.
  const addFilesRef = useRef(addFiles);
  addFilesRef.current = addFiles;
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const el = document.activeElement;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el as HTMLElement | null)?.isContentEditable) return;
      const pasted = Array.from(e.clipboardData?.files ?? []);
      if (pasted.length === 0) return;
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
  const canSubmit = hasFiles && !running && !busy && !sampleLoading;

  const submit = async () => {
    if (!canSubmit || submitting.current) return;
    submitting.current = true;
    setNotice(null);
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
  const working = running || sampleLoading;

  const menuItem = (icon: ReactNode, label: string, sub: string, onClick: () => void) => (
    <button
      type="button"
      role="menuitem"
      onClick={() => {
        setMenuOpen(false);
        onClick();
      }}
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

      {/* Capsule : même marge intérieure à gauche et à droite, « + » et bouton de même hauteur. */}
      <div className={`relative inline-flex items-center gap-1.5 rounded-full border p-1.5 ${c.capsule}`}>
        <div ref={menuRef} className="relative">
          <button
            ref={plusButton}
            type="button"
            aria-label={tx.add}
            title={tx.add}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            disabled={running}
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
              {menuItem(<IconPlay />, tx.addSample, tx.addSampleHint, () => void addSample())}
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
          ) : sampleLoading ? (
            <>
              <IconSpinner />
              {tx.sampleLoadingShort}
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

      <p className={`mt-3 text-center text-[12.5px] ${c.dim}`}>
        {hasFiles ? `${tx.videoCount(files.length)} · ${formatBytes(totalBytes)}` : tx.dropHint}
      </p>

      {hasFiles && (
        <ul aria-label={tx.added} className="mt-3 flex max-h-48 w-full flex-wrap justify-center gap-2 overflow-y-auto">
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
                onClick={() => removeFile(f)}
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
