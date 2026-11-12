/**
 * Historique des projets sur le compte (table « projects » de Supabase).
 * Chaque personne ne voit que ses projets : c'est la base de données qui l'impose (règles RLS).
 * Seuls les noms, réglages et extraits sont envoyés ; jamais la vidéo.
 */
import { getSupabase } from "@/lib/auth/client";
import { fromRow, toRow, type ProjectRow } from "@/lib/cloud-projects-mapping";
import { MAX_PROJECTS, type ProjectRecord } from "@/lib/project-history";
import { t } from "../i18n";

export class CloudProjectsError extends Error {}

function db() {
  const supabase = getSupabase();
  if (!supabase) throw new CloudProjectsError(t.errors.accountsNotConfigured);
  return supabase;
}

/** Les projets du compte connecté, du plus récent au plus ancien. */
export async function fetchProjects(): Promise<ProjectRecord[]> {
  const { data, error } = await db()
    .from("projects")
    .select("id, name, size, duration, data, created_at, updated_at")
    .order("updated_at", { ascending: false })
    .limit(MAX_PROJECTS);
  if (error) throw new CloudProjectsError(error.message);
  return (data as ProjectRow[]).map(fromRow);
}

/** Enregistre (ou met à jour) des projets sur le compte connecté. */
export async function saveProjects(userId: string, records: ProjectRecord[]): Promise<void> {
  if (records.length === 0) return;
  const rows = records.map((r) => ({ ...toRow(r), user_id: userId }));
  const { error } = await db().from("projects").upsert(rows, { onConflict: "user_id,id" });
  if (error) throw new CloudProjectsError(error.message);
}

export async function deleteProjects(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const { error } = await db().from("projects").delete().in("id", ids);
  if (error) throw new CloudProjectsError(error.message);
}
