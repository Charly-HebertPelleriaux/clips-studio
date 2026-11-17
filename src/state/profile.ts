"use client";

/**
 * Profil du compte connecté, partagé par le menu du compte (avatar, nom) et la page Profil.
 *
 * Une seule lecture par compte et par visite (la ligne « profiles » et la photo), gardée en
 * mémoire ; la page Profil la met à jour après chaque modification. Sans compte, rien n'est lu.
 * Si la base n'a pas encore la migration du profil, le menu garde simplement son apparence
 * d'avant (adresse e-mail et initiale).
 */
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { downloadAvatar, fetchProfile } from "@/lib/cloud-profile";
import type { Profile } from "@/lib/profile";
import { useAuth } from "./auth";

export interface ProfileState {
  status: "idle" | "loading" | "ready" | "error";
  userId: string | null;
  profile: Profile | null;
  /** Photo téléchargée (lien « blob: ») ou null. */
  avatarUrl: string | null;
  error: string | null;
}

const IDLE: ProfileState = { status: "idle", userId: null, profile: null, avatarUrl: null, error: null };

let state: ProfileState = IDLE;
let inFlight: { userId: string; promise: Promise<void> } | null = null;
const listeners = new Set<() => void>();

function set(next: ProfileState) {
  if (state.avatarUrl && state.avatarUrl !== next.avatarUrl) URL.revokeObjectURL(state.avatarUrl);
  state = next;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

async function load(userId: string, force = false): Promise<void> {
  if (!force && inFlight?.userId === userId) return inFlight.promise;
  if (!force && state.userId === userId && state.status === "ready") return;
  const promise = (async () => {
    set({ ...(state.userId === userId ? state : IDLE), status: "loading", userId, error: null });
    try {
      const profile = await fetchProfile();
      const avatarUrl = profile.avatarUpdatedAt ? await downloadAvatar(userId) : null;
      if (state.userId !== userId) return; // compte changé entre-temps
      set({ status: "ready", userId, profile, avatarUrl, error: null });
    } catch (e) {
      if (state.userId !== userId) return;
      set({ ...state, status: "error", error: e instanceof Error ? e.message : String(e) });
    } finally {
      if (inFlight?.userId === userId) inFlight = null;
    }
  })();
  inFlight = { userId, promise };
  return promise;
}

/** Profil du compte connecté (chargé à la première utilisation). */
export function useProfile() {
  const { status, user } = useAuth();
  const snapshot = useSyncExternalStore(subscribe, () => state, () => IDLE);
  const userId = status === "signed-in" ? (user?.id ?? null) : null;

  useEffect(() => {
    if (userId) void load(userId);
    else if (status === "signed-out" && state.userId) set(IDLE);
  }, [userId, status]);

  const reload = useCallback(() => (userId ? load(userId, true) : Promise.resolve()), [userId]);

  /** Applique un profil enregistré (et, si fournie, la nouvelle photo) sans relire la base. */
  const apply = useCallback(
    (profile: Profile, avatar?: { url: string | null }) => {
      if (!userId) return;
      set({
        status: "ready",
        userId,
        profile,
        avatarUrl: avatar ? avatar.url : state.avatarUrl,
        error: null,
      });
    },
    [userId],
  );

  const current = snapshot.userId === userId ? snapshot : IDLE;
  return { ...current, reload, apply };
}
