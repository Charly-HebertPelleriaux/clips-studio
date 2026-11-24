/**
 * Brand Kit dans le compte (table brand_kits, une ligne par identité, RLS : seulement les siennes).
 * Synchronisation : state/brand.ts. Les identités relues sont contrôlées (cleanBrandKit) : rien
 * d'inattendu n'entre dans le site, même si une ligne a été modifiée ailleurs.
 */
import { getSupabase } from "@/lib/auth/client";
import { BRAND_KITS_MAX, cleanBrandKit, type BrandKit } from "@/lib/brand/kit";

/** Identités du compte (les plus récentes d'abord) ; null sans Supabase. */
export async function fetchBrandKits(): Promise<BrandKit[] | null> {
  const supabase = getSupabase();
  if (!supabase) return null;
  const { data, error } = await supabase.from("brand_kits").select("id, data").order("updated_at", { ascending: false }).limit(BRAND_KITS_MAX);
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => cleanBrandKit((row as { data: unknown }).data, (row as { id: unknown }).id)).filter((k): k is BrandKit => k !== null);
}

/** Enregistre une identité (création ou modification). */
export async function saveBrandKit(userId: string, kit: BrandKit): Promise<void> {
  const supabase = getSupabase();
  if (!supabase) return;
  const clean = cleanBrandKit(kit);
  if (!clean) return;
  const { id, ...data } = clean;
  const { error } = await supabase
    .from("brand_kits")
    .upsert({ id, user_id: userId, data, updated_at: new Date(clean.updatedAt || Date.now()).toISOString() }, { onConflict: "id" });
  if (error) throw new Error(error.message);
}

export async function deleteBrandKit(id: string): Promise<void> {
  const supabase = getSupabase();
  if (!supabase) return;
  const { error } = await supabase.from("brand_kits").delete().eq("id", id);
  if (error) throw new Error(error.message);
}
