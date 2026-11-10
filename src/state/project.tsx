"use client";

/**
 * État du projet en cours, partagé par l'accueil (import) et les pages Monter et Exporter.
 *
 * - Les données vivent dans un « reducer » : une seule fonction décrit
 *   chaque changement possible (ouvrir une vidéo, ajouter un extrait…).
 *   Ajouter un comportement = ajouter une action, sans toucher aux pages.
 * - Les effets (adresses temporaires des fichiers, exports) sont gérés
 *   dans le fournisseur, pour continuer quand on change de page.
 * - La vidéo reste en mémoire du navigateur : un rechargement de la page la
 *   fait oublier (elle n'est jamais envoyée sur un serveur).
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  MIN_CLIP_SECONDS,
  clamp,
  createClip,
  validateClip,
  overlapError,
  freeSlot,
  needsAutoMontage,
  type AspectRatio,
  type Clip,
  EXPORT_RESOLUTION,
} from "@/lib/edit-plan";
import type { LanguageChoice } from "@/lib/languages";
import type { VideoInfo } from "@/lib/video/probe";
import { perPercent } from "@/lib/async";
import { keepScreenAwake } from "@/lib/video/capabilities";
import { ExportError, exportClip } from "@/lib/video/export-clip";
import { allowedSubtitles, karaokeAllowed } from "@/lib/offer";
import { autoMontage } from "@/lib/montage/engine";
import { recordClipExported } from "@/lib/visit-history";
import { useAuth } from "@/state/auth";
import { deleteProjects, fetchProjects, saveProjects } from "@/lib/cloud-projects";
import {
  cleanTitle,
  clearLocalProjects,
  findMatching,
  readLocalProjects,
  removeProject,
  upsertProject,
  projectTitle,
  type ProjectRecord,
} from "@/lib/project-history";

/** Durée proposée par défaut pour un nouvel extrait, en secondes. */
export const DEFAULT_CLIP_SECONDS = 30;

export interface Source {
  file: File;
  url: string;
  info: VideoInfo;
}

/** Vidéo passée par « Analyser les vidéos » : lisible (avec ses infos) ou refusée (avec la raison). */
export type ImportedVideo = { id: string; key: string; file: File; /** Nom choisi par l'utilisateur. */ title?: string } & (
  | { status: "ok"; info: VideoInfo }
  | { status: "error"; message: string }
);

export type ExportState =
  | { status: "running"; progress: number }
  | {
      status: "done";
      url: string;
      fileName: string;
      bytes: number;
      width: number;
      height: number;
      warnings: string[];
    }
  | { status: "error"; message: string };

export interface ProjectState {
  source: Source | null;
  /** Identifiant du projet dans l'historique (null si aucune vidéo ouverte). */
  projectId: string | null;
  /** Projet de l'historique que l'utilisateur veut reprendre (il doit resélectionner la vidéo). */
  pendingResumeId: string | null;
  /** Pourquoi la vidéo n'a pas pu être rouverte toute seule (affiché avec la solution). */
  pendingResumeReason: string | null;
  /** Toujours « auto » : la langue de la vidéo sera détectée automatiquement. */
  language: LanguageChoice;
  /** Format des nouveaux extraits ; il se change ensuite dans le montage, extrait par extrait. */
  defaultAspect: AspectRatio;
  clips: Clip[];
  /** Extrait en cours de réglage, pas encore ajouté à la liste. */
  draft: Clip | null;
  /** Extrait sélectionné dans la liste (null = on règle le brouillon). */
  activeId: string | null;
  exports: Record<string, ExportState>;
  /** Dernière modification refusée (chevauchement) : message affiché sous les horaires. */
  notice: { id: number; text: string } | null;
}

const initialState: ProjectState = {
  source: null,
  projectId: null,
  pendingResumeId: null,
  pendingResumeReason: null,
  language: "auto",
  defaultAspect: "9:16",
  clips: [],
  draft: null,
  activeId: null,
  exports: {},
  notice: null,
};

function newProjectId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

type Action =
  | { type: "open"; source: Source; restore: ProjectRecord | null }
  | { type: "close" }
  | { type: "setPendingResume"; id: string | null; reason?: string | null }
  | { type: "updateActive"; patch: Partial<Clip> }
  | { type: "addDraft" }
  | { type: "addClip"; clip: Clip; select?: boolean }
  | { type: "removeClip"; id: string }
  | { type: "setComposition"; id: string; composition: Clip["composition"] }
  /** Offre sans karaoké : les sous-titres karaoké passent en style classique. */
  | { type: "withoutKaraoke" }
  | { type: "select"; id: string | null }
  | { type: "setExport"; id: string; state: ExportState | null };

function withoutKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  const copy = { ...record };
  delete copy[key];
  return copy;
}

/** Refus d'une modification : on garde l'état et on explique pourquoi. */
function refuse(state: ProjectState, text: string): ProjectState {
  return { ...state, notice: { id: (state.notice?.id ?? 0) + 1, text } };
}

/** Nouvel extrait proposé : dans un passage libre (jamais sur un extrait existant). */
function nextDraft(clips: Clip[], from: number, duration: number, aspect: AspectRatio): Clip {
  const slot = freeSlot(clips, from, DEFAULT_CLIP_SECONDS, duration);
  return slot
    ? createClip(slot.start, slot.end, aspect)
    : createClip(from, Math.min(from + DEFAULT_CLIP_SECONDS, duration), aspect);
}

function reducer(state: ProjectState, action: Action): ProjectState {
  const duration = state.source?.info.duration ?? 0;
  switch (action.type) {
    case "open": {
      const d = action.source.info.duration;
      const r = action.restore;
      // Fichier déjà connu de l'historique : on restaure ses extraits et réglages.
      // Format de sortie unique : 9:16 (les anciens clips 1:1 ou 16:9 passent en 9:16).
      const aspect: AspectRatio = "9:16";
      const clips = r
        ? r.clips.filter((c) => c.end <= d + 0.001).map((c) => (c.aspect === "9:16" ? c : { ...c, aspect }))
        : [];
      return {
        ...state,
        source: action.source,
        projectId: r?.id ?? newProjectId(),
        pendingResumeId: null,
        pendingResumeReason: null,
        defaultAspect: aspect,
        clips,
        activeId: null,
        exports: {},
        notice: null,
        draft: nextDraft(clips, 0, d, aspect),
      };
    }
    case "close":
      return {
        ...state,
        source: null,
        projectId: null,
        clips: [],
        draft: null,
        activeId: null,
        exports: {},
      };
    case "setPendingResume":
      return { ...state, pendingResumeId: action.id, pendingResumeReason: action.id ? (action.reason ?? null) : null };
    case "updateActive": {
      const active = state.activeId
        ? state.clips.find((c) => c.id === state.activeId)
        : state.draft;
      if (!active) return state;
      const next: Clip = { ...active, ...action.patch };
      next.start = clamp(next.start, 0, duration);
      next.end = clamp(next.end, 0, duration);
      if (state.activeId) {
        const id = state.activeId;
        // Un extrait existant ne peut pas venir chevaucher un autre : modification refusée.
        const overlap = overlapError(next, state.clips);
        if (overlap) return refuse(state, `Modification refusée : ${overlap.charAt(0).toLowerCase()}${overlap.slice(1)}`);
        return {
          ...state,
          notice: null,
          clips: state.clips.map((c) => (c.id === id ? next : c)),
          // Le clip a changé : son ancien export n'est plus valable.
          exports: state.exports[id]?.status === "running" ? state.exports : withoutKey(state.exports, id),
        };
      }
      // Le brouillon peut passer sur un extrait (il n'est pas encore ajouté) : l'erreur s'affiche.
      return { ...state, notice: null, draft: next };
    }
    case "addClip": {
      if (validateClip(action.clip, duration).length > 0) return state;
      const overlap = overlapError(action.clip, state.clips);
      if (overlap) return refuse(state, overlap);
      const clips = [...state.clips, action.clip];
      return {
        ...state,
        clips,
        notice: null,
        // Le dernier extrait ajouté est sélectionné (le brouillon reste visible, plus loin).
        activeId: action.select === false ? state.activeId : action.clip.id,
        // Le nouvel extrait proposé ne doit pas tomber sur celui qu'on vient d'ajouter.
        draft:
          state.draft && overlapError(state.draft, clips)
            ? nextDraft(clips, state.draft.start, duration, state.draft.aspect)
            : state.draft,
      };
    }
    case "addDraft": {
      const draft = state.draft;
      if (!draft || validateClip(draft, duration).length > 0) return state;
      if (overlapError(draft, state.clips)) return state; // bouton désactivé : message déjà affiché
      const next = nextDraft([...state.clips, draft], draft.end, duration, draft.aspect);
      // Le nouvel extrait garde la position du cadre, mais ni les points de cadrage ni l'accroche.
      next.framing = { mode: draft.framing.mode, x: draft.framing.x, y: draft.framing.y };
      // L'extrait ajouté est sélectionné ; le brouillon (zone en pointillés) se décale dans le
      // passage libre suivant et reste visible pour ajouter le prochain.
      return { ...state, clips: [...state.clips, draft], draft: next, activeId: draft.id, notice: null };
    }
    case "withoutKaraoke": {
      const fix = (c: Clip): Clip => (c.subtitles?.style === "karaoke" ? { ...c, subtitles: allowedSubtitles(c.subtitles, false) } : c);
      if (!state.clips.some((c) => c.subtitles?.style === "karaoke") && state.draft?.subtitles?.style !== "karaoke") return state;
      return { ...state, clips: state.clips.map(fix), draft: state.draft ? fix(state.draft) : state.draft };
    }
    case "setComposition":
      // Montage automatique ajouté à un extrait existant (sortie 9:16).
      return {
        ...state,
        clips: state.clips.map((c) =>
          c.id === action.id ? { ...c, aspect: "9:16" as const, composition: action.composition } : c,
        ),
      };
    case "removeClip":
      return {
        ...state,
        clips: state.clips.filter((c) => c.id !== action.id),
        activeId: state.activeId === action.id ? null : state.activeId,
        exports: withoutKey(state.exports, action.id),
      };
    case "select":
      return { ...state, activeId: action.id, notice: null };
    case "setExport":
      return {
        ...state,
        exports: action.state
          ? { ...state.exports, [action.id]: action.state }
          : withoutKey(state.exports, action.id),
      };
  }
}

interface ProjectContextValue {
  state: ProjectState;
  /** Extrait actuellement réglé (sélectionné ou brouillon). */
  activeClip: Clip | null;
  /** Numéro de l'extrait sélectionné (1, 2…) ou null pour le brouillon. */
  activeNumber: number | null;
  activeErrors: string[];
  /** Un export est en cours. */
  busy: boolean;
  open: (source: Omit<Source, "url">) => void;
  close: () => void;
  updateActive: (patch: Partial<Clip>) => void;
  addDraft: () => void;
  /** Ajoute un extrait déjà réglé (ex. : un moment proposé par l'IA), refusé s'il en chevauche un autre. */
  addClip: (clip: Clip, options?: { select?: boolean }) => void;
  removeClip: (id: string) => void;
  /** Montage automatique d'un extrait de la liste (sans changer l'extrait sélectionné). */
  setComposition: (id: string, composition: Clip["composition"]) => void;
  select: (id: string | null) => void;
  /** Exporte un clip ; renvoie l'état final. */
  exportOne: (id: string) => Promise<ExportState | null>;
  exportAll: () => Promise<void>;
  cancelExport: (id: string) => void;
  /** Projets du compte, du plus récent au plus ancien (vide sans compte). */
  history: ProjectRecord[];
  /** État de l'envoi de l'historique sur le compte. */
  historySync: HistorySync;
  /** Projet de l'historique en attente de reprise (vidéo à resélectionner). */
  pendingResume: ProjectRecord | null;
  /** Raison affichée avec le projet à reprendre (vidéo introuvable, accès refusé…). */
  pendingResumeReason: string | null;
  setPendingResume: (id: string | null, reason?: string | null) => void;
  deleteFromHistory: (id: string) => void;
  /** Vidéos analysées pendant cette visite (gardées en mémoire, jamais envoyées). */
  imports: ImportedVideo[];
  /** Ajoute des vidéos analysées ; une vidéo déjà présente est remplacée. */
  addImports: (videos: ImportedVideo[]) => void;
  removeImport: (id: string) => void;
  rename: (target: { kind: "project" | "import"; id: string }, title: string) => void;
  /** Nom affiché du projet ouvert (nom choisi, sinon nom du fichier). */
  currentTitle: string | null;
}

export type HistorySync = "ok" | "loading" | "error";

const ProjectContext = createContext<ProjectContextValue | null>(null);

export function ProjectProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const stateRef = useRef(state);
  stateRef.current = state;
  const controllers = useRef(new Map<string, AbortController>());

  // ---------- Historique des projets (sur le compte ; sans compte, rien n'est gardé) ----------
  const { user, requireAccount, offer, refreshOffer } = useAuth();
  const offerRef = useRef(offer);
  offerRef.current = offer;
  const userId = user?.id ?? null;
  const userIdRef = useRef(userId);
  userIdRef.current = userId;
  const [history, setHistory] = useState<ProjectRecord[]>([]);
  const [historySync, setHistorySync] = useState<HistorySync>("ok");
  const historyRef = useRef(history);
  historyRef.current = history;

  /** Envoie une modification de l'historique au compte ; signale l'échec (hors ligne…) sans bloquer. */
  const sync = useCallback((owner: string, job: () => Promise<void>) => {
    job()
      .then(() => userIdRef.current === owner && setHistorySync("ok"))
      .catch((e) => {
        console.error(e);
        if (userIdRef.current === owner) setHistorySync("error");
      });
  }, []);

  useEffect(() => {
    historyRef.current = [];
    setHistory([]);
    if (!userId) {
      setHistorySync("ok");
      return;
    }
    let cancelled = false;
    setHistorySync("loading");
    (async () => {
      let list = await fetchProjects();
      // Ancien historique gardé dans ce navigateur : envoyé sur le compte, puis effacé d'ici.
      const local = readLocalProjects(userId).filter(
        (p) => !list.some((q) => q.id === p.id && q.updatedAt >= p.updatedAt),
      );
      if (local.length > 0) {
        await saveProjects(userId, local);
        clearLocalProjects(userId);
        for (const p of local) list = upsertProject(list, p);
      } else {
        clearLocalProjects(userId);
      }
      if (cancelled) return;
      // Garder ce qui a été enregistré pendant le chargement (projet ouvert juste avant).
      for (const p of historyRef.current) list = upsertProject(list, p);
      historyRef.current = list;
      setHistory(list);
      setHistorySync("ok");
    })().catch((e) => {
      console.error(e);
      if (!cancelled) setHistorySync("error");
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // Enregistre le projet ouvert dès qu'il a au moins un extrait, puis à chaque changement.
  // pendingSave permet d'enregistrer tout de suite quand on change de vidéo avant la fin du délai.
  const pendingSave = useRef<(() => void) | null>(null);
  const doneCount = Object.values(state.exports).filter((e) => e.status === "done").length;
  /** Montages de cette visite, en mémoire seulement : sans compte, passer d'une vidéo à l'autre ne perd rien. */
  const sessionProjects = useRef<ProjectRecord[]>([]);
  /** Vidéos importées (leur nom choisi passe au projet quand il est enregistré). */
  const importsRef = useRef<ImportedVideo[]>([]);
  useEffect(() => {
    pendingSave.current = null;
    const { source, projectId, clips, language, defaultAspect } = state;
    if (!source || !projectId) return;
    const importTitle = importsRef.current.find((v) => v.file === source.file)?.title;
    if (!userId) {
      const known = sessionProjects.current.find((p) => p.id === projectId);
      if (clips.length === 0 && !known) return;
      const now = Date.now();
      sessionProjects.current = upsertProject(sessionProjects.current, {
        id: projectId,
        name: source.file.name,
        title: known?.title ?? importTitle,
        size: source.file.size,
        duration: source.info.duration,
        language,
        defaultAspect,
        resolution: EXPORT_RESOLUTION,
        clips,
        exportedCount: doneCount,
        createdAt: now,
        updatedAt: now,
      });
      return;
    }
    const existing = historyRef.current.find((p) => p.id === projectId);
    if (!existing && clips.length === 0) return;
    const save = () => {
      pendingSave.current = null;
      const now = Date.now();
      const record: ProjectRecord = {
        id: projectId,
        name: source.file.name,
        title: existing ? existing.title : importTitle,
        size: source.file.size,
        duration: source.info.duration,
        language,
        defaultAspect,
        resolution: EXPORT_RESOLUTION,
        clips,
        exportedCount: Math.max(existing?.exportedCount ?? 0, doneCount),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      const next = upsertProject(historyRef.current, record);
      // Projets trop anciens retirés de la liste (au-delà du maximum) : retirés du compte aussi.
      const dropped = historyRef.current.filter((p) => !next.some((q) => q.id === p.id)).map((p) => p.id);
      historyRef.current = next; // à jour tout de suite pour la vidéo ouverte juste après
      setHistory(next);
      sync(userId, async () => {
        await saveProjects(userId, [record]);
        await deleteProjects(dropped);
      });
    };
    pendingSave.current = save;
    const timer = setTimeout(save, 400);
    return () => clearTimeout(timer);
    // On ne réagit qu'aux changements qui méritent d'être enregistrés.
  }, [
    state.source,
    state.projectId,
    state.clips,
    state.language,
    state.defaultAspect,
    doneCount,
    userId,
    sync,
  ]);

  const deleteFromHistory = useCallback((id: string) => {
    const owner = userIdRef.current;
    if (!owner) return;
    const next = removeProject(historyRef.current, id);
    historyRef.current = next;
    setHistory(next);
    sync(owner, () => deleteProjects([id]));
  }, [sync]);

  // Évite de perdre son travail par un rechargement ou une fermeture d'onglet accidentels.
  const hasWork =
    state.clips.length > 0 || Object.values(state.exports).some((e) => e.status === "running");
  useEffect(() => {
    if (!hasWork) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasWork]);

  /** Libère le fichier exporté d'un clip avant de l'oublier. */
  const releaseExport = useCallback((id: string) => {
    const e = stateRef.current.exports[id];
    if (e?.status === "done") URL.revokeObjectURL(e.url);
  }, []);

  /** Libère la vidéo ouverte et tous ses exports (adresses temporaires du navigateur). */
  const releaseAll = useCallback(() => {
    controllers.current.forEach((c) => c.abort());
    Object.keys(stateRef.current.exports).forEach(releaseExport);
    const url = stateRef.current.source?.url;
    if (url) URL.revokeObjectURL(url);
  }, [releaseExport]);

  // ---------- Vidéos analysées (en mémoire uniquement) ----------
  const [imports, setImports] = useState<ImportedVideo[]>([]);
  const addImports = useCallback((videos: ImportedVideo[]) => {
    setImports((list) => {
      const keys = new Set(videos.map((v) => v.key));
      return [...list.filter((v) => !keys.has(v.key)), ...videos];
    });
  }, []);
  const removeImport = useCallback((id: string) => {
    setImports((list) => list.filter((v) => v.id !== id));
  }, []);
  importsRef.current = imports;

  /**
   * Renommer un projet (ou une vidéo importée pas encore enregistrée). Seul le nom affiché
   * change : le fichier sur l'ordinateur garde son nom, qui sert à le reconnaître.
   */
  const rename = useCallback(
    (target: { kind: "project" | "import"; id: string }, input: string) => {
      if (target.kind === "import") {
        setImports((list) => list.map((v) => (v.id === target.id ? { ...v, title: cleanTitle(input, v.file.name) } : v)));
        return;
      }
      sessionProjects.current = sessionProjects.current.map((p) =>
        p.id === target.id ? { ...p, title: cleanTitle(input, p.name) } : p,
      );
      const owner = userIdRef.current;
      const record = historyRef.current.find((p) => p.id === target.id);
      if (!owner || !record) return;
      // Même date de modification : le projet garde sa place dans la liste.
      const updated = { ...record, title: cleanTitle(input, record.name) };
      const next = historyRef.current.map((p) => (p.id === target.id ? updated : p));
      historyRef.current = next;
      setHistory(next);
      sync(owner, () => saveProjects(owner, [updated]));
    },
    [sync],
  );

  const open = useCallback(
    (source: Omit<Source, "url">) => {
      pendingSave.current?.();
      releaseAll();
      dispatch({
        type: "open",
        source: { ...source, url: URL.createObjectURL(source.file) },
        restore:
          findMatching(historyRef.current, source.file, source.info.duration) ??
          findMatching(sessionProjects.current, source.file, source.info.duration),
      });
    },
    [releaseAll],
  );

  const close = useCallback(() => {
    pendingSave.current?.();
    releaseAll();
    dispatch({ type: "close" });
  }, [releaseAll]);

  const updateActive = useCallback(
    (patch: Partial<Clip>) => {
      const id = stateRef.current.activeId;
      if (id && stateRef.current.exports[id]?.status !== "running") releaseExport(id);
      dispatch({ type: "updateActive", patch });
    },
    [releaseExport],
  );

  const removeClip = useCallback(
    (id: string) => {
      controllers.current.get(id)?.abort();
      releaseExport(id);
      dispatch({ type: "removeClip", id });
    },
    [releaseExport],
  );

  const exportOne = useCallback(async (id: string): Promise<ExportState | null> => {
    const { source, clips } = stateRef.current;
    const index = clips.findIndex((c) => c.id === id);
    let clip = clips[index];
    if (!source || !clip) return null;
    // Export réservé aux comptes (la page Exporter est déjà gardée ; ceci couvre tout autre appel).
    if (!userIdRef.current) {
      requireAccount("Connectez-vous pour exporter vos clips : c'est gratuit.");
      return null;
    }

    const controller = new AbortController();
    controllers.current.set(id, controller);
    dispatch({ type: "setExport", id, state: { status: "running", progress: 0 } });

    let result: ExportState;
    try {
      // Montage automatique pas encore prêt (export lancé juste après la création de l'extrait) :
      // on l'attend, pour exporter le clip tel qu'il apparaît dans l'aperçu.
      if (needsAutoMontage(clip)) {
        try {
          const m = await autoMontage(source.file, clip.start, clip.end, { signal: controller.signal });
          const now = stateRef.current.clips.find((c) => c.id === id);
          if (now && needsAutoMontage(now)) {
            dispatch({ type: "setComposition", id, composition: m.composition });
            clip = { ...now, aspect: "9:16", composition: m.composition };
          } else if (now) clip = now;
        } catch (e) {
          if (controller.signal.aborted) throw new ExportError("Export annulé.");
          // Montage impossible : export en recadrage simple plutôt que pas d'export du tout.
          console.error(e);
        }
      }
      // Karaoké réservé à Premium : vérifié aussi à l'export (offre relue si besoin).
      const currentOffer = offerRef.current ?? (await refreshOffer());
      clip = { ...clip, subtitles: allowedSubtitles(clip.subtitles, karaokeAllowed(currentOffer)) };
      const r = await exportClip({
        file: source.file,
        clip,
        clipNumber: index + 1,
        resolution: EXPORT_RESOLUTION,
        signal: controller.signal,
        // Au pour-cent près : chaque mise à jour redessine toute l'application.
        onProgress: perPercent((progress) =>
          dispatch({ type: "setExport", id, state: { status: "running", progress } }),
        ),
      });
      recordClipExported();
      result = {
        status: "done",
        url: URL.createObjectURL(r.blob),
        fileName: r.fileName,
        bytes: r.blob.size,
        width: r.width,
        height: r.height,
        warnings: r.warnings,
      };
    } catch (error) {
      console.error(error);
      result = {
        status: "error",
        message:
          error instanceof ExportError
            ? error.message
            : "L'export a échoué. Détail technique dans la console du navigateur.",
      };
    } finally {
      controllers.current.delete(id);
    }
    // Le clip a pu être supprimé pendant l'export : on ne ressuscite pas son état.
    if (!stateRef.current.clips.some((c) => c.id === id)) {
      if (result.status === "done") URL.revokeObjectURL(result.url);
      return null;
    }
    dispatch({ type: "setExport", id, state: result });
    return result;
  }, [requireAccount, refreshOffer]);

  // Offre connue et sans karaoké : les sous-titres karaoké passent en classique (aperçu = export).
  const karaokeOk = karaokeAllowed(offer);
  useEffect(() => {
    if (user && offer && !karaokeOk) dispatch({ type: "withoutKaraoke" });
  }, [user, offer, karaokeOk, state.clips.length]);

  const exportAll = useCallback(async () => {
    for (const clip of stateRef.current.clips) {
      if (stateRef.current.exports[clip.id]?.status === "done") continue;
      const r = await exportOne(clip.id);
      if (r === null && !userIdRef.current) break; // export refusé sans compte : fenêtre de connexion ouverte
      if (r?.status === "error" && r.message === "Export annulé.") break;
    }
  }, [exportOne]);

  // Pendant un export, l'écran ne se met pas en veille (sinon l'export peut s'interrompre).
  const busy = Object.values(state.exports).some((e) => e.status === "running");
  useEffect(() => {
    if (!busy) return;
    return keepScreenAwake();
  }, [busy]);

  // Outils de test, uniquement en développement (jamais dans le site publié).
  useEffect(() => {
    if (process.env.NODE_ENV !== "development") return;
    (window as unknown as Record<string, unknown>).__clipsStudioDev = {
      state: () => stateRef.current,
      updateActive,
      select: (id: string | null) => dispatch({ type: "select", id }),
      addClip: (clip: Clip, select?: boolean) => dispatch({ type: "addClip", clip, select }),
      exportClip: async (options: Parameters<typeof import("@/lib/video/export-clip").exportClip>[0]) =>
        (await import("@/lib/video/export-clip")).exportClip(options),
      extractAudio: async (file: File, options?: Parameters<typeof import("@/lib/video/extract-audio").extractAudioChunks>[1]) =>
        (await import("@/lib/video/extract-audio")).extractAudioChunks(file, options),
      capabilities: async () => (await import("@/lib/video/capabilities")).checkCapabilities(),
    };
  }, [updateActive]);

  const value = useMemo<ProjectContextValue>(() => {
    const duration = state.source?.info.duration ?? 0;
    const activeClip = state.activeId
      ? (state.clips.find((c) => c.id === state.activeId) ?? null)
      : state.draft;
    return {
      state,
      activeClip,
      activeNumber: state.activeId ? state.clips.findIndex((c) => c.id === state.activeId) + 1 : null,
      activeErrors:
        activeClip && state.source
          ? [...validateClip(activeClip, duration), overlapError(activeClip, state.clips)].filter(
              (e): e is string => Boolean(e),
            )
          : [],
      busy,
      open,
      close,
      updateActive,
      addDraft: () => dispatch({ type: "addDraft" }),
      addClip: (clip: Clip, options?: { select?: boolean }) => dispatch({ type: "addClip", clip, select: options?.select }),
      removeClip,
      setComposition: (id, composition) => dispatch({ type: "setComposition", id, composition }),
      select: (id) => dispatch({ type: "select", id }),
      exportOne,
      exportAll,
      cancelExport: (id) => controllers.current.get(id)?.abort(),
      history,
      historySync,
      pendingResume: state.pendingResumeId
        ? (history.find((p) => p.id === state.pendingResumeId) ?? null)
        : null,
      pendingResumeReason: state.pendingResumeReason,
      setPendingResume: (id, reason) => dispatch({ type: "setPendingResume", id, reason }),
      deleteFromHistory,
      imports,
      addImports,
      removeImport,
      rename,
      currentTitle: state.source
        ? (history.find((p) => p.id === state.projectId)?.title ??
          imports.find((v) => v.file === state.source?.file)?.title ??
          projectTitle({ name: state.source.file.name }))
        : null,
    };
  }, [
    state,
    busy,
    open,
    close,
    updateActive,
    removeClip,
    exportOne,
    exportAll,
    history,
    historySync,
    deleteFromHistory,
    imports,
    addImports,
    removeImport,
    rename,
  ]);

  return <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>;
}

export function useProject(): ProjectContextValue {
  const ctx = useContext(ProjectContext);
  if (!ctx) throw new Error("useProject doit être utilisé dans <ProjectProvider>.");
  return ctx;
}
