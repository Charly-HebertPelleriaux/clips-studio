"use client";

/**
 * État du projet en cours, partagé par l'accueil (import), la page Résultats et le studio.
 * Les clips viennent des moments détectés (Résultats : « Exporter » ou « Modifier ») ; le studio
 * en règle un à la fois (`activeId`) et l'exporte.
 *
 * - Les données vivent dans un « reducer » : une seule fonction décrit
 *   chaque changement possible (ouvrir une vidéo, ajouter un extrait…).
 *   Ajouter un comportement = ajouter une action, sans toucher aux pages.
 * - Les effets (adresses temporaires des fichiers, exports) sont gérés
 *   dans le fournisseur, pour continuer quand on change de page.
 * - La vidéo reste en mémoire du navigateur : un rechargement de la page la
 *   fait oublier (elle n'est jamais envoyée sur un serveur).
 */

import { keepPunch } from "@/lib/montage/punch";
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
  clamp,
  validateClip,
  overlapError,
  needsAutoMontage,
  type AspectRatio,
  type Clip,
  EXPORT_RESOLUTION,
} from "@/lib/edit-plan";
import type { LanguageChoice } from "@/lib/languages";
import type { VideoInfo } from "@/lib/video/probe";
import { perPercent } from "@/lib/async";
import { cleanEditing, editingOf, framingOf, withOverride, type EditingOverride } from "@/lib/preferences";
import { brandFontOf } from "@/lib/brand/kit";
import { brandMarkOf, brandOverlayOf } from "@/lib/brand/logo";
import { brandKitById } from "./brand";
import { usePreferences } from "./preferences";
import { keepScreenAwake } from "@/lib/video/capabilities";
// Moteurs d'export et de montage : chargés au premier usage (pas au démarrage de chaque page).
import { ExportError } from "@/lib/video/export-error";
import { needsTightening, withUserChoices } from "@/lib/tighten";
import { levelEnabled, needsLevel, type LevelMeasure } from "@/lib/audio/level";
import { voiceMeasureCurrent, voiceStrength, VOICE_ENGINE, type VoiceMeasure } from "@/lib/audio/voice";
import { aiEnhanceAllowed, allowedSubtitles, karaokeAllowed } from "@/lib/offer";
import { useAuth } from "@/state/auth";
import { deleteProjects, fetchProjects, saveProjects } from "@/lib/cloud-projects";
import {
  cleanTitle,
  clearLocalProjects,
  findMatching,
  mergeIds,
  readLocalProjects,
  removeProject,
  upsertProject,
  projectTitle,
  type ProjectRecord,
} from "@/lib/project-history";
import { notifyExportDone } from "@/lib/notify";
import { recordClipExported } from "@/lib/visit-history";
import { t } from "@/i18n";
import { EMPTY_HISTORY, recordEdit, travel, type ClipHistory } from "@/lib/clip-history";

/** Délai de regroupement des enregistrements de l'historique sur le compte. */
const CLOUD_SAVE_DELAY_MS = 1500;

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
      /**
       * Le fichier lui-même (le même que celui de `url`, rien de plus en mémoire) : le partage
       * (lib/share.ts) doit l'avoir sous la main au moment du toucher, sans le relire.
       */
      blob: Blob;
      fileName: string;
      bytes: number;
      width: number;
      height: number;
      warnings: string[];
    }
  | { status: "error"; message: string };

interface CachedExport {
  blob: Blob;
  fileName: string;
  width: number;
  height: number;
  warnings: string[];
}

/** Exports gardés en mémoire pendant la visite (les plus récents ; un fichier ≈ 10 à 30 Mo). */
const EXPORT_CACHE_SIZE = 3;

/** Clé d'un export : fichier source, clip (sans son identifiant) et droits qui changent le rendu. */
/** Attente maximale des B-Roll en cours de recherche avant un export. */
const BROLL_WAIT_MS = 60_000;

function exportSignature(file: File, clip: Clip, aiAllowed: boolean, brand: unknown = null): string {
  const { id: _id, ...rest } = clip;
  void _id;
  // Le diagnostic de la voix ne change pas le son exporté (seuls le réglage et l'intensité comptent).
  const voice = rest.voice ? { enabled: rest.voice.enabled, strength: rest.voice.strength } : undefined;
  return JSON.stringify([file.name, file.size, file.lastModified, { ...rest, voice }, rest.enhance?.enabled ? aiAllowed : null, brand]);
}

function rememberExport(cache: Map<string, CachedExport>, key: string, value: CachedExport) {
  cache.delete(key);
  cache.set(key, value);
  while (cache.size > EXPORT_CACHE_SIZE) cache.delete(cache.keys().next().value!);
}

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
  /** Format des clips : toujours 9:16. */
  defaultAspect: AspectRatio;
  clips: Clip[];
  /** Clip ouvert dans le studio (null : aucun). */
  activeId: string | null;
  exports: Record<string, ExportState>;
  /** Réglages de montage figés à l'ouverture du projet (par-dessus les préférences générales). */
  prefsOverride: EditingOverride | null;
  /** Annuler / rétablir les modifications du studio (lib/clip-history.ts). */
  edits: ClipHistory;
}

const initialState: ProjectState = {
  source: null,
  projectId: null,
  pendingResumeId: null,
  pendingResumeReason: null,
  language: "auto",
  defaultAspect: "9:16",
  prefsOverride: null,
  clips: [],
  activeId: null,
  exports: {},
  edits: EMPTY_HISTORY,
};

function newProjectId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

type Action =
  | { type: "open"; source: Source; restore: ProjectRecord | null; override: EditingOverride }
  | { type: "close" }
  | { type: "setPendingResume"; id: string | null; reason?: string | null }
  /** `at` : heure de la modification de l'utilisateur (null : calcul automatique, rien à annuler). */
  | { type: "updateActive"; patch: Partial<Clip>; at: number | null }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "addClip"; clip: Clip; select?: boolean }
  | { type: "setComposition"; id: string; composition: Clip["composition"] }
  /** Silences et hésitations calculés d'après le son (useAutoTighten). */
  | { type: "setTighten"; id: string; tighten: Clip["tighten"] }
  /** Volume du clip mesuré (useAutoTighten, export) : le réglage du clip est gardé. */
  | { type: "setLevelMeasure"; id: string; measure: LevelMeasure }
  /** Diagnostic de la voix (studio, export) : le réglage du clip est gardé. */
  | { type: "setVoiceMeasure"; id: string; measure: VoiceMeasure }
  /** B-Roll automatiques calculés (useAutoBroll) ou modifiés (studio). */
  | { type: "setBroll"; id: string; broll: Clip["broll"] }
  /** Offre sans karaoké : les sous-titres karaoké passent en style classique. */
  | { type: "withoutKaraoke" }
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
        // Préférences du moment, figées pour ce projet (les changer ensuite ne vaut que pour les
        // prochaines vidéos), sous ses réglages déjà gardés s'il en a.
        prefsOverride: { ...action.override, ...r?.preferences },
        edits: EMPTY_HISTORY,
      };
    }
    case "close":
      return {
        ...state,
        source: null,
        projectId: null,
        clips: [],
        activeId: null,
        exports: {},
        prefsOverride: null,
        edits: EMPTY_HISTORY,
      };
    case "setPendingResume":
      return { ...state, pendingResumeId: action.id, pendingResumeReason: action.id ? (action.reason ?? null) : null };
    case "updateActive": {
      const id = state.activeId;
      const active = id ? state.clips.find((c) => c.id === id) : null;
      if (!id || !active) return state;
      const next: Clip = { ...active, ...action.patch };
      next.start = clamp(next.start, 0, duration);
      next.end = clamp(next.end, 0, duration);
      // Deux clips ne se chevauchent jamais : une modification qui le ferait est ignorée.
      if (overlapError(next, state.clips)) return state;
      return {
        ...state,
        clips: state.clips.map((c) => (c.id === id ? next : c)),
        // Le clip a changé : son ancien export n'est plus valable.
        exports: state.exports[id]?.status === "running" ? state.exports : withoutKey(state.exports, id),
        edits: action.at === null ? state.edits : recordEdit(state.edits, active, action.at),
      };
    }
    case "undo":
    case "redo": {
      const step = travel(state.edits, state.clips, action.type);
      if (!step) return state;
      const id = step.clip.id;
      return {
        ...state,
        clips: state.clips.map((c) => (c.id === id ? step.clip : c)),
        // Le clip modifié s'ouvre, pour voir ce qui a été annulé.
        activeId: id,
        exports: state.exports[id]?.status === "running" ? state.exports : withoutKey(state.exports, id),
        edits: step.history,
      };
    }
    case "addClip": {
      if (validateClip(action.clip, duration).length > 0) return state;
      if (overlapError(action.clip, state.clips)) return state;
      return {
        ...state,
        clips: [...state.clips, action.clip],
        activeId: action.select === false ? state.activeId : action.clip.id,
      };
    }
    case "withoutKaraoke": {
      const animated = (c: Clip) => Boolean(c.subtitles && c.subtitles.style !== "classic");
      const fix = (c: Clip): Clip => (animated(c) ? { ...c, subtitles: allowedSubtitles(c.subtitles, false) } : c);
      if (!state.clips.some(animated)) return state;
      return { ...state, clips: state.clips.map(fix) };
    }
    case "setComposition":
      // Montage automatique ajouté à un extrait existant (sortie 9:16).
      return {
        ...state,
        clips: state.clips.map((c) =>
          c.id === action.id ? { ...c, aspect: "9:16" as const, composition: keepPunch(action.composition, c.composition) } : c,
        ),
      };
    case "setTighten": {
      const target = state.clips.find((c) => c.id === action.id);
      if (!target) return state;
      return {
        ...state,
        clips: state.clips.map((c) => (c.id === action.id ? { ...c, tighten: action.tighten } : c)),
        // Les coupes ont changé : l'ancien export de ce clip n'est plus valable.
        exports: state.exports[action.id]?.status === "running" ? state.exports : withoutKey(state.exports, action.id),
      };
    }
    case "setLevelMeasure": {
      const target = state.clips.find((c) => c.id === action.id);
      if (!target) return state;
      const level = { enabled: levelEnabled(target), measure: action.measure };
      return {
        ...state,
        clips: state.clips.map((c) => (c.id === action.id ? { ...c, level } : c)),
        // Le son exporté change : l'ancien export de ce clip n'est plus valable.
        exports: state.exports[action.id]?.status === "running" ? state.exports : withoutKey(state.exports, action.id),
      };
    }
    case "setVoiceMeasure": {
      const target = state.clips.find((c) => c.id === action.id);
      if (!target?.voice?.enabled) return state;
      const voice = { ...target.voice, measure: action.measure };
      // Diagnostic d'autres bornes ou d'une autre intensité (le clip a changé entre-temps) : ignoré.
      if (!voiceMeasureCurrent({ start: target.start, end: target.end, voice })) return state;
      // Même son exporté : l'export déjà fait reste valable.
      return { ...state, clips: state.clips.map((c) => (c.id === action.id ? { ...c, voice } : c)) };
    }
    case "setBroll": {
      if (!state.clips.some((c) => c.id === action.id)) return state;
      return {
        ...state,
        clips: state.clips.map((c) => (c.id === action.id ? { ...c, broll: action.broll } : c)),
        // L'image exportée change : l'ancien export de ce clip n'est plus valable.
        exports: state.exports[action.id]?.status === "running" ? state.exports : withoutKey(state.exports, action.id),
      };
    }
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
  /** Clip ouvert dans le studio (null : aucun). */
  activeClip: Clip | null;
  activeErrors: string[];
  /** Un export est en cours. */
  busy: boolean;
  open: (source: Omit<Source, "url">) => void;
  close: () => void;
  /** `history: false` : calcul automatique, pas une étape à annuler. */
  updateActive: (patch: Partial<Clip>, options?: { history?: boolean }) => void;
  /** Annule (ou rétablit) la dernière modification du studio ; false s'il n'y a rien à faire. */
  undo: () => boolean;
  redo: () => boolean;
  /** Ajoute un clip déjà réglé (un moment proposé par l'IA), refusé s'il en chevauche un autre. */
  addClip: (clip: Clip, options?: { select?: boolean }) => void;
  /** Montage automatique d'un extrait de la liste (sans changer l'extrait sélectionné). */
  setComposition: (id: string, composition: Clip["composition"]) => void;
  /** Silences et hésitations calculés pour un extrait de la liste. */
  setTighten: (id: string, tighten: Clip["tighten"]) => void;
  /** B-Roll automatiques d'un extrait de la liste (calculés, ou modifiés dans le studio). */
  setBroll: (id: string, broll: Clip["broll"]) => void;
  /** Volume du clip mesuré (lib/audio/level.ts). */
  setLevelMeasure: (id: string, measure: LevelMeasure) => void;
  /** Diagnostic de la voix du clip (lib/audio/voice.ts). */
  setVoiceMeasure: (id: string, measure: VoiceMeasure) => void;
  /**
   * Calcul des silences et hésitations d'un clip (fourni par useAutoTighten, qui a la transcription) :
   * l'export d'un clip pas encore prêt l'attend. Renvoie de quoi le retirer.
   */
  registerTightenPreparer: (prepare: TightenPreparer | null) => () => void;
  select: (id: string | null) => void;
  /** Exporte un clip ; renvoie l'état final. */
  exportOne: (id: string) => Promise<ExportState | null>;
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

export type TightenPreparer = (clip: Clip, signal?: AbortSignal) => Promise<Clip["tighten"] | null>;

const ProjectContext = createContext<ProjectContextValue | null>(null);

export function ProjectProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const stateRef = useRef(state);
  stateRef.current = state;
  const controllers = useRef(new Map<string, AbortController>());
  const tightenPreparer = useRef<TightenPreparer | null>(null);
  /** Préférences générales (cadrage du montage lancé par l'export si le clip n'est pas encore monté). */
  const { preferences } = usePreferences();
  const preferencesRef = useRef(preferences);
  preferencesRef.current = preferences;
  const registerTightenPreparer = useCallback((prepare: TightenPreparer | null) => {
    tightenPreparer.current = prepare;
    return () => {
      if (tightenPreparer.current === prepare) tightenPreparer.current = null;
    };
  }, []);

  // ---------- Historique des projets (sur le compte ; sans compte, rien n'est gardé) ----------
  const { user, requireAccount, offer, refreshOffer } = useAuth();
  const offerRef = useRef(offer);
  offerRef.current = offer;
  /** Derniers exports de la visite (fichiers en mémoire) : un clip inchangé n'est jamais recalculé. */
  const exportCache = useRef(new Map<string, CachedExport>());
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
        let merged = list;
        for (const p of local) merged = upsertProject(merged, p);
        // Plafond atteint : les plus anciens quittent le compte AVANT l'envoi (sinon la base refuse les nouveaux).
        await deleteProjects(list.filter((p) => !merged.some((q) => q.id === p.id)).map((p) => p.id));
        await saveProjects(userId, local.filter((p) => merged.some((q) => q.id === p.id)));
        clearLocalProjects(userId);
        list = merged;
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

  // Enregistre le projet ouvert dès qu'il a au moins un extrait, puis à chaque changement, en
  // regroupant les modifications rapprochées (frappe, déplacement à la souris) : un envoi par pause
  // de CLOUD_SAVE_DELAY_MS, au lieu d'un envoi du projet entier toutes les 0,4 s.
  // pendingSave permet d'enregistrer tout de suite quand on change de vidéo avant la fin du délai.
  const pendingSave = useRef<(() => void) | null>(null);
  // Chaîne triée : l'effet d'enregistrement ne se relance que si la liste des clips exportés change.
  const doneIds = Object.keys(state.exports).filter((id) => state.exports[id].status === "done").sort().join(",");
  const doneCount = doneIds ? doneIds.split(",").length : 0;
  /** Montages de cette visite, en mémoire seulement : sans compte, passer d'une vidéo à l'autre ne perd rien. */
  const sessionProjects = useRef<ProjectRecord[]>([]);
  /** Vidéos importées (leur nom choisi passe au projet quand il est enregistré). */
  const importsRef = useRef<ImportedVideo[]>([]);
  useEffect(() => {
    pendingSave.current = null;
    const { source, projectId, clips, language, defaultAspect, prefsOverride } = state;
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
        exportedClipIds: mergeIds(known?.exportedClipIds, doneIds),
        ...(prefsOverride ? { preferences: prefsOverride } : {}),
        createdAt: now,
        updatedAt: now,
      });
      return;
    }
    if (!historyRef.current.some((p) => p.id === projectId) && clips.length === 0) return;
    const save = () => {
      // Déjà parti (onglet caché, changement de vidéo) : le minuteur ne renvoie pas une seconde fois.
      if (pendingSave.current !== save) return;
      pendingSave.current = null;
      // Relu au moment d'enregistrer : un renommage fait pendant le délai n'est pas écrasé.
      const existing = historyRef.current.find((p) => p.id === projectId);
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
        exportedClipIds: mergeIds(existing?.exportedClipIds, doneIds),
        ...(prefsOverride ? { preferences: prefsOverride } : {}),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      const next = upsertProject(historyRef.current, record);
      // Projets trop anciens retirés de la liste (au-delà du maximum) : retirés du compte aussi.
      const dropped = historyRef.current.filter((p) => !next.some((q) => q.id === p.id)).map((p) => p.id);
      historyRef.current = next; // à jour tout de suite pour la vidéo ouverte juste après
      setHistory(next);
      sync(userId, async () => {
        // Retrait d'abord : au plafond de la base, un nouveau projet serait refusé sinon.
        await deleteProjects(dropped);
        await saveProjects(userId, [record]);
      });
    };
    pendingSave.current = save;
    const timer = setTimeout(save, CLOUD_SAVE_DELAY_MS);
    return () => clearTimeout(timer);
    // On ne réagit qu'aux changements qui méritent d'être enregistrés.
  }, [
    state.source,
    state.projectId,
    state.clips,
    state.prefsOverride,
    state.language,
    state.defaultAspect,
    doneIds,
    userId,
    sync,
  ]);

  // Onglet caché ou fermé : l'enregistrement en attente part tout de suite (rien n'est perdu
  // malgré le délai de regroupement).
  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === "hidden") pendingSave.current?.();
    };
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("pagehide", flush);
    };
  }, []);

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
   * change : le fichier sur l'appareil garde son nom, qui sert à le reconnaître.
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
        override: cleanEditing(editingOf(preferencesRef.current), { overrideOnly: true }),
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
    (patch: Partial<Clip>, options?: { history?: boolean }) => {
      const id = stateRef.current.activeId;
      if (id && stateRef.current.exports[id]?.status !== "running") releaseExport(id);
      dispatch({ type: "updateActive", patch, at: options?.history === false ? null : Date.now() });
    },
    [releaseExport],
  );

  const travelEdits = useCallback(
    (dir: "undo" | "redo") => {
      const s = stateRef.current;
      const step = travel(s.edits, s.clips, dir);
      if (!step) return false;
      if (s.exports[step.clip.id]?.status !== "running") releaseExport(step.clip.id);
      dispatch({ type: dir });
      return true;
    },
    [releaseExport],
  );

  const exportOne = useCallback(async (id: string): Promise<ExportState | null> => {
    const { source, clips } = stateRef.current;
    const index = clips.findIndex((c) => c.id === id);
    let clip = clips[index];
    if (!source || !clip) return null;
    // Export réservé aux comptes (le studio est déjà gardé ; ceci couvre la page Résultats et tout autre appel).
    if (!userIdRef.current) {
      requireAccount(t.journey.signInToExport);
      return null;
    }
    // Un seul export à la fois (audit du 15/11/2026) : un double clic, ou Ctrl+Entrée juste après
    // un clic, arrivaient avant que les boutons ne se désactivent et lançaient deux exports du
    // même clip (le second ne pouvait plus être annulé).
    if (controllers.current.has(id)) return stateRef.current.exports[id] ?? null;
    if (controllers.current.size > 0) return null;

    const controller = new AbortController();
    controllers.current.set(id, controller);
    dispatch({ type: "setExport", id, state: { status: "running", progress: 0 } });

    let result: ExportState;
    try {
      // Montage automatique pas encore prêt (export lancé juste après la création de l'extrait) :
      // on l'attend, pour exporter le clip tel qu'il apparaît dans l'aperçu.
      if (needsAutoMontage(clip)) {
        try {
          const { autoMontage } = await import("@/lib/montage/engine");
          const framing = framingOf(withOverride(preferencesRef.current, stateRef.current.prefsOverride));
          const m = await autoMontage(source.file, clip.start, clip.end, { signal: controller.signal, framing });
          const now = stateRef.current.clips.find((c) => c.id === id);
          if (now && needsAutoMontage(now)) {
            dispatch({ type: "setComposition", id, composition: m.composition });
            clip = { ...now, aspect: "9:16", composition: m.composition };
          } else if (now) clip = now;
        } catch (e) {
          if (controller.signal.aborted) throw new ExportError(t.errors.exportCancelled);
          // Montage impossible : export en recadrage simple plutôt que pas d'export du tout.
          console.error(e);
        }
      }
      // Silences et hésitations pas encore calculés d'après le son : on attend le calcul (moins d'une
      // seconde), pour exporter le clip tel qu'il s'entend dans l'aperçu.
      if (needsTightening(clip) && tightenPreparer.current) {
        try {
          const tighten = await tightenPreparer.current(clip, controller.signal);
          const now = stateRef.current.clips.find((c) => c.id === id);
          if (tighten && now && needsTightening(now)) {
            const kept = withUserChoices(tighten, now.tighten);
            dispatch({ type: "setTighten", id, tighten: kept });
            clip = { ...clip, tighten: kept };
          } else if (now) clip = { ...clip, tighten: now.tighten };
        } catch (e) {
          if (controller.signal.aborted) throw new ExportError(t.errors.exportCancelled);
          // Calcul impossible : export sans coupe (rien n'est retiré par erreur).
          console.error(e);
        }
      }
      // Volume harmonisé pas encore mesuré : mesure faite pendant le calcul des silences (aussitôt
      // disponible), sinon lecture du son du clip (moins d'une seconde). Impossible : son d'origine.
      if (needsLevel(clip)) {
        try {
          const { clipLevel } = await import("@/lib/speech/engine");
          const measure = await clipLevel(source.file, clip.start, clip.end, controller.signal);
          if (measure) {
            dispatch({ type: "setLevelMeasure", id, measure });
            clip = { ...clip, level: { enabled: levelEnabled(clip), measure } };
          }
        } catch (e) {
          if (controller.signal.aborted) throw new ExportError(t.errors.exportCancelled);
          console.error(e);
        }
      }
      // B-Roll encore en cours de recherche (export lancé juste après la création du clip) : on les
      // attend (60 s au plus) pour exporter le clip tel qu'il apparaîtra dans l'aperçu.
      const brollWarnings: string[] = [];
      if (clip.broll?.status === "pending") {
        const deadline = Date.now() + BROLL_WAIT_MS;
        while (Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 500));
          if (controller.signal.aborted) throw new ExportError(t.errors.exportCancelled);
          const now = stateRef.current.clips.find((c) => c.id === id);
          if (!now || now.broll?.status !== "pending") break;
        }
        const now = stateRef.current.clips.find((c) => c.id === id);
        if (now?.broll?.status === "pending") brollWarnings.push(t.broll.exportWaitTimeout);
        clip = { ...clip, broll: now?.broll };
      }
      // Karaoké et viral : avec un compte ; vérifié aussi à l'export (offre relue si besoin).
      const currentOffer = offerRef.current ?? (await refreshOffer());
      clip = { ...clip, subtitles: allowedSubtitles(clip.subtitles, karaokeAllowed(currentOffer)) };
      // Brand Kit choisi pour cette vidéo : son logo est posé sur chaque image (comme dans l'aperçu).
      const kit = await brandKitById(withOverride(preferencesRef.current, stateRef.current.prefsOverride).brandKit);
      // Même clip, mêmes réglages, déjà exporté pendant la visite : on réutilise le fichier.
      const signature = exportSignature(source.file, clip, aiEnhanceAllowed(currentOffer), kit ? [kit.id, kit.updatedAt] : null);
      const cached = exportCache.current.get(signature);
      if (cached) {
        result = { status: "done", url: URL.createObjectURL(cached.blob), blob: cached.blob, fileName: cached.fileName, bytes: cached.blob.size, width: cached.width, height: cached.height, warnings: cached.warnings };
        dispatch({ type: "setExport", id, state: result });
        return result;
      }
      // Amélioration de la qualité demandée : analyse de la source (quelques images), puis choix du
      // traitement. Analyse impossible : export normal, prévenu (le clip reste exportable).
      let enhance: import("@/lib/enhance/analyze").EnhancePlan | null = null;
      const enhanceWarnings: string[] = [];
      if (clip.enhance?.enabled) {
        try {
          const { diagnose } = await import("@/lib/enhance/session");
          const d = await diagnose(source.file, clip, { choice: clip.enhance.choice, aiAllowed: aiEnhanceAllowed(currentOffer) }, false);
          // (en automatique, l'IA trop longue sur cet appareil est déjà remplacée par la netteté HD)
          enhance = d.plan;
          if (d.plan.method === "none" && d.plan.reasons.includes("no-gpu")) enhanceWarnings.push(t.enhance.unavailable);
        } catch (e) {
          if (controller.signal.aborted) throw new ExportError(t.errors.exportCancelled);
          console.error(e);
          enhanceWarnings.push(t.enhance.unavailable);
        }
      }
      const brand = brandOverlayOf(kit, await brandMarkOf(kit));
      const { exportClip } = await import("@/lib/video/export-clip");
      const r = await exportClip({
        brand,
        font: kit ? brandFontOf(kit.font) : null,
        enhance,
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
      notifyExportDone(r.fileName);
      const warnings = [...brollWarnings, ...enhanceWarnings, ...r.warnings.filter((w) => !enhanceWarnings.includes(w))];
      if (r.enhanced !== "none") warnings.unshift(r.enhanced === "ai" ? t.enhance.doneAi : t.enhance.doneClassic);
      if (r.voice) {
        warnings.unshift(r.voice.reduction >= 1 ? t.voice.done(r.voice.reduction.toFixed(0)) : t.voice.doneClean);
        // Diagnostic fait pendant l'export : gardé avec le clip (affiché dans le studio).
        if (clip.voice?.enabled) {
          dispatch({ type: "setVoiceMeasure", id, measure: { engine: VOICE_ENGINE, range: [clip.start, clip.end], strength: voiceStrength(clip), report: r.voice } });
        }
      }
      result = {
        status: "done",
        url: URL.createObjectURL(r.blob),
        blob: r.blob,
        fileName: r.fileName,
        bytes: r.blob.size,
        width: r.width,
        height: r.height,
        warnings,
      };
      rememberExport(exportCache.current, signature, { blob: r.blob, fileName: r.fileName, width: r.width, height: r.height, warnings });
    } catch (error) {
      console.error(error);
      result = {
        status: "error",
        message:
          error instanceof ExportError
            ? error.message
            : t.errors.exportFailed,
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

  // Offre connue et sans sous-titres animés : karaoké et viral passent en classique (aperçu = export).
  const karaokeOk = karaokeAllowed(offer);
  useEffect(() => {
    if (user && offer && !karaokeOk) dispatch({ type: "withoutKaraoke" });
  }, [user, offer, karaokeOk, state.clips.length]);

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
    const activeClip = state.activeId ? (state.clips.find((c) => c.id === state.activeId) ?? null) : null;
    return {
      state,
      activeClip,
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
      undo: () => travelEdits("undo"),
      redo: () => travelEdits("redo"),
      addClip: (clip: Clip, options?: { select?: boolean }) => dispatch({ type: "addClip", clip, select: options?.select }),
      setComposition: (id, composition) => dispatch({ type: "setComposition", id, composition }),
      setTighten: (id, tighten) => dispatch({ type: "setTighten", id, tighten }),
      setBroll: (id, broll) => dispatch({ type: "setBroll", id, broll }),
      setLevelMeasure: (id, measure) => dispatch({ type: "setLevelMeasure", id, measure }),
      setVoiceMeasure: (id, measure) => dispatch({ type: "setVoiceMeasure", id, measure }),
      registerTightenPreparer,
      select: (id) => dispatch({ type: "select", id }),
      exportOne,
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
    travelEdits,
    exportOne,
    history,
    historySync,
    deleteFromHistory,
    imports,
    addImports,
    removeImport,
    rename,
    registerTightenPreparer,
  ]);

  return <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>;
}

export function useProject(): ProjectContextValue {
  const ctx = useContext(ProjectContext);
  if (!ctx) throw new Error("useProject doit être utilisé dans <ProjectProvider>.");
  return ctx;
}
