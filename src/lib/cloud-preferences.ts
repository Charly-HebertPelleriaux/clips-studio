/**
 * Préférences de montage dans le compte (table editing_preferences, une ligne par compte, RLS).
 * Synchronisation : state/preferences-sync.tsx. Les valeurs relues sont contrôlées (cleanEditing) :
 * rien d'inattendu n'entre dans le site, même si la ligne a été modifiée ailleurs.
 */
import { getSupabase } from "@/lib/auth/client";
import { cleanEditing, type EditingOverride, type EditingPreferences } from "@/lib/preferences";

/** Préférences gardées dans le compte, ou null s'il n'y en a pas encore (première connexion). */
export async function fetchEditingPreferences(): Promise<EditingOverride | null> {
  const supabase = getSupabase();
  if (!supabase) return null;
  const { data, error } = await supabase.from("editing_preferences").select("data").maybeSingle();
  if (error) throw new Error(error.message);
  return data ? cleanEditing((data as { data: unknown }).data) : null;
}

/** Enregistre les préférences de montage dans le compte (remplace la version précédente). */
export async function saveEditingPreferences(userId: string, prefs: EditingPreferences): Promise<void> {
  const supabase = getSupabase();
  if (!supabase) return;
  const { error } = await supabase
    .from("editing_preferences")
    .upsert({ user_id: userId, data: cleanEditing(prefs), updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) throw new Error(error.message);
}
