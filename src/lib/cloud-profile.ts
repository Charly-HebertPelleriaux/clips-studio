/**
 * Profil sur le compte (Supabase) : lecture, modification, photo, statistiques, suppression du compte.
 *
 * Tout passe par des fonctions de la base qui vérifient elles-mêmes les données et n'agissent que
 * sur le compte connecté (supabase/migrations/20261117200000_profil.sql). La photo est rangée dans
 * le dossier privé « avatars » de Storage, sous un nom imposé (une seule par compte).
 */
import { getSupabase } from "@/lib/auth/client";
import { profileFromRow, statsFromJson, type AccentId, type Profile, type ProfileStats } from "@/lib/profile";
import { t } from "@/i18n";

export const AVATAR_BUCKET = "avatars";
/** Côté de la photo enregistrée (pixels) : assez pour un écran net, quelques dizaines de Ko. */
export const AVATAR_SIZE = 256;
/** Image acceptée à l'import (avant réduction). */
export const AVATAR_MAX_INPUT_BYTES = 15 * 1024 * 1024;

export const avatarPath = (userId: string) => `${userId}/avatar.webp`;

export class ProfileError extends Error {}

function db() {
  const supabase = getSupabase();
  if (!supabase) throw new ProfileError(t.errors.accountsNotConfigured);
  return supabase;
}

/** Message compréhensible pour une erreur de la base ou du stockage. */
function explain(error: { message?: string; code?: string } | null | undefined): ProfileError {
  const m = error?.message ?? "";
  const tp = t.profile.errors;
  const known: Record<string, string> = {
    "pseudo-invalide": tp.usernameInvalid,
    "pseudo-reserve": tp.usernameReserved,
    "pseudo-pris": tp.usernameTaken,
    "nom-invalide": tp.displayNameInvalid,
    "bio-invalide": tp.bioInvalid,
    "couleur-invalide": tp.generic,
    "photo-absente": tp.photoMissing,
    "photo-a-retirer": tp.photoStillThere,
    "abonnement-actif": tp.activeSubscription,
    confirmation: tp.confirmation,
    auth: tp.signedOut,
  };
  if (known[m]) return new ProfileError(known[m]);
  // Fonction ou colonne absente : la migration du profil (17 novembre) n'est pas encore lancée.
  if (error?.code === "PGRST202" || error?.code === "42703" || error?.code === "42883" || /could not find the function/i.test(m)) {
    return new ProfileError(tp.notReady);
  }
  if (/fetch|network|failed to/i.test(m)) return new ProfileError(tp.network);
  return new ProfileError(tp.generic);
}

/** Profil du compte connecté (la base ne renvoie que sa propre ligne). */
export async function fetchProfile(): Promise<Profile> {
  const { data, error } = await db()
    .from("profiles")
    .select("username, display_name, bio, accent, avatar_updated_at, created_at")
    .maybeSingle();
  if (error) throw explain(error);
  return profileFromRow(data as Record<string, unknown> | null);
}

export type UsernameAvailability = "libre" | "actuel" | "pris" | "reserve" | "invalide";

/** Disponibilité d'un pseudo (vérifiée par la base). */
export async function checkUsername(username: string): Promise<UsernameAvailability> {
  const { data, error } = await db().rpc("pseudo_disponible", { p: username });
  if (error) throw explain(error);
  const v = String(data);
  return (["libre", "actuel", "pris", "reserve", "invalide"] as const).find((x) => x === v) ?? "invalide";
}

export interface ProfileDraft {
  username: string;
  displayName: string;
  bio: string;
  accent: AccentId | null;
}

/** Enregistre pseudo, nom, biographie et couleur (contrôlés et nettoyés par la base). */
export async function saveProfile(draft: ProfileDraft): Promise<void> {
  const { error } = await db().rpc("modifier_profil", {
    p_username: draft.username,
    p_display_name: draft.displayName,
    p_bio: draft.bio,
    p_accent: draft.accent ?? "",
  });
  if (error) throw explain(error);
}

/**
 * Prépare la photo dans le navigateur : carré centré, 256 × 256, WebP (JPEG si le navigateur ne
 * sait pas produire de WebP). L'image d'origine n'est jamais envoyée.
 */
export async function prepareAvatar(file: File): Promise<Blob> {
  if (!file.type.startsWith("image/")) throw new ProfileError(t.profile.errors.photoType);
  if (file.size > AVATAR_MAX_INPUT_BYTES) throw new ProfileError(t.profile.errors.photoTooBig);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new ProfileError(t.profile.errors.photoUnreadable);
  }
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = AVATAR_SIZE;
  canvas.height = AVATAR_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new ProfileError(t.profile.errors.photoUnreadable);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
  bitmap.close();
  const toBlob = (type: string, quality: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  let blob = await toBlob("image/webp", 0.86);
  // Safari ancien : pas de WebP, le navigateur renvoie un PNG à la place.
  if (!blob || blob.type !== "image/webp") blob = await toBlob("image/jpeg", 0.88);
  if (!blob) throw new ProfileError(t.profile.errors.photoUnreadable);
  return blob;
}

/** Dépose la photo (en remplaçant l'ancienne), puis la base vérifie qu'elle est bien là. */
export async function uploadAvatar(userId: string, image: Blob): Promise<number | null> {
  const supabase = db();
  const { error } = await supabase.storage
    .from(AVATAR_BUCKET)
    .upload(avatarPath(userId), image, { upsert: true, contentType: image.type, cacheControl: "0" });
  if (error) throw explain(error);
  const { data, error: noteError } = await supabase.rpc("noter_photo_profil", { presente: true });
  if (noteError) throw explain(noteError);
  return data ? Date.parse(String(data)) : Date.now();
}

/** Photo du compte, téléchargée (lien local « blob: » : rien n'expire pendant la visite). */
export async function downloadAvatar(userId: string): Promise<string | null> {
  const { data, error } = await db().storage.from(AVATAR_BUCKET).download(avatarPath(userId));
  if (error || !data) return null;
  return URL.createObjectURL(data as Blob);
}

/** Retire la photo (le profil d'abord, puis le fichier). */
export async function removeAvatar(userId: string): Promise<void> {
  const supabase = db();
  const { error } = await supabase.rpc("noter_photo_profil", { presente: false });
  if (error) throw explain(error);
  await supabase.storage.from(AVATAR_BUCKET).remove([avatarPath(userId)]);
}

/** Réinitialise nom, biographie, couleur et photo (le pseudo est gardé). */
export async function resetProfile(userId: string): Promise<void> {
  const supabase = db();
  const { error } = await supabase.rpc("reinitialiser_profil");
  if (error) throw explain(error);
  await supabase.storage.from(AVATAR_BUCKET).remove([avatarPath(userId)]);
}

/** Statistiques et distinctions du compte connecté, calculées par la base. */
export async function fetchStats(): Promise<ProfileStats> {
  const { data, error } = await db().rpc("mes_statistiques");
  if (error) throw explain(error);
  const stats = statsFromJson(data);
  if (!stats) throw new ProfileError(t.profile.errors.generic);
  return stats;
}

/**
 * Supprime définitivement le compte : la photo d'abord (Storage), puis tout le reste d'un seul
 * geste dans la base, après vérification de l'adresse e-mail saisie.
 */
export async function deleteAccount(userId: string, emailConfirmation: string): Promise<void> {
  const supabase = db();
  const { error: removeError } = await supabase.storage.from(AVATAR_BUCKET).remove([avatarPath(userId)]);
  if (removeError) throw explain(removeError);
  const { error } = await supabase.rpc("supprimer_mon_compte", { confirmation: emailConfirmation });
  if (error) throw explain(error);
}
