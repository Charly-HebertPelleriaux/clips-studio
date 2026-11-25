/**
 * Performances des clips sur le compte (table « clip_performances » de Supabase).
 * Chaque personne ne voit que ses relevés : c'est la base de données qui l'impose (règles RLS).
 * Conversion ligne ⇄ relevé (sans réseau, testée) : lib/performance.ts.
 */
import { getSupabase } from "@/lib/auth/client";
import { fromPerformanceRow, toPerformanceRow, type PerformanceEntry, type PerformanceRow } from "@/lib/performance";
import { studyAllPlatforms, type Weights } from "@/lib/performance-stats";
import { t } from "../i18n";

export class CloudPerformancesError extends Error {}

/** Le plus grand nombre de relevés lus en une fois (la base en accepte 3 000 par compte). */
const MAX_ROWS = 3000;

function db() {
  const supabase = getSupabase();
  if (!supabase) throw new CloudPerformancesError(t.errors.accountsNotConfigured);
  return supabase;
}

/** Message lisible pour une erreur de la base (table pas encore créée, hors ligne…). */
function failure(message: string): CloudPerformancesError {
  const missing = /clip_performances/.test(message) && /(does not exist|schema cache|not find)/i.test(message);
  return new CloudPerformancesError(missing ? t.performance.tableMissing : message);
}

/** Tous les relevés du compte connecté, du plus récent au plus ancien. */
export async function fetchPerformances(): Promise<PerformanceEntry[]> {
  const { data, error } = await db()
    .from("clip_performances")
    .select(
      "project_id, clip_id, platform, published_on, measured_at, views, likes, comments, shares, avg_watch_seconds, retention_pct, completion_pct, snapshot, created_at, updated_at",
    )
    .order("measured_at", { ascending: false })
    .limit(MAX_ROWS);
  if (error) throw failure(error.message);
  return (data as PerformanceRow[]).map(fromPerformanceRow).filter((e): e is PerformanceEntry => e !== null);
}

/** Enregistre (ou remplace) le relevé d'un clip sur une plateforme. */
export async function savePerformance(userId: string, entry: PerformanceEntry): Promise<void> {
  const { error } = await db()
    .from("clip_performances")
    .upsert({ ...toPerformanceRow(entry), user_id: userId }, { onConflict: "user_id,project_id,clip_id,platform" });
  if (error) throw failure(error.message);
}

export async function deletePerformance(entry: Pick<PerformanceEntry, "projectId" | "clipId" | "platform">): Promise<void> {
  const { error } = await db()
    .from("clip_performances")
    .delete()
    .eq("project_id", entry.projectId)
    .eq("clip_id", entry.clipId)
    .eq("platform", entry.platform);
  if (error) throw failure(error.message);
}

/** Pondérations apprises des résultats du compte, ou null (pas assez de clips, aucun gain prouvé, hors ligne). */
export async function learnedWeights(): Promise<Weights | null> {
  try {
    const study = studyAllPlatforms(await fetchPerformances());
    return study.status === "proposal" ? study.proposed : null;
  } catch {
    return null;
  }
}
