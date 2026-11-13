"use client";

import { usePathname, useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { button, iconButton } from "@/components/ui/button";
import { IconChannel, IconClose, IconFilm, IconFolder, IconPlay, IconPlus, IconSpinner } from "@/components/ui/icons";
import { section, t, uiLocale } from "@/i18n";
import { preloadGoogle } from "@/lib/google-identity";
import {
  collectDroppedFiles,
  fileKey,
  formatBytes,
  isVideoFile,
  MAX_FILES,
  mergeFiles,
  VIDEO_ACCEPT,
} from "@/lib/video-files";
import type { ChannelVideo } from "@/lib/youtube-account";
import { formatTime } from "@/lib/time";
import {
  extractLinks,
  fetchYouTubeInfo,
  parseYouTubeUrl,
  youtubeStudioUrl,
  youtubeThumbnail,
  type YouTubeInfo,
  type YouTubeLink,
} from "@/lib/youtube";
import { useAuth } from "@/state/auth";
import { useProject } from "@/state/project";
import { useYouTube, type CaptionsResult, type Ownership } from "@/state/youtube";
import { useShortcuts } from "@/state/useShortcuts";
import { usePresence } from "@/state/usePresence";
import {
  canPickDirectory,
  canPickFiles,
  handlesFromDrop,
  pickVideoFiles,
  pickVideoFolder,
  rememberDroppedHandles,
} from "@/lib/storage/file-handles";
import { loadSampleFile, useVideoAnalysis } from "@/state/useVideoAnalysis";

const tx = section("composer");

/** Classes réutilisées dans la barre (couleurs issues des jetons du thème). */
const c = {
  box:
    "border-line-strong bg-surface shadow-[0_1px_0_0_rgb(255_255_255/0.04)_inset,0_24px_60px_-28px_rgb(0_0_0/0.7)] " +
    "focus-within:border-accent/50 focus-within:shadow-[0_0_0_4px_color-mix(in_srgb,var(--color-accent)_14%,transparent),0_24px_60px_-28px_rgb(0_0_0/0.7)]",
  text: "text-fg placeholder:text-subtle",
  dim: "text-subtle",
  chip: "border-line bg-raised/60",
  chipIcon: "bg-canvas/60 text-muted",
  plus: "border-line-strong text-fg hover:border-fg/30 hover:bg-raised",
  menu: "border-line-strong bg-surface shadow-[var(--shadow-pop)]",
  menuItem: "hover:bg-raised focus:bg-raised",
  info: "text-muted",
  error: "text-danger",
} as const;

/**
 * Lien YouTube collé : `info` vient du service public oEmbed (vidéo publique ou non) ;
 * `owner` dit si la vidéo est de la chaîne connectée (null pendant la vérification).
 */
type LinkItem = {
  link: YouTubeLink;
  info: YouTubeInfo | null;
  owner: Ownership | null;
  /** Sous-titres de la vidéo (vidéos de la chaîne seulement) : null tant qu'on ne les a pas demandés. */
  captions: CaptionsResult | { kind: "loading" } | null;
};
type Notice = { kind: "info" | "error"; text: string };
/** Fichier téléchargé depuis YouTube Studio, rattaché à sa vidéo YouTube (titre repris pour le projet). */
type LinkedVideo = { title: string; author: string };

/**
 * Barre d'import, sur le modèle des barres de saisie des assistants IA :
 * liens YouTube collés dans le champ, fichiers, dossiers et vidéo test via « + » ou
 * glisser-déposer, et « Analyser les vidéos » à droite.
 *
 * YouTube : le lien est vérifié (service officiel oEmbed), mais YouTube interdit aux sites de récupérer
 * ses vidéos. Le créateur télécharge donc sa vidéo depuis YouTube Studio et l'ajoute ici : elle suit
 * ensuite exactement le même parcours qu'un fichier (montage, sous-titres, moments forts, export).
 */
export default function Composer() {
  const router = useRouter();
  const pathname = usePathname();
  const { busy } = useProject();
  const { analyze, running, progress } = useVideoAnalysis();
  const { status: authStatus, requireAccount } = useAuth();
  const youtube = useYouTube();

  /** « Ma chaîne YouTube » : réservé aux comptes connectés, comme les autres fonctions d'IA. */
  const openChannel = () => {
    if (authStatus !== "signed-in") return requireAccount(t.youtube.needAccount);
    youtube.openYouTube();
  };

  const [files, setFiles] = useState<File[]>([]);
  const [links, setLinks] = useState<LinkItem[]>([]);
  const [text, setText] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menu = usePresence(menuOpen);
  const [dragOver, setDragOver] = useState(false);
  const [sampleLoading, setSampleLoading] = useState(false);
  const [canPickFolder, setCanPickFolder] = useState(false);
  const [wide, setWide] = useState(true);
  /** Fichiers rattachés à une vidéo YouTube (clé : fileKey). */
  const [linked, setLinked] = useState<Record<string, LinkedVideo>>({});
  const ytFileInput = useRef<HTMLInputElement>(null);
  /** Vidéo YouTube dont on attend le fichier téléchargé. */
  const attachFor = useRef<LinkItem | null>(null);

  const filesRef = useRef(files);
  filesRef.current = files;
  const linksRef = useRef(links);
  linksRef.current = links;
  const checks = useRef(new Map<string, AbortController>());
  const captionCtrls = useRef(new Map<string, AbortController>());
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const plusButton = useRef<HTMLButtonElement>(null);
  /** Analyse en cours de lancement : évite un double départ (Entrée et clic rapprochés). */
  const submitting = useRef(false);
  // « / » n'importe où sur la page : on revient au champ d'import (convention YouTube, GitHub).
  useShortcuts({
    focusImport: () => {
      const el = textarea.current;
      if (!el || el.disabled) return false;
      el.focus();
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
    },
  });
  const menuRef = useRef<HTMLDivElement>(null);

  // Capacités du navigateur (connues seulement côté navigateur).
  useEffect(() => {
    const input = document.createElement("input");
    setCanPickFolder("webkitdirectory" in input && !window.matchMedia("(pointer: coarse)").matches);
    const mq = window.matchMedia("(min-width: 640px)");
    const update = () => setWide(mq.matches);
    update();
    mq.addEventListener("change", update);
    const pending = checks.current;
    return () => {
      mq.removeEventListener("change", update);
      pending.forEach((ctrl) => ctrl.abort());
    };
  }, []);


  // L'attribut « dossier » n'existe pas dans React : on le pose à la main.
  useEffect(() => {
    folderInput.current?.setAttribute("webkitdirectory", "");
  }, [canPickFolder]);

  // Le champ grandit avec son contenu (6 lignes maximum).
  useEffect(() => {
    const el = textarea.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text, wide]);

  // Menu « + » : fermeture au clic à côté ou avec Échap, focus sur le premier choix.
  useEffect(() => {
    if (!menuOpen) return;
    if (youtube.available && authStatus === "signed-in") preloadGoogle();
    const items = () => Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    items()[0]?.focus();
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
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
  }, [menuOpen, youtube.available, authStatus]);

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
    // Retour au champ : Entrée lance aussitôt l'analyse, comme on envoie un message.
    // (Pas sur écran tactile : le clavier s'ouvrirait.)
    if (r.files.length > 0 && !window.matchMedia("(pointer: coarse)").matches) {
      requestAnimationFrame(() => textarea.current?.focus({ preventScroll: true }));
    }
  };

  const removeFile = (file: File) => {
    const next = filesRef.current.filter((f) => f !== file);
    filesRef.current = next;
    setFiles(next);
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

  // ---------- Liens YouTube ----------

  const update = (id: string, change: Partial<LinkItem>) => {
    const next = linksRef.current.map((item) => (item.link.id === id ? { ...item, ...change } : item));
    linksRef.current = next;
    setLinks(next);
  };

  /** Vidéo de la chaîne connectée ? (1 unité de quota YouTube ; sans chaîne connectée : rien) */
  const checkOwner = (link: YouTubeLink, signal: AbortSignal) =>
    youtube
      .checkOwnership(link.id, signal)
      .then((owner) => update(link.id, { owner }))
      .catch(() => {
        /* vérification annulée : le lien a été retiré */
      });

  const check = (link: YouTubeLink, knownOwner?: ChannelVideo) => {
    const ctrl = new AbortController();
    checks.current.set(link.id, ctrl);
    const info = fetchYouTubeInfo(link, ctrl.signal)
      .then((found) => update(link.id, { info: found }))
      .catch(() => {
        /* vérification annulée : le lien a été retiré */
      });
    const owner = knownOwner ? Promise.resolve() : checkOwner(link, ctrl.signal);
    void Promise.all([info, owner]).finally(() => {
      if (checks.current.get(link.id) === ctrl) checks.current.delete(link.id);
    });
  };

  /**
   * Ajoute les liens trouvés ; renvoie le nombre de doublons écartés.
   * `own` : vidéos déjà reconnues comme étant de la chaîne (choisies dans « Ma chaîne YouTube »).
   */
  const addLinks = (found: YouTubeLink[], own?: Map<string, ChannelVideo>): number => {
    const known = new Set(linksRef.current.map((l) => l.link.id));
    const fresh: YouTubeLink[] = [];
    let duplicates = 0;
    for (const link of found) {
      if (known.has(link.id)) duplicates++;
      else {
        known.add(link.id);
        fresh.push(link);
      }
    }
    if (fresh.length) {
      const next = [
        ...linksRef.current,
        ...fresh.map((link): LinkItem => {
          const video = own?.get(link.id);
          return { link, info: null, owner: video ? { kind: "own", video } : null, captions: null };
        }),
      ];
      linksRef.current = next;
      setLinks(next);
      fresh.forEach((link) => check(link, own?.get(link.id)));
    }
    return duplicates;
  };

  // Vidéos choisies dans « Ma chaîne YouTube » › Analyser : elles arrivent ici comme des liens collés.
  const { queued, clearQueued } = youtube;
  useEffect(() => {
    if (queued.length === 0) return;
    const own = new Map(queued.map((v) => [v.id, v]));
    const found = queued.map((v) => parseYouTubeUrl(`https://www.youtube.com/watch?v=${v.id}`)).filter((l): l is YouTubeLink => l !== null);
    clearQueued();
    const duplicates = addLinks(found, own);
    setNotice(duplicates ? { kind: "info", text: tx.duplicateLink } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- addLinks lit l'état par des références
  }, [queued, clearQueued]);

  // Chaîne (re)connectée : on vérifie à nouveau les liens qui n'avaient pas pu l'être.
  const youtubeConnected = youtube.status === "connected";
  useEffect(() => {
    if (!youtubeConnected) return;
    for (const item of linksRef.current) {
      const kind = item.owner?.kind;
      if (kind !== "none" && kind !== "expired" && kind !== "error") continue;
      update(item.link.id, { owner: null });
      const ctrl = new AbortController();
      checks.current.set(item.link.id, ctrl);
      void checkOwner(item.link, ctrl.signal).finally(() => {
        if (checks.current.get(item.link.id) === ctrl) checks.current.delete(item.link.id);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- même raison
  }, [youtubeConnected]);

  const removeLink = (id: string) => {
    checks.current.get(id)?.abort();
    captionCtrls.current.get(id)?.abort();
    const next = linksRef.current.filter((l) => l.link.id !== id);
    linksRef.current = next;
    setLinks(next);
  };

  /** Le fichier téléchargé depuis YouTube Studio remplace le lien, en gardant le titre YouTube. */
  const attachDownloaded = (item: LinkItem, file: File | undefined) => {
    if (!file) return;
    if (!isVideoFile(file)) {
      setNotice({ kind: "error", text: tx.notVideo(1) });
      return;
    }
    addFiles([file]);
    if (item.owner?.kind === "own") {
      const title = item.owner.video.title;
      setLinked((map) => ({ ...map, [fileKey(file)]: { title, author: youtube.channel?.title ?? "" } }));
    } else if (item.info?.status === "ok") {
      const { title, author } = item.info;
      setLinked((map) => ({ ...map, [fileKey(file)]: { title, author } }));
    }
    removeLink(item.link.id);
  };

  const chooseDownloaded = async (item: LinkItem) => {
    attachFor.current = item;
    if (!canPickFiles()) return ytFileInput.current?.click();
    try {
      const picked = await pickVideoFiles(false);
      if (picked) attachDownloaded(item, picked[0]);
    } catch (e) {
      console.error(e);
      ytFileInput.current?.click();
    }
  };

  /** Transforme les liens du texte en éléments ; le texte libre reste dans le champ. */
  const processText = (raw: string, explicit = false) => {
    const { links: found, rejected, rest } = extractLinks(raw);
    if (found.length === 0 && rejected.length === 0) {
      if (explicit && raw.trim()) setNotice({ kind: "info", text: tx.plainText });
      return;
    }
    const duplicates = addLinks(found);
    setText(rest);
    if (rejected.length) {
      setNotice({ kind: "error", text: rejected[0].reason === "not-a-video" ? tx.notAVideo : tx.notYoutube });
    } else if (duplicates) {
      setNotice({ kind: "info", text: tx.duplicateLink });
    } else {
      setNotice(null);
    }
  };

  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const pastedFiles = Array.from(e.clipboardData.files);
    if (pastedFiles.length) {
      e.preventDefault();
      addFiles(pastedFiles);
      return;
    }
    const pasted = e.clipboardData.getData("text");
    const { links: found, rejected } = extractLinks(pasted);
    if (found.length || rejected.length) {
      e.preventDefault();
      processText(text.trim() ? `${text} ${pasted}` : pasted);
    }
  };

  /**
   * Entrée dans le champ : un lien YouTube saisi est ajouté ; sinon, si une vidéo est jointe,
   * l'analyse se lance (comme on envoie un message). Maj + Entrée : nouvelle ligne.
   */
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (e.repeat) return;
    const found = text.trim() ? extractLinks(text) : null;
    if (found && (found.links.length || found.rejected.length)) processText(text, true);
    else if (canSubmit) void submit();
    else if (text.trim()) processText(text, true);
  };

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

  const accepts = (e: DragEvent) =>
    e.dataTransfer.types.includes("Files") || e.dataTransfer.types.includes("text/uri-list");

  const onDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    if (running) return;
    const data = e.dataTransfer;
    if (data.types.includes("Files")) {
      // Accès aux fichiers déposés (Chrome, Edge), pour rouvrir le montage plus tard sans réimport.
      // À demander tout de suite : le navigateur ne le donne plus après la première attente.
      const handles = handlesFromDrop(data.items);
      const fromFolder = Array.from(data.items ?? []).some((i) => i.webkitGetAsEntry?.()?.isDirectory);
      addFiles(await collectDroppedFiles(data), fromFolder);
      void rememberDroppedHandles(handles);
    } else {
      processText(data.getData("text/uri-list") || data.getData("text/plain"), true);
    }
  };

  // ---------- Analyse ----------

  /**
   * Vidéos de la chaîne connectée, sans fichier joint : « Analyser » récupère leurs sous-titres
   * (étape 6.4, environ 250 unités de quota par vidéo, puis gardés dans ce navigateur).
   * L'analyse des moments à partir de ces sous-titres arrive à l'étape 6.5.
   */
  const ownLinks = links.filter((l) => l.owner?.kind === "own");
  const captionsLoading = links.some((l) => l.captions?.kind === "loading");
  const canFetchCaptions = files.length === 0 && ownLinks.length > 0 && !captionsLoading;
  const canSubmit = (files.length > 0 || canFetchCaptions) && !running && !busy && !sampleLoading;

  const prepareCaptions = async () => {
    let ready = 0;
    // Une vidéo après l'autre : le quota de YouTube est partagé par tout le site.
    for (const item of linksRef.current.filter((l) => l.owner?.kind === "own")) {
      if (!linksRef.current.some((l) => l.link.id === item.link.id)) continue; // retiré entre-temps
      if (item.captions?.kind === "ready") {
        ready++;
        continue;
      }
      const ctrl = new AbortController();
      captionCtrls.current.set(item.link.id, ctrl);
      update(item.link.id, { captions: { kind: "loading" } });
      try {
        const result = await youtube.fetchCaptions(item.link.id, ctrl.signal);
        update(item.link.id, { captions: result });
        if (result.kind === "ready") ready++;
        if (result.kind === "expired") break; // un seul « Reprendre l'accès » suffit
      } catch {
        /* lien retiré pendant la récupération */
      } finally {
        captionCtrls.current.delete(item.link.id);
      }
    }
    if (ready > 0) setNotice({ kind: "info", text: tx.captionsReadyNext });
  };

  const submit = async () => {
    if (!canSubmit || submitting.current) return;
    if (files.length === 0) {
      submitting.current = true;
      setNotice(null);
      try {
        await prepareCaptions();
      } finally {
        submitting.current = false;
      }
      return;
    }
    submitting.current = true;
    setNotice(null);
    const titles = new Map(Object.entries(linked).map(([key, v]) => [key, v.title]));
    let result: Awaited<ReturnType<typeof analyze>>;
    try {
      result = await analyze(files, titles);
    } finally {
      submitting.current = false;
    }
    if (!result) return;
    if (result.status === "error") {
      setNotice({ kind: "error", text: result.message });
      return;
    }
    setFiles([]);
    setLinked({});
    if (result.destination !== pathname) router.push(result.destination);
  };

  // Entrée ailleurs que dans le champ (après avoir choisi un fichier, le focus est sur la page ou
  // sur « + ») : lance aussi l'analyse quand une vidéo est jointe. Les autres boutons et champs
  // gardent leur comportement (retirer une vidéo, liens…).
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
  const hasItems = files.length > 0 || links.length > 0;
  const hint: Notice | null =
    notice ??
    (busy
      ? { kind: "info", text: tx.busyExport }
      : links.some((l) => l.info?.status === "ok" || l.owner?.kind === "own") || links.length === 0 || files.length > 0
        ? null // le guide YouTube, sous la barre, explique quoi faire
        : { kind: "info", text: tx.onlyLinks });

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
    <div className="w-full">
      <div
        onDragEnter={(e) => accepts(e) && (e.preventDefault(), setDragOver(true))}
        onDragOver={(e) => accepts(e) && e.preventDefault()}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
        }}
        onDrop={onDrop}
        className={`relative rounded-[22px] border transition-[border-color,box-shadow] ${c.box}`}
      >
        {dragOver && (
          <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center rounded-[22px] border-2 border-dashed border-accent bg-accent/10 backdrop-blur-[1px] animate-fade-in px-4 text-center text-sm font-semibold text-accent">
            {tx.dropHere}
          </div>
        )}

        {hasItems && (
          <ul aria-label={tx.added} className="flex max-h-48 flex-wrap gap-2 overflow-y-auto px-3 pt-3">
            {files.map((f) => {
              const yt = linked[fileKey(f)];
              return (
                <Chip
                  key={`${f.name}|${f.size}|${f.lastModified}`}
                  visual={
                    <span className={`grid h-9 w-9 place-items-center rounded-lg ${c.chipIcon}`}>
                      <IconFilm />
                    </span>
                  }
                  title={yt?.title ?? f.name}
                  subtitle={yt ? `${tx.youtubeLinked(yt.author)} · ${formatBytes(f.size)}` : formatBytes(f.size)}
                  removeLabel={tx.remove(yt?.title ?? f.name)}
                  onRemove={running ? undefined : () => removeFile(f)}
                />
              );
            })}
            {links.map(({ link, info, owner }) => {
              const own = owner?.kind === "own" ? owner.video : null;
              const name = own?.title ?? (info?.status === "ok" ? info.title : link.url.replace("https://www.", ""));
              return (
              <Chip
                key={link.id}
                visual={
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={youtubeThumbnail(link.id)}
                    alt=""
                    onError={(e) => (e.currentTarget.style.visibility = "hidden")}
                    className="h-9 w-16 rounded-lg bg-black/10 object-cover"
                  />
                }
                title={name}
                subtitle={
                  own ? (
                    <span className="text-accent">
                      {[tx.youtubeYours, own.duration > 0 ? formatTime(own.duration, false) : "", t.youtube.privacy[own.privacy]]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  ) : info === null || owner === null ? (
                    <span className="flex items-center gap-1">
                      <IconSpinner className="h-3 w-3" /> {tx.youtubeChecking}
                    </span>
                  ) : info.status === "ok" ? (
                    `YouTube${info.author ? ` · ${info.author}` : ""}`
                  ) : info.status === "unavailable" ? (
                    <span className={c.error}>{info.reason === "private" ? tx.youtubePrivate : tx.youtubeNotFound}</span>
                  ) : (
                    tx.youtubeOffline
                  )
                }
                removeLabel={tx.remove(name)}
                onRemove={() => removeLink(link.id)}
              />
              );
            })}
          </ul>
        )}

        <label htmlFor="composer-input" className="sr-only">
          {tx.placeholder}
        </label>
        <textarea
          id="composer-input"
          ref={textarea}
          aria-keyshortcuts="/"
          rows={1}
          value={text}
          onChange={(e) => {
            const v = e.target.value;
            setText(v);
            if (/\s$/.test(v)) {
              const r = extractLinks(v);
              if (r.links.length || r.rejected.length) processText(v);
            }
          }}
          onPaste={onPaste}
          onKeyDown={onKeyDown}
          onBlur={() => text.trim() && processText(text)}
          placeholder={wide ? tx.placeholder : tx.placeholderShort}
          className={`block w-full resize-none bg-transparent px-5 pb-2 pt-4 text-base leading-relaxed outline-none ${c.text}`}
        />

        <div className="flex items-center gap-2 px-3 pb-3">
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
              className={`grid h-9 w-9 place-items-center rounded-full border transition-[background-color,border-color,transform] active:scale-95 disabled:opacity-40 ${c.plus}`}
            >
              <IconPlus className={`h-5 w-5 transition-transform duration-200 ${menuOpen ? "rotate-45" : ""}`} />
            </button>
            {menu.mounted && (
              <div
                role="menu"
                aria-label={tx.add}
                className={`absolute left-0 top-full z-30 mt-2 w-64 origin-top-left rounded-2xl border p-1.5 ${
                  menu.leaving ? "pointer-events-none animate-pop-out" : "animate-pop-in"
                } ${c.menu}`}
              >
                {menuItem(<IconFilm className="h-5 w-5" />, tx.addFiles, tx.addFilesHint, () => void chooseFiles())}
                {canPickFolder &&
                  menuItem(<IconFolder />, tx.addFolder, tx.addFolderHint, () => void chooseFolder())}
                {menuItem(<IconPlay />, tx.addSample, tx.addSampleHint, () => void addSample())}
                {youtube.available &&
                  menuItem(
                    <IconChannel className="h-5 w-5" />,
                    youtube.channel ? t.youtube.menu : t.youtube.menuConnect,
                    youtube.channel?.title ?? t.youtube.menuHint,
                    openChannel,
                  )}
              </div>
            )}
          </div>

          <p className={`hidden min-w-0 flex-1 truncate text-xs sm:block ${c.dim}`}>
            {sampleLoading
              ? tx.sampleLoading
              : files.length > 0
                ? `${tx.videoCount(files.length)} · ${formatBytes(totalBytes)}`
                : null}
          </p>

          <button
            type="button"
            onClick={() => void submit()}
            disabled={!canSubmit}
            aria-busy={running || captionsLoading}
            title={running ? undefined : tx.submitTitle}
            className={button("primary", "md", "ml-auto min-w-[6.5rem]")}
          >
            {captionsLoading ? (
              <>
                <IconSpinner />
                {tx.captionsLoading}
              </>
            ) : running && progress ? (
              <>
                <IconSpinner />
                {tx.analyzing(progress.done, progress.total)}
              </>
            ) : (
              tx.submit
            )}
          </button>
        </div>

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
        <input
          ref={ytFileInput}
          type="file"
          accept={VIDEO_ACCEPT}
          className="hidden"
          onChange={(e) => {
            if (attachFor.current) attachDownloaded(attachFor.current, e.target.files?.[0]);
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

      <div className="mt-3 space-y-1 px-3 text-left text-[13px] leading-relaxed" aria-live="polite">
        {hint && (
          <p role={hint.kind === "error" ? "alert" : "status"} className={hint.kind === "error" ? c.error : c.info}>
            {hint.text}
          </p>
        )}
        {links.map((item) => (
          <YouTubeGuide key={item.link.id} item={item} onAttach={() => void chooseDownloaded(item)} />
        ))}
      </div>
    </div>
  );
}

function Chip({
  visual,
  title,
  subtitle,
  removeLabel,
  onRemove,
}: {
  visual: ReactNode;
  title: string;
  subtitle: ReactNode;
  removeLabel: string;
  onRemove?: () => void;
}) {
  return (
    <li className={`flex max-w-full items-center gap-2.5 rounded-xl border py-1.5 pl-1.5 pr-1 animate-pop-in ${c.chip}`}>
      <span className="shrink-0">{visual}</span>
      <span className="min-w-0">
        <span className="block max-w-[13rem] truncate text-sm font-medium text-fg" title={title}>
          {title}
        </span>
        <span className={`block max-w-[13rem] truncate text-xs ${c.dim}`}>{subtitle}</span>
      </span>
      <button
        type="button"
        aria-label={removeLabel}
        title={removeLabel}
        onClick={onRemove}
        disabled={!onRemove}
        className={iconButton("sm", "rounded-full")}
      >
        <IconClose className="h-3.5 w-3.5" />
      </button>
    </li>
  );
}

/**
 * Sous la barre, pour chaque lien YouTube : pourquoi la vidéo ne peut pas être récupérée
 * automatiquement, et le parcours conforme (YouTube Studio, puis ajout du fichier).
 * Vidéo de la chaîne connectée : elle est reconnue (étape 6.3) ; l'analyse par ses sous-titres
 * arrive à l'étape 6.4. Accès expiré : « Reprendre l'accès » pour vérifier si elle est à vous.
 */
function YouTubeGuide({ item, onAttach }: { item: LinkItem; onAttach: () => void }) {
  const { link, info, owner } = item;
  const youtube = useYouTube();
  if (!info || !owner) return null;
  const action = "font-semibold text-fg underline underline-offset-4 hover:text-accent";
  const studio = (
    <>
      <a href={youtubeStudioUrl(link.id)} target="_blank" rel="noopener noreferrer" className={action}>
        {tx.youtubeOpenStudio}
      </a>{" "}
      ({tx.youtubeStudioSteps}{" "}
      <button type="button" onClick={onAttach} className={action}>
        {tx.youtubeAddDownloaded}
      </button>
      )
    </>
  );

  if (owner.kind === "own") {
    return (
      <div className="rounded-xl border border-accent/30 bg-surface/60 px-3 py-2.5 animate-fade-in">
        <p className="truncate font-medium text-fg" title={owner.video.title}>
          {owner.video.title}
        </p>
        <CaptionsStatus item={item} />
        <p className={`text-xs ${c.dim}`}>
          {tx.youtubeOwnMeanwhile} {studio}.
        </p>
      </div>
    );
  }

  const reconnect =
    owner.kind === "expired" ? (
      <p className={c.info}>
        {tx.youtubeMaybeYours(youtube.channel?.title ?? "")}{" "}
        <button type="button" onClick={() => void youtube.connect()} disabled={youtube.status === "connecting"} className={action}>
          {t.youtube.reconnect}
        </button>
      </p>
    ) : owner.kind === "error" ? (
      <p className={`text-xs ${c.dim}`}>{owner.message}</p>
    ) : null;

  if (info.status === "network-error")
    return (
      <>
        <p className={c.info}>{tx.youtubeOffline}</p>
        {reconnect}
      </>
    );
  if (info.status === "unavailable")
    return (
      <>
        <p className={c.error}>{tx.youtubeUnavailableHelp}</p>
        {reconnect}
      </>
    );
  return (
    <div className="rounded-xl border border-line bg-surface/60 px-3 py-2.5 animate-fade-in">
      <p className="truncate font-medium text-fg" title={info.title}>
        {info.title}
      </p>
      <p className={c.info}>{tx.youtubeWhy}</p>
      {reconnect}
      <p className={c.info}>
        {tx.youtubeOwn} {studio}.
      </p>
      <p className={`text-xs ${c.dim}`}>
        {owner.kind === "none" && youtube.available ? tx.youtubeConnectTip : tx.youtubeOther}
      </p>
    </div>
  );
}

/** Vidéo de la chaîne : où en sont ses sous-titres (étape 6.4). */
function CaptionsStatus({ item }: { item: LinkItem }) {
  const youtube = useYouTube();
  const captions = item.captions;
  const action = "font-semibold text-fg underline underline-offset-4 hover:text-accent";
  if (!captions) return <p className={c.info}>{tx.captionsIdle(youtube.channel?.title ?? "")}</p>;
  switch (captions.kind) {
    case "loading":
      return (
        <p className={`flex items-center gap-1.5 ${c.info}`}>
          <IconSpinner className="h-3 w-3" /> {tx.captionsLoadingLong}
        </p>
      );
    case "ready": {
      const { transcript, source, cached } = captions;
      const words = transcript.words.length.toLocaleString(uiLocale());
      return <p className="text-fg">{tx.captionsReady(transcript.language, source, words, cached)}</p>;
    }
    case "none":
      return <p className={c.error}>{tx.captionsNone}</p>;
    case "forbidden":
      return (
        <p className={c.error}>
          {tx.captionsForbidden}{" "}
          <a
            href={`https://studio.youtube.com/video/${item.link.id}/translations`}
            target="_blank"
            rel="noopener noreferrer"
            className={action}
          >
            {tx.captionsOpenStudio}
          </a>
        </p>
      );
    case "empty":
      return <p className={c.error}>{tx.captionsEmpty}</p>;
    case "expired":
      return (
        <p className={c.info}>
          {tx.captionsExpired}{" "}
          <button type="button" onClick={() => void youtube.connect()} disabled={youtube.status === "connecting"} className={action}>
            {t.youtube.reconnect}
          </button>
        </p>
      );
    case "error":
      return <p className={c.error}>{captions.message}</p>;
  }
}
