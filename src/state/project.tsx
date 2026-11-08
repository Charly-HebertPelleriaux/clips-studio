"use client";

/**
 * État du projet en cours, partagé par les pages Importer, Monter et Exporter.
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
  type ReactNode,
} from "react";
import {
  MIN_CLIP_SECONDS,
  clamp,
  createClip,
  validateClip,
  type AspectRatio,
  type Clip,
  type Resolution,
} from "@/lib/edit-plan";
import type { LanguageChoice } from "@/lib/languages";
import type { VideoInfo } from "@/lib/video/probe";
import { ExportError, exportClip } from "@/lib/video/export-clip";
import { recordClipExported } from "@/lib/visit-history";

/** Durée proposée par défaut pour un nouvel extrait, en secondes. */
export const DEFAULT_CLIP_SECONDS = 30;

export interface Source {
  file: File;
  url: string;
  info: VideoInfo;
}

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
  language: LanguageChoice;
  defaultAspect: AspectRatio;
  clips: Clip[];
  /** Extrait en cours de réglage, pas encore ajouté à la liste. */
  draft: Clip | null;
  /** Extrait sélectionné dans la liste (null = on règle le brouillon). */
  activeId: string | null;
  resolution: Resolution;
  exports: Record<string, ExportState>;
}

const initialState: ProjectState = {
  source: null,
  language: "auto",
  defaultAspect: "9:16",
  clips: [],
  draft: null,
  activeId: null,
  resolution: "1080p",
  exports: {},
};

type Action =
  | { type: "open"; source: Source }
  | { type: "close" }
  | { type: "setLanguage"; language: LanguageChoice }
  | { type: "setDefaultAspect"; aspect: AspectRatio }
  | { type: "setResolution"; resolution: Resolution }
  | { type: "updateActive"; patch: Partial<Clip> }
  | { type: "addDraft" }
  | { type: "removeClip"; id: string }
  | { type: "select"; id: string | null }
  | { type: "setExport"; id: string; state: ExportState | null };

function withoutKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  const copy = { ...record };
  delete copy[key];
  return copy;
}

function reducer(state: ProjectState, action: Action): ProjectState {
  const duration = state.source?.info.duration ?? 0;
  switch (action.type) {
    case "open": {
      const d = action.source.info.duration;
      return {
        ...state,
        source: action.source,
        clips: [],
        activeId: null,
        exports: {},
        draft: createClip(0, Math.min(DEFAULT_CLIP_SECONDS, d), state.defaultAspect),
      };
    }
    case "close":
      return { ...state, source: null, clips: [], draft: null, activeId: null, exports: {} };
    case "setLanguage":
      return { ...state, language: action.language };
    case "setDefaultAspect":
      return {
        ...state,
        defaultAspect: action.aspect,
        draft: state.draft ? { ...state.draft, aspect: action.aspect } : state.draft,
      };
    case "setResolution":
      return { ...state, resolution: action.resolution };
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
        return {
          ...state,
          clips: state.clips.map((c) => (c.id === id ? next : c)),
          // Le clip a changé : son ancien export n'est plus valable.
          exports: state.exports[id]?.status === "running" ? state.exports : withoutKey(state.exports, id),
        };
      }
      return { ...state, draft: next };
    }
    case "addDraft": {
      const draft = state.draft;
      if (!draft || validateClip(draft, duration).length > 0) return state;
      const start = draft.end <= duration - MIN_CLIP_SECONDS ? draft.end : 0;
      const next = createClip(start, Math.min(start + DEFAULT_CLIP_SECONDS, duration), draft.aspect);
      next.framing = { ...draft.framing };
      return { ...state, clips: [...state.clips, draft], draft: next };
    }
    case "removeClip":
      return {
        ...state,
        clips: state.clips.filter((c) => c.id !== action.id),
        activeId: state.activeId === action.id ? null : state.activeId,
        exports: withoutKey(state.exports, action.id),
      };
    case "select":
      return { ...state, activeId: action.id };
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
  setLanguage: (language: LanguageChoice) => void;
  setDefaultAspect: (aspect: AspectRatio) => void;
  setResolution: (resolution: Resolution) => void;
  updateActive: (patch: Partial<Clip>) => void;
  addDraft: () => void;
  removeClip: (id: string) => void;
  select: (id: string | null) => void;
  /** Exporte un clip ; renvoie l'état final. */
  exportOne: (id: string) => Promise<ExportState | null>;
  exportAll: () => Promise<void>;
  cancelExport: (id: string) => void;
}

const ProjectContext = createContext<ProjectContextValue | null>(null);

export function ProjectProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const stateRef = useRef(state);
  stateRef.current = state;
  const controllers = useRef(new Map<string, AbortController>());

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

  const open = useCallback(
    (source: Omit<Source, "url">) => {
      releaseAll();
      dispatch({ type: "open", source: { ...source, url: URL.createObjectURL(source.file) } });
    },
    [releaseAll],
  );

  const close = useCallback(() => {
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
    const { source, clips, resolution } = stateRef.current;
    const index = clips.findIndex((c) => c.id === id);
    const clip = clips[index];
    if (!source || !clip) return null;

    const controller = new AbortController();
    controllers.current.set(id, controller);
    dispatch({ type: "setExport", id, state: { status: "running", progress: 0 } });

    let result: ExportState;
    try {
      const r = await exportClip({
        file: source.file,
        clip,
        clipNumber: index + 1,
        resolution,
        signal: controller.signal,
        onProgress: (progress) =>
          dispatch({ type: "setExport", id, state: { status: "running", progress } }),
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
  }, []);

  const exportAll = useCallback(async () => {
    for (const clip of stateRef.current.clips) {
      if (stateRef.current.exports[clip.id]?.status === "done") continue;
      const r = await exportOne(clip.id);
      if (r?.status === "error" && r.message === "Export annulé.") break;
    }
  }, [exportOne]);

  const value = useMemo<ProjectContextValue>(() => {
    const duration = state.source?.info.duration ?? 0;
    const activeClip = state.activeId
      ? (state.clips.find((c) => c.id === state.activeId) ?? null)
      : state.draft;
    return {
      state,
      activeClip,
      activeNumber: state.activeId ? state.clips.findIndex((c) => c.id === state.activeId) + 1 : null,
      activeErrors: activeClip && state.source ? validateClip(activeClip, duration) : [],
      busy: Object.values(state.exports).some((e) => e.status === "running"),
      open,
      close,
      setLanguage: (language) => dispatch({ type: "setLanguage", language }),
      setDefaultAspect: (aspect) => dispatch({ type: "setDefaultAspect", aspect }),
      setResolution: (resolution) => dispatch({ type: "setResolution", resolution }),
      updateActive,
      addDraft: () => dispatch({ type: "addDraft" }),
      removeClip,
      select: (id) => dispatch({ type: "select", id }),
      exportOne,
      exportAll,
      cancelExport: (id) => controllers.current.get(id)?.abort(),
    };
  }, [state, open, close, updateActive, removeClip, exportOne, exportAll]);

  return <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>;
}

export function useProject(): ProjectContextValue {
  const ctx = useContext(ProjectContext);
  if (!ctx) throw new Error("useProject doit être utilisé dans <ProjectProvider>.");
  return ctx;
}
