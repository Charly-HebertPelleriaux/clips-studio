"use client";

/**
 * Brand Kit (étape 5a) : identités de l'utilisateur, gardées dans ce navigateur (IndexedDB : les
 * logos y tiennent mieux que dans localStorage) et, avec un compte, dans la table brand_kits.
 *
 * Petit magasin hors React (lu aussi par l'export, state/project.tsx) ; les composants le lisent avec
 * useBrandKits(). <BrandSync /> (sous AuthProvider) le relie au compte :
 * - à la connexion, les identités du compte sont relues. Celles créées sans compte dans ce navigateur
 *   y sont envoyées (rien ne se perd) ; celles d'un autre compte ne sont plus montrées ;
 * - ensuite, chaque changement est envoyé au compte (une seconde après le dernier, par identité).
 */
import { useEffect, useSyncExternalStore } from "react";
import { BRAND_KITS_MAX, cleanBrandKits, isBrandKitId, mergeOnSignIn, newBrandKit, type BrandKit, type BrandState } from "@/lib/brand/kit";
import { deleteBrandKit, fetchBrandKits, saveBrandKit } from "@/lib/cloud-brand";
import { openStore } from "@/lib/storage/idb";
import { useAuth } from "./auth";

const DB_NAME = "clips-studio-brand";
const STORE = "kits";
const KEY = "state";
const SAVE_DELAY_MS = 1000;


let state: BrandState = { kits: [], owners: {} };
let loading: Promise<void> | null = null;
/** Compte connecté dont les identités sont relues (envois permis). */
let account: string | null = null;
const listeners = new Set<() => void>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const EMPTY: BrandKit[] = [];

function emit() {
  for (const l of listeners) l();
}

function load(): Promise<void> {
  loading ??= (async () => {
    try {
      const db = await openStore(DB_NAME, STORE);
      const raw = await new Promise<unknown>((resolve, reject) => {
        const req = db.transaction(STORE, "readonly").objectStore(STORE).get(KEY);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const r = (raw && typeof raw === "object" ? raw : {}) as { kits?: unknown; owners?: unknown };
      const kits = cleanBrandKits(r.kits);
      const owners: Record<string, string> = {};
      if (r.owners && typeof r.owners === "object") {
        for (const [id, owner] of Object.entries(r.owners as Record<string, unknown>)) if (typeof owner === "string" && kits.some((k) => k.id === id)) owners[id] = owner;
      }
      // Changements faits pendant la lecture (rares) : gardés par-dessus.
      if (!state.kits.length) state = { kits, owners };
      emit();
    } catch (e) {
      console.warn("Brand Kit : lecture impossible dans ce navigateur", e);
    }
  })();
  return loading;
}

async function persist(next: BrandState) {
  try {
    const db = await openStore(DB_NAME, STORE);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(next, KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) {
    console.warn("Brand Kit : enregistrement impossible dans ce navigateur", e);
  }
}

function commit(next: BrandState) {
  state = next;
  emit();
  void persist(next);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  void load();
  return () => listeners.delete(listener);
}

/** Identités de l'utilisateur (vide avant la lecture du navigateur). */
export function useBrandKits(): BrandKit[] {
  return useSyncExternalStore(
    subscribe,
    () => state.kits,
    () => EMPTY,
  );
}

/** Identité par son identifiant (lu sans React : export). */
export async function brandKitById(id: string | null | undefined): Promise<BrandKit | null> {
  if (!isBrandKitId(id)) return null;
  await load();
  return state.kits.find((k) => k.id === id) ?? null;
}

// ---------- Modifications ----------

function scheduleSave(kit: BrandKit) {
  if (!account) return;
  const user = account;
  clearTimeout(timers.get(kit.id));
  timers.set(
    kit.id,
    setTimeout(() => {
      timers.delete(kit.id);
      const now = state.kits.find((k) => k.id === kit.id);
      if (now && account === user) saveBrandKit(user, now).catch((e) => console.warn("Brand Kit : envoi au compte impossible", e));
    }, SAVE_DELAY_MS),
  );
}

/** Nouvelle identité (null : déjà BRAND_KITS_MAX identités). */
export function createBrandKit(name: string): BrandKit | null {
  if (state.kits.length >= BRAND_KITS_MAX) return null;
  const kit = newBrandKit(crypto.randomUUID(), name);
  const owners = account ? { ...state.owners, [kit.id]: account } : state.owners;
  commit({ kits: [...state.kits, kit], owners });
  scheduleSave(kit);
  return kit;
}

export function updateBrandKit(id: string, change: Partial<Omit<BrandKit, "id" | "updatedAt">>): void {
  const kit = state.kits.find((k) => k.id === id);
  if (!kit) return;
  const next = { ...kit, ...change, updatedAt: Date.now() };
  commit({ ...state, kits: state.kits.map((k) => (k.id === id ? next : k)) });
  scheduleSave(next);
}

export function removeBrandKit(id: string): void {
  if (!state.kits.some((k) => k.id === id)) return;
  const owners = { ...state.owners };
  const owner = owners[id];
  delete owners[id];
  clearTimeout(timers.get(id));
  timers.delete(id);
  commit({ kits: state.kits.filter((k) => k.id !== id), owners });
  if (account && owner === account) deleteBrandKit(id).catch((e) => console.warn("Brand Kit : suppression dans le compte impossible", e));
}

// ---------- Compte ----------

/** Relie les identités au compte connecté (composant sans affichage, sous AuthProvider). */
export function BrandSync() {
  const { status, user } = useAuth();
  const userId = status === "signed-in" ? (user?.id ?? null) : null;
  useEffect(() => {
    account = null;
    if (!userId) return;
    let alive = true;
    (async () => {
      await load();
      const remote = await fetchBrandKits();
      if (!alive || remote === null) return;
      const { next, upload } = mergeOnSignIn(state, remote, userId);
      commit(next);
      account = userId;
      for (const kit of upload) await saveBrandKit(userId, kit);
    })().catch((e) => {
      // Table absente (migration pas encore lancée) ou réseau : le navigateur reste la référence.
      console.warn("Brand Kit : compte indisponible", e);
    });
    return () => {
      alive = false;
      account = null;
    };
  }, [userId]);
  return null;
}
