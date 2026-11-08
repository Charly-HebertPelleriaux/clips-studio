/**
 * Historique des projets, gardé UNIQUEMENT dans le navigateur (localStorage).
 *
 * On y enregistre le nom et la taille de la vidéo, ses extraits et ses réglages,
 * jamais la vidéo elle-même. Pour reprendre un projet, l'utilisateur
 * resélectionne le fichier : il est reconnu par son nom, sa taille et sa durée.
 *
 * Les fonctions « pures » (upsertProject, findMatching, groupByRecency…)
 * ne lisent ni n'écrivent rien : elles sont testées dans tests/project-history.test.ts.
 */
import { PRODUCT } from "../config/product";
import type { AspectRatio, Clip, Resolution } from "./edit-plan";
import type { LanguageChoice } from "./languages";

export interface ProjectRecord {
  id: string;
  /** Nom du fichier vidéo. */
  name: string;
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
  createdAt: number;
  updatedAt: number;
}

/** Nombre maximal de projets gardés (les plus anciens sont oubliés). */
export const MAX_PROJECTS = 30;
const STORE_KEY = `${PRODUCT.fileSlug}:projects`;

// ---------- Fonctions pures ----------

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
    { label: "Aujourd'hui", from: startOfToday },
    { label: "Hier", from: startOfToday - DAY },
    { label: "7 derniers jours", from: startOfToday - 7 * DAY },
    { label: "30 derniers jours", from: startOfToday - 30 * DAY },
    { label: "Plus ancien", from: -Infinity },
  ];
  const groups: HistoryGroup[] = buckets.map((b) => ({ label: b.label, items: [] }));
  for (const p of [...list].sort((a, b) => b.updatedAt - a.updatedAt)) {
    const index = buckets.findIndex((b) => p.updatedAt >= b.from);
    groups[index].items.push(p);
  }
  return groups.filter((g) => g.items.length > 0);
}

// ---------- Lecture et écriture dans le navigateur ----------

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

export function loadProjects(): ProjectRecord[] {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter(isRecord).sort((a, b) => b.updatedAt - a.updatedAt)
      : [];
  } catch {
    return [];
  }
}

export function storeProjects(list: ProjectRecord[]) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(list.slice(0, MAX_PROJECTS)));
  } catch {
    /* stockage indisponible (navigation privée…) : l'historique ne sera pas gardé */
  }
}
