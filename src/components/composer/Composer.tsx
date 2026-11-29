"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type DragEvent, type ReactNode } from "react";
import { button, iconButton } from "@/components/ui/button";
import {
  IconArrowUp,
  IconChevronRight,
  IconClose,
  IconCloud,
  IconFilm,
  IconFolder,
  IconLink,
  IconPlus,
  IconCheck,
  IconSpinner,
} from "@/components/ui/icons";
import PreferencesButton from "@/components/preferences/PreferencesDialog";
import ReasoningButton from "./ReasoningButton";
import VoiceButton from "./VoiceButton";
import { section, t } from "@/i18n";
import { FOCUS_MAX_LENGTH, setAnalysisFocus, setAnalysisRange, setAnalysisSpeaker, type AnalysisRange, type Speaker } from "@/lib/ai/focus";
import { formatTime, parseTime } from "@/lib/time";
import { probeVideo } from "@/lib/video/probe";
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
import { collectDroppedFiles, fileKey, formatBytes, isVideoFile, MAX_FILES, mergeFiles, VIDEO_ACCEPT } from "@/lib/video-files";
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
  send: "bg-accent text-on-accent shadow-[0_10px_28px_-12px_var(--color-accent)] hover:bg-accent-hover disabled:pointer-events-none",
  chip: "border-line bg-raised/60",
  chipIcon: "bg-canvas/60 text-muted",
  menu: "border-line-strong bg-surface shadow-[var(--shadow-pop)]",
  menuItem: "hover:bg-raised focus:bg-raised",
  dim: "text-subtle",
  info: "text-muted",
  error: "text-danger",
  rangeInput:
    "h-6 w-[4.75rem] rounded-md border border-line bg-canvas/60 px-1.5 text-xs tabular-nums text-fg outline-none transition-colors placeholder:text-subtle focus:border-fg/30",
} as const;

/** Fin laissée vide : jusqu'à la fin de la vidéo (bornée à sa durée au moment de l'analyse). */
const TO_END = 1e9;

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
 * Cadre de saisie permanent, au centre de l'accueil (comme sur les sites d'IA) :
 * - en haut, les vidéos ajoutées (comme des pièces jointes, chacune avec son « × ») ;
 * - au milieu, la consigne facultative pour l'IA (« Que souhaitez-vous retrouver… », voir
 *   lib/ai/focus.ts), toujours visible ; Entrée lance l'analyse, Maj+Entrée va à la ligne ;
 * - en bas à gauche, « + » (fichiers, dossier, drives ; les drives sont regroupés sous
 *   « Depuis un drive », sous-menu au survol, au clic, au doigt, avec Entrée ou →) ;
 * - en bas à droite, l'envoi (flèche), actif dès qu'une vidéo est ajoutée.
 * Glisser-déposer sur tout le cadre, coller un fichier ou un lien MEGA (Ctrl+V) et « / » (curseur
 * dans le cadre) restent possibles. Sous le cadre : progression, messages, accord pour l'analyse visuelle.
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
  /** « Depuis un drive › MEGA » choisi : le cadre attend un lien de partage MEGA. */
  const [megaMode, setMegaMode] = useState(false);
  /** Consigne facultative pour l'IA (« Que souhaitez-vous retrouver ? »). */
  const [focus, setFocus] = useState("");
  /** Partie de chaque vidéo à analyser, telle que tapée (clé : fileKey ; absente : toute la vidéo). */
  const [ranges, setRanges] = useState<Record<string, { start: string; end: string }>>({});
  /** Vidéo dont la partie à analyser est en cours de saisie. */
  const [editingRange, setEditingRange] = useState<string | null>(null);
  /** Durée des vidéos dont on modifie la partie (lue à la demande). */
  const [durations, setDurations] = useState<Record<string, number>>({});
  /** Question « C'est vous dans la vidéo ? » affichée (après l'envoi, avant l'analyse). */
  const [asking, setAsking] = useState(false);
  const focusInputId = useId();
  const focusHintId = useId();
  const focusInput = useRef<HTMLTextAreaElement>(null);
  /** Import depuis un drive en cours (pour l'annuler). */
  const cloudAbort = useRef<AbortController | null>(null);

  const filesRef = useRef(files);
  filesRef.current = files;
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const plusButton = useRef<HTMLButtonElement>(null);
  const mainButton = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  /** Analyse en cours de lancement : évite un double départ (Entrée et clic rapprochés). */
  const submitting = useRef(false);

  // « / » n'importe où sur la page : le curseur va dans le cadre de saisie.
  useShortcuts({
    focusImport: () => {
      const el = focusInput.current;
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
    // Le curseur va dans le cadre : on peut écrire la consigne, ou lancer l'analyse avec Entrée.
    if (r.files.length > 0 && !window.matchMedia("(pointer: coarse)").matches) {
      requestAnimationFrame(() => focusInput.current?.focus({ preventScroll: true }));
    }
  };

  const fileList = useRef<HTMLUListElement>(null);
  const removeFile = (file: File, byKeyboard = false) => {
    const index = filesRef.current.indexOf(file);
    const next = filesRef.current.filter((f) => f !== file);
    filesRef.current = next;
    setFiles(next);
    // La consigne déjà écrite reste (le cadre est permanent).
    if (next.length === 0) setNotice(null);
    // Au clavier, le bouton activé disparaît : le focus passe au « × » suivant (ou au précédent),
    // sinon au bouton principal, au lieu de retomber sur la page. (À la souris, on ne déplace
    // rien : Espace ou Entrée ne doivent pas lancer une action que l'on n'a pas visée.)
    if (!byKeyboard) return;
    requestAnimationFrame(() => {
      const buttons = fileList.current?.querySelectorAll<HTMLButtonElement>("button[data-remove]") ?? [];
      const target = buttons[Math.min(index, buttons.length - 1)] ?? focusInput.current;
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
    // Vidéos prêtes : le curseur revient dans le cadre (Entrée lance l'analyse).
    if (filesRef.current.length > 0 && !window.matchMedia("(pointer: coarse)").matches) {
      requestAnimationFrame(() => focusInput.current?.focus({ preventScroll: true }));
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
      // Pas de champ à part : le lien se colle dans le cadre de saisie.
      setNotice(null);
      setMegaMode(true);
      requestAnimationFrame(() => focusInput.current?.focus());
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

  /** Lien MEGA collé (ou envoyé) dans le cadre de saisie, ou collé n'importe où sur la page (Ctrl+V). */
  const fromMegaLink = (text: string) => {
    const service = "MEGA";
    const ctrl = startCloud({ phase: "open", service });
    void (async () => {
      try {
        const item = await megaItemFromLink(text, ctrl.signal);
        // Lien valide : il quitte le cadre (une consigne déjà écrite, elle, reste).
        setFocus((f) => (looksLikeMegaLink(f) ? "" : f));
        setMegaMode(false);
        await downloadItems([item], service, ctrl);
      } catch (e) {
        cloudFailed(e, ctrl, service);
      } finally {
        endCloud(ctrl);
      }
    })();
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
  const focusPlaceholder = megaMode ? tx.megaPlaceholder : hasFiles ? tx.focusPlaceholderFiles(files.length) : tx.focusPlaceholder;

  // Safari iOS ignore field-sizing : sans ça, le texte d'aide sur deux lignes déborde et le champ défile.
  useEffect(() => {
    const el = focusInput.current;
    if (!el || CSS.supports("field-sizing", "content")) return;
    const fit = () => {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [focus, focusPlaceholder]);
  /** Le cadre contient un lien MEGA : l'envoi l'importe (au lieu de lancer l'analyse). */
  const megaText = looksLikeMegaLink(focus) ? focus.trim() : null;
  const canImportLink = megaText !== null && !running && !cloud;
  /** Envoi (flèche ou Entrée) : importe le lien MEGA s'il y en a un, sinon lance l'analyse. */
  const send = () => {
    if (megaText) {
      if (canImportLink) fromMegaLink(megaText);
    } else if (hasFiles) ask();
    else setNotice({ kind: "info", text: tx.needVideo });
  };
  /** Partie choisie pour une vidéo : null (toute la vidéo), une partie, ou « invalid » (saisie illisible). */
  const rangeOf = (f: File): AnalysisRange | null | "invalid" => {
    const r = ranges[fileKey(f)];
    if (!r || (!r.start.trim() && !r.end.trim())) return null;
    const start = r.start.trim() ? parseTime(r.start) : 0;
    const end = r.end.trim() ? parseTime(r.end) : TO_END;
    // Durée connue (lue à l'ouverture des champs) : la fin est bornée à la fin réelle de la vidéo.
    const duration = durations[fileKey(f)];
    return start === null || end === null || Math.min(end, duration || end) <= start ? "invalid" : { start, end };
  };
  const rangeLabel = (f: File): string => {
    const r = rangeOf(f);
    if (r === null) return tx.wholeVideo;
    if (r === "invalid") return `${ranges[fileKey(f)]?.start || "0:00"} – ${ranges[fileKey(f)]?.end || "…"}`;
    const duration = durations[fileKey(f)];
    const end = r.end >= TO_END ? duration : duration ? Math.min(r.end, duration) : r.end;
    return `${formatTime(r.start, false)} – ${end ? formatTime(end, false) : "…"}`;
  };
  const openRange = (f: File) => {
    const k = fileKey(f);
    setEditingRange(k);
    if (!(k in durations)) void probeVideo(f).then((info) => setDurations((d) => ({ ...d, [k]: info.duration })), () => undefined);
  };
  /** Avant l'analyse : « C'est vous dans la vidéo ? » (la réponse lance l'analyse). */
  const ask = () => {
    if (!canSubmit) return;
    if (files.some((f) => rangeOf(f) === "invalid")) {
      setNotice({ kind: "error", text: tx.rangeInvalid });
      return;
    }
    setEditingRange(null);
    setAsking(true);
  };

  const submit = async (speaker: Speaker) => {
    setAsking(false);
    if (!canSubmit || submitting.current) return;
    submitting.current = true;
    setNotice(null);
    // Consigne retenue pour chaque vidéo de cet envoi (vide : analyse habituelle).
    for (const f of files) {
      setAnalysisFocus(f, focus);
      setAnalysisSpeaker(f, speaker);
      const range = rangeOf(f);
      setAnalysisRange(f, range === "invalid" ? null : range);
    }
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
    setRanges({});
    if (result.destination !== pathname) router.push(result.destination);
  };


  // Entrée sur la page (après avoir choisi un fichier) : lance aussi l'analyse.
  const submitRef = useRef(ask);
  submitRef.current = ask;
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
      submitRef.current();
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
        <div className="max-sm:pl-3 max-sm:pt-1 sm:absolute sm:bottom-[-6px] sm:left-full sm:pl-2.5">
          <div
            ref={driveMenu}
            role="menu"
            aria-label={tx.fromCloud}
            className={`w-full rounded-2xl p-1.5 animate-pop-in sm:w-60 sm:origin-bottom-left sm:border ${c.menu} max-sm:border-0 max-sm:bg-transparent max-sm:p-0 max-sm:shadow-none`}
          >
            {MENU_PROVIDERS.map((p) => cloudMenuItem(p.id, p.label, p.kind === "link"))}
          </div>
        </div>
      )}
    </div>
  );

  const menuItem = (icon: ReactNode, label: string, onClick: () => void) => (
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
      </span>
    </button>
  );

  /** Ligne d'état sous le cadre : drive, progression de l'analyse, ou message. */
  const status: ReactNode = cloud ? (
    <p role="status" className={`flex max-w-md items-center justify-center gap-2 text-center text-[13px] ${c.dim}`}>
      <IconSpinner className="h-3.5 w-3.5 shrink-0" />
      <span className="min-w-0 truncate">
        {cloud.phase === "download" && cloud.name ? `${cloudLabel(cloud)} · ${cloudStatus(cloud)}` : cloudLabel(cloud)}
      </span>
      <button
        type="button"
        onClick={() => cloudAbort.current?.abort()}
        className="shrink-0 font-semibold text-muted underline-offset-2 transition-colors hover:text-fg hover:underline"
      >
        {tx.cloudCancel}
      </button>
    </p>
  ) : running && progress ? (
    <p role="status" className={`flex items-center justify-center gap-2 text-[13px] ${c.info}`}>
      <IconSpinner className="h-3.5 w-3.5" />
      {tx.analyzing(progress.done, progress.total)}
    </p>
  ) : hint ? (
    <p role={hint.kind === "error" ? "alert" : "status"} className={`max-w-md text-center text-[13px] leading-relaxed ${hint.kind === "error" ? c.error : c.info}`}>
      {hint.text}
    </p>
  ) : null;

  return (
    <div
      onDragEnter={(e) => accepts(e) && (e.preventDefault(), setDragOver(true))}
      onDragOver={(e) => accepts(e) && e.preventDefault()}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
      }}
      onDrop={onDrop}
      className="relative flex w-full flex-col items-center"
    >
      {/* ---------- Le cadre de saisie, permanent, comme sur les sites d'IA ----------
          Vidéos ajoutées en haut (comme des pièces jointes), consigne au milieu, actions en bas :
          « + » à gauche, envoi à droite. Tout le cadre accepte le glisser-déposer.
          Pas de « transform » ici : il ferait passer le menu « + » sous le texte qui suit.
          z-20 : le menu et son sous-menu restent au-dessus du reste de la page. */}
      <div
        className={`relative z-20 w-full rounded-[28px] border text-left transition-[border-color,box-shadow] duration-200 focus-within:border-fg/25 ${c.capsule} ${
          dragOver ? "border-accent" : ""
        }`}
      >
        {dragOver && (
          <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center rounded-[27px] border-2 border-dashed border-accent bg-accent/10 px-4 text-center text-sm font-semibold text-accent backdrop-blur-[1px] animate-fade-in">
            {tx.dropHere}
          </div>
        )}

        {hasFiles && (
          <ul ref={fileList} aria-label={tx.added} className="flex max-h-44 flex-wrap gap-2 overflow-y-auto px-3 pt-3">
            {files.map((f) => (
              <li
                key={`${f.name}|${f.size}|${f.lastModified}`}
                className={`flex max-w-full items-center gap-2.5 rounded-2xl border py-1.5 pl-1.5 pr-1 animate-pop-in ${c.chip}`}
              >
                <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${c.chipIcon}`}>
                  <IconFilm />
                </span>
                <span className="min-w-0">
                  <span className="block max-w-[13rem] truncate text-sm font-medium text-fg" title={f.name}>
                    {f.name}
                  </span>
                  {editingRange === fileKey(f) ? (
                    <span
                      role="group"
                      aria-label={tx.rangeEdit(f.name)}
                      className="mt-0.5 flex items-center gap-1"
                      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setEditingRange(null)}
                      onKeyDown={(e) => {
                        if (e.key !== "Enter" && e.key !== "Escape") return;
                        e.preventDefault();
                        e.stopPropagation();
                        setEditingRange(null);
                      }}
                    >
                      {(["start", "end"] as const).map((side, i) => (
                        <span key={side} className="contents">
                          {i > 0 && (
                            <span aria-hidden="true" className={`text-xs ${c.dim}`}>
                              –
                            </span>
                          )}
                          <input
                            autoFocus={i === 0}
                            aria-label={side === "start" ? tx.rangeStart : tx.rangeEnd}
                            inputMode="numeric"
                            autoComplete="off"
                            value={ranges[fileKey(f)]?.[side] ?? ""}
                            placeholder={side === "start" ? "0:00" : durations[fileKey(f)] ? formatTime(durations[fileKey(f)], false) : tx.rangeEnd}
                            onChange={(e) => {
                              const value = e.target.value.slice(0, 9);
                              const k = fileKey(f);
                              setRanges((r) => ({ ...r, [k]: { ...(r[k] ?? { start: "", end: "" }), [side]: value } }));
                              if (notice?.text === tx.rangeInvalid) setNotice(null);
                            }}
                            className={c.rangeInput}
                          />
                        </span>
                      ))}
                    </span>
                  ) : (
                    <span className={`block text-xs ${c.dim}`}>
                      {formatBytes(f.size)} ·{" "}
                      <button
                        type="button"
                        onClick={() => openRange(f)}
                        disabled={running}
                        aria-label={`${tx.rangeEdit(f.name)} : ${rangeLabel(f)}`}
                        className={`font-medium tabular-nums underline-offset-2 transition-colors hover:text-fg hover:underline disabled:pointer-events-none ${
                          rangeOf(f) === "invalid" ? c.error : rangeOf(f) ? "text-fg" : "text-muted"
                        }`}
                      >
                        {rangeLabel(f)}
                      </button>
                    </span>
                  )}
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

        {/* Consigne pour l'IA (facultative). Entrée lance l'analyse ; Maj+Entrée va à la ligne. */}
        <label htmlFor={focusInputId} className="sr-only">
          {tx.focusLabel(Math.max(1, files.length))}
        </label>
        <textarea
          ref={focusInput}
          id={focusInputId}
          rows={1}
          autoComplete="off"
          enterKeyHint="go"
          aria-keyshortcuts="/"
          maxLength={FOCUS_MAX_LENGTH}
          value={focus}
          onChange={(e) => setFocus(e.target.value)}
          onPaste={(e) => {
            // Lien MEGA collé dans le cadre (vide ou en mode MEGA) : importé tout de suite.
            const text = e.clipboardData.getData("text").trim();
            if (!looksLikeMegaLink(text) || (focus.trim() && !megaMode) || running || cloud) return;
            e.preventDefault();
            setFocus(text);
            fromMegaLink(text);
          }}
          onBlur={() => {
            // Clic ailleurs sans lien collé : on quitte l'attente MEGA (pas quand on change juste de fenêtre).
            if (megaMode && !focus.trim() && document.hasFocus()) setMegaMode(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape" && megaMode) {
              // Échap quitte l'attente d'un lien MEGA (et seulement elle).
              e.preventDefault();
              e.stopPropagation();
              setMegaMode(false);
              return;
            }
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            send();
          }}
          disabled={running}
          aria-describedby={focusHintId}
          placeholder={focusPlaceholder}
          className="block max-h-48 min-h-[3.75rem] w-full resize-none bg-transparent px-5 pb-1 pt-4 text-[15px] leading-relaxed text-fg outline-none [field-sizing:content] placeholder:text-subtle disabled:opacity-60"
        />
        <p id={focusHintId} className="sr-only">
          {tx.focusHint}
        </p>

        <div className="flex items-center justify-between gap-2 px-3 pb-3 pt-1">
          <div className="flex min-w-0 items-center gap-2">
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
              className={`inline-flex h-10 w-10 items-center justify-center rounded-full border transition-[background-color,border-color,transform] active:scale-95 disabled:opacity-40 ${c.plus}`}
            >
              <IconPlus className={`h-[18px] w-[18px] transition-transform duration-200 ${menuOpen ? "rotate-45" : ""}`} />
            </button>
            {menu.mounted && (
              <div
                role="menu"
                aria-label={tx.add}
                className={`absolute bottom-full left-0 z-30 mb-2 w-64 origin-bottom-left rounded-2xl border p-1.5 text-left ${
                  menu.leaving ? "pointer-events-none animate-pop-out" : "animate-pop-in"
                } ${c.menu}`}
              >
                {menuItem(<IconFilm className="h-5 w-5" />, tx.addFiles, () => void chooseFiles())}
                {canPickFolder && menuItem(<IconFolder />, tx.addFolder, () => void chooseFolder())}
                {MENU_PROVIDERS.length > 0 && driveItem}
              </div>
            )}
          </div>

          {/* Préférences de montage (générales, ou pour les vidéos ajoutées) : à côté de l'import. */}
          <PreferencesButton />
          </div>

          <div className="flex min-w-0 items-center gap-1.5">
            {hasFiles && (
              <span className={`mr-1.5 hidden truncate text-[13px] tabular-nums sm:block ${c.dim}`}>
                {tx.videoCount(files.length)} · {formatBytes(totalBytes)}
              </span>
            )}
            {/* Discrets, à gauche de l'envoi : niveau de réflexion de l'IA, puis saisie vocale. */}
            <ReasoningButton disabled={running} />
            <VoiceButton
              disabled={running}
              onText={(text) => setFocus((f) => (f.trim() ? `${f.trimEnd()} ${text}` : text).slice(0, FOCUS_MAX_LENGTH))}
              onError={(text) => setNotice({ kind: "error", text })}
            />
            <button
              ref={mainButton}
              type="button"
              onClick={send}
              disabled={!(canSubmit || canImportLink)}
              aria-busy={working}
              aria-label={megaText ? tx.megaImport : files.length > 1 ? tx.submitCount(files.length) : tx.submit}
              title={megaText ? tx.megaImport : hasFiles ? tx.submitTitle : tx.needVideo}
              className={`grid h-10 w-10 shrink-0 place-items-center rounded-full outline-none transition-[background-color,color,transform,box-shadow] focus-visible:ring-4 focus-visible:ring-accent/30 active:scale-95 ${
                // Rien à envoyer : bouton gris (orange pendant le travail, avec l’indicateur).
                canSubmit || canImportLink || working ? c.send : "cursor-not-allowed bg-raised text-subtle"
              }`}
            >
              {working ? <IconSpinner className="h-[18px] w-[18px]" /> : <IconArrowUp className="h-[18px] w-[18px]" />}
            </button>
          </div>
        </div>
      </div>

      <SpeakerAsk
        open={asking && canSubmit}
        onChoose={(s) => void submit(s)}
        onCancel={() => {
          setAsking(false);
          mainButton.current?.focus();
        }}
      />

      {hasFiles && !cloud && !running && !asking && <VisualConsent />}

      {status && <div className="mt-3 flex w-full justify-center">{status}</div>}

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
 * « C'est vous dans la vidéo ? », posé à chaque envoi : l'IA sait si elle peut dire « je » au nom de
 * l'utilisateur dans les accroches et textes de publication. Le choix s'allume, puis l'analyse part.
 */
function SpeakerAsk({ open, onChoose, onCancel }: { open: boolean; onChoose: (s: Speaker) => void; onCancel: () => void }) {
  const { mounted, leaving } = usePresence(open);
  const [chosen, setChosen] = useState<Speaker | null>(null);
  const first = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    setChosen(null);
    requestAnimationFrame(() => first.current?.focus({ preventScroll: true }));
  }, [open]);

  if (!mounted) return null;
  const choose = (s: Speaker) => {
    if (chosen) return;
    setChosen(s);
    // Le temps de voir le choix s'allumer avant que le panneau ne s'efface.
    setTimeout(() => onChoose(s), 220);
  };
  const option = (s: Speaker, label: string, index: number) => (
    <button
      ref={index === 0 ? first : undefined}
      type="button"
      onClick={() => choose(s)}
      aria-pressed={chosen === s}
      className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-4 text-sm font-semibold outline-none transition-[background-color,border-color,color,opacity,transform] duration-200 focus-visible:ring-4 focus-visible:ring-accent/25 active:scale-95 ${
        chosen === s
          ? "border-accent bg-accent text-on-accent"
          : chosen
            ? "border-line-strong bg-surface text-fg opacity-35"
            : "border-line-strong bg-surface text-fg hover:border-accent hover:text-accent"
      }`}
    >
      {chosen === s && <IconCheck className="h-4 w-4 animate-pop-in" />}
      {label}
    </button>
  );

  // Tiroir glissé sous le cadre de saisie (z-20) : il en sort, puis y rentre une fois le choix fait.
  return (
    <div
      role="group"
      aria-labelledby={titleId}
      onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), onCancel())}
      className={`relative z-10 -mt-7 w-[calc(100%-2.5rem)] rounded-b-[22px] border border-t-0 border-line-strong bg-raised px-4 pb-3 pt-10 text-left sm:px-5 ${
        leaving ? "pointer-events-none animate-tray-out" : "animate-tray-in"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
        <p id={titleId} className="text-[15px] font-medium text-fg">
          {tx.speakerTitle}
        </p>
        <div className="flex gap-2">
          {option("self", tx.speakerSelf, 0)}
          {option("other", tx.speakerOther, 1)}
        </div>
      </div>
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
      <p className="text-[13px] leading-relaxed text-muted">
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
