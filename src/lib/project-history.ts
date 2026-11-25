/**
 * Historique des projets, rattaché au compte (table « projects » de Supabase, voir
 * lib/cloud-projects.ts) : sans compte, rien n'est gardé.
 *
 * On y enregistre le nom et la taille de la vidéo, ses extraits et ses réglages,
 * jamais la vidéo elle-même. Pour reprendre un projet, l'utilisateur
 * resélectionne le fichier : il est reconnu par son nom, sa taille et sa durée.
 *
 * Les fonctions « pures » (upsertProject, findMatching, groupByRecency…)
 * ne lisent ni n'écrivent rien : elles sont testées dans tests/project-history.test.ts.
 */
import { PRODUCT } from "../config/product";
import type { EditingOverride } from "./preferences";
import { t } from "../i18n";
import type { AspectRatio, Clip, Resolution } from "./edit-plan";
import type { LanguageChoice } from "./languages";

export interface ProjectRecord {
  id: string;
  /** Nom du fichier vidéo (sert à le reconnaître : il ne change jamais). */
  name: string;
  /** Nom choisi par l'utilisateur pour le projet (sinon : nom du fichier). */
  title?: string;
  /** Taille du fichier en octets (sert à le reconnaître). */
  size: number;
  /** Durée de la vidéo en secondes. */
  duration: number;
  language: LanguageChoice;
  defaultAspect: AspectRatio;
  resolution: Resolution;
  clips: Clip[];
  /** Nombre de clips exportés au total pour ce projet. */
  exportedCount: number;
  /** Clips exportés au moins une fois (absent : projet enregistré avant ce suivi). */
  exportedClipIds?: string[];
  /** Réglages de montage figés pour ce projet ; absent (anciens projets) : préférences du moment. */
  preferences?: EditingOverride;
  createdAt: number;
  updatedAt: number;
}

/**
 * Projets gardés sur le compte et affichés : même plafond que la base (déclencheur limiter_projets).
 * Au-delà, les plus anciens sont retirés du compte.
 */
export const MAX_PROJECTS = 100;
const STORE_KEY = `${PRODUCT.fileSlug}:projects`;

// ---------- Fonctions pures ----------

/** Nom affiché d'un projet : celui choisi par l'utilisateur, sinon le nom du fichier. */
export const projectTitle = (p: { name: string; title?: string }) => p.title || p.name;

/** Clips déjà marqués exportés + ceux exportés maintenant (chaîne « id,id » triée), sans doublon. */
export function mergeIds(known: readonly string[] | undefined, done: string): string[] {
  return [...new Set([...(known ?? []), ...(done ? done.split(",") : [])])];
}

/**
 * Clips exportés d'un projet. Anciens projets (sans liste) : tous ses clips seulement si leur
 * nombre égale celui des exports, sinon aucun (on ne sait pas lesquels).
 */
export function exportedClips(p: Pick<ProjectRecord, "clips" | "exportedCount" | "exportedClipIds">): Clip[] {
  if (p.exportedClipIds) return p.clips.filter((c) => p.exportedClipIds!.includes(c.id));
  return p.exportedCount > 0 && p.exportedCount >= p.clips.length ? p.clips : [];
}

/** Nom saisi, nettoyé ; undefined s'il est vide ou identique au nom du fichier (= pas de nom choisi). */
export function cleanTitle(input: string, fileName: string): string | undefined {
  const t = input.trim().replace(/\s+/g, " ").slice(0, 120);
  return t && t !== fileName ? t : undefined;
}

/** Ajoute ou remplace un projet, du plus récent au plus ancien, limité à MAX_PROJECTS. */
export function upsertProject(list: ProjectRecord[], record: ProjectRecord): ProjectRecord[] {
  return [record, ...list.filter((p) => p.id !== record.id)]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_PROJECTS);
}

export function removeProject(list: ProjectRecord[], id: string): ProjectRecord[] {
  return list.filter((p) => p.id !== id);
}

/** Retrouve le projet correspondant à un fichier (même nom, même taille, durée proche). */
export function findMatching(
  list: ProjectRecord[],
  file: { name: string; size: number },
  duration?: number,
): ProjectRecord | null {
  return (
    list.find(
      (p) =>
        p.name === file.name &&
        p.size === file.size &&
        (duration === undefined || Math.abs(p.duration - duration) < 1),
    ) ?? null
  );
}

export interface HistoryGroup {
  label: string;
  items: ProjectRecord[];
}

/** Regroupe les projets par période : aujourd'hui, hier, 7 jours, 30 jours, plus ancien. */
export function groupByRecency(list: ProjectRecord[], now: Date): HistoryGroup[] {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const DAY = 24 * 60 * 60 * 1000;
  const buckets: { label: string; from: number }[] = [
    { label: t.sidebar.groups.today, from: startOfToday },
    { label: t.sidebar.groups.yesterday, from: startOfToday - DAY },
    { label: t.sidebar.groups.week, from: startOfToday - 7 * DAY },
    { label: t.sidebar.groups.month, from: startOfToday - 30 * DAY },
    { label: t.sidebar.groups.older, from: -Infinity },
  ];
  const groups: HistoryGroup[] = buckets.map((b) => ({ label: b.label, items: [] }));
  for (const p of [...list].sort((a, b) => b.updatedAt - a.updatedAt)) {
    const index = buckets.findIndex((b) => p.updatedAt >= b.from);
    groups[index].items.push(p);
  }
  return groups.filter((g) => g.items.length > 0);
}

// ---------- Ancien historique gardé dans le navigateur ----------
// Avant l'étape 5.3, l'historique était dans le navigateur (d'abord sans compte, puis par compte).
// À la connexion, il est envoyé sur le compte puis effacé d'ici : plus rien n'est gardé localement.

function isRecord(x: unknown): x is ProjectRecord {
  const p = x as ProjectRecord;
  return (
    !!p &&
    typeof p.id === "string" &&
    typeof p.name === "string" &&
    typeof p.size === "number" &&
    Array.isArray(p.clips) &&
    typeof p.updatedAt === "number"
  );
}

function readList(key: string): ProjectRecord[] {
  const raw = localStorage.getItem(key);
  const parsed: unknown = raw ? JSON.parse(raw) : [];
  return Array.isArray(parsed) ? parsed.filter(isRecord) : [];
}

/** Projets encore gardés dans ce navigateur pour ce compte (ou sans compte, d'avant les comptes). */
export function readLocalProjects(userId: string): ProjectRecord[] {
  try {
    const list = [...readList(`${STORE_KEY}:${userId}`), ...readList(STORE_KEY)];
    return list.filter((p, i) => list.findIndex((q) => q.id === p.id) === i);
  } catch {
    return [];
  }
}

/** Efface l'ancien historique local, une fois envoyé sur le compte. */
export function clearLocalProjects(userId: string) {
  try {
    localStorage.removeItem(`${STORE_KEY}:${userId}`);
    localStorage.removeItem(STORE_KEY);
  } catch {
    /* rien à faire */
  }
}
