/** Conversion projet ⇄ ligne de la table « projects » (sans réseau : testée dans tests/project-history.test.ts). */
import type { ProjectRecord } from "@/lib/project-history";

/** Une ligne de la table, telle que la base la stocke. */
export interface ProjectRow {
  id: string;
  name: string;
  size: number;
  duration: number;
  data: {
    title?: string;
    language?: ProjectRecord["language"];
    defaultAspect?: ProjectRecord["defaultAspect"];
    resolution?: ProjectRecord["resolution"];
    clips?: ProjectRecord["clips"];
    exportedCount?: number;
  };
  created_at: string;
  updated_at: string;
}

export function toRow(p: ProjectRecord): ProjectRow {
  return {
    id: p.id,
    name: p.name,
    size: p.size,
    duration: p.duration,
    data: {
      title: p.title,
      language: p.language,
      defaultAspect: p.defaultAspect,
      resolution: p.resolution,
      clips: p.clips,
      exportedCount: p.exportedCount,
    },
    created_at: new Date(p.createdAt).toISOString(),
    updated_at: new Date(p.updatedAt).toISOString(),
  };
}

export function fromRow(r: ProjectRow): ProjectRecord {
  const d = r.data ?? {};
  return {
    id: r.id,
    name: r.name,
    ...(d.title ? { title: d.title } : {}),
    size: Number(r.size),
    duration: Number(r.duration),
    language: d.language ?? "auto",
    defaultAspect: d.defaultAspect ?? "9:16",
    resolution: d.resolution ?? "1080p",
    clips: Array.isArray(d.clips) ? d.clips : [],
    exportedCount: d.exportedCount ?? 0,
    createdAt: Date.parse(r.created_at),
    updatedAt: Date.parse(r.updated_at),
  };
}
