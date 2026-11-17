/**
 * Transcriptions, meilleurs moments et montages calculés, gardés dans ce navigateur (IndexedDB),
 * pour ne pas refaire le même travail : économise les quotas et rend les résultats immédiats au retour.
 * Une vidéo est reconnue par son nom, sa taille et sa durée (elle n'est jamais stockée).
 *
 * Ce cache a une durée de vie (voir CACHE_RULES) : chaque valeur a sa date d'enregistrement dans
 * le magasin « meta », remise à jour quand elle resert. Une fois par visite, `pruneCache` retire
 * les montages d'une ancienne version du moteur (ils ne seraient plus jamais relus), les valeurs
 * trop anciennes, puis les plus anciennes au-delà d'un nombre maximal d'entrées.
 */
import type { Transcript } from "../ai/transcript";
import { MONTAGE_ENGINE } from "../edit-plan";
import { openStore } from "./idb";

const DB_NAME = "clips-studio";
const STORE = "transcripts";
/** Date d'enregistrement de chaque valeur (petit magasin à part : le nettoyage ne lit pas les valeurs). */
const META = "meta";
/** Version 2 : ajout du magasin « meta » (les valeurs déjà gardées restent en place). */
const DB_VERSION = 2;

const DAY = 24 * 3600 * 1000;

export const CACHE_RULES = {
  /** Montage calculé : gratuit à refaire (calcul local), gardé 30 jours après sa dernière utilisation. */
  montageMaxAge: 30 * DAY,
  /** Transcription et moments : refaire coûte des crédits, gardés 120 jours après leur dernière utilisation. */
  valueMaxAge: 120 * DAY,
  /** Résultat d'une recherche IA (demande identique resservie sans appel) : gardé 60 jours. */
  searchMaxAge: 60 * DAY,
  /** Au-delà, les plus anciennes entrées partent (montages d'abord, puis recherches IA). */
  maxEntries: 600,
  /** Une valeur relue n'est re-datée que si sa date a plus de ceci (évite une écriture à chaque lecture). */
  refreshAfter: 7 * DAY,
} as const;

export function transcriptKey(file: { name: string; size: number }, duration: number): string {
  return `${file.name}|${file.size}|${Math.round(duration)}`;
}

const openDb = () => openStore(DB_NAME, [STORE, META], DB_VERSION);

interface Meta {
  savedAt: number;
}

/** Lit une valeur enregistrée (transcription, meilleurs moments…) ; null si absente ou illisible. */
export async function loadValue<T>(key: string): Promise<T | null> {
  try {
    const db = await openDb();
    const [value, meta] = await new Promise<[T | null, Meta | null]>((resolve) => {
      const tx = db.transaction([STORE, META], "readonly");
      const v = tx.objectStore(STORE).get(key);
      const m = tx.objectStore(META).get(key);
      tx.oncomplete = () => resolve([(v.result as T | undefined) ?? null, (m.result as Meta | undefined) ?? null]);
      tx.onerror = () => resolve([null, null]);
      tx.onabort = () => resolve([null, null]);
    });
    // Valeur qui resert : sa durée de vie repart (au plus une écriture par semaine).
    if (value !== null && (!meta || Date.now() - meta.savedAt > CACHE_RULES.refreshAfter)) void stamp(db, [key]);
    return value;
  } catch {
    return null; // stockage indisponible (navigation privée…) : on refera le travail
  }
}

export async function saveValue<T>(key: string, value: T): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction([STORE, META], "readwrite");
      tx.objectStore(STORE).put(value, key);
      tx.objectStore(META).put({ savedAt: Date.now() } satisfies Meta, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    /* sans conséquence : le résultat reste utilisable pendant la visite */
  }
}

function stamp(db: IDBDatabase, keys: readonly string[], at = Date.now()): Promise<void> {
  return new Promise<void>((resolve) => {
    if (!keys.length) return resolve();
    const tx = db.transaction(META, "readwrite");
    const store = tx.objectStore(META);
    for (const k of keys) store.put({ savedAt: at } satisfies Meta, k);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
    tx.onabort = () => resolve();
  });
}

/**
 * Nombre de valeurs gardées ici (transcriptions, analyses, montages, recherches), pour
 * Paramètres › Données ; null si le stockage est indisponible.
 */
export async function countValues(): Promise<number | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const req = db.transaction(STORE, "readonly").objectStore(STORE).count();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

/** Efface tout ce qui est gardé ici (Paramètres › Données) : les prochaines analyses seront refaites. */
export async function clearValues(): Promise<boolean> {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const tx = db.transaction([STORE, META], "readwrite");
      tx.objectStore(STORE).clear();
      tx.objectStore(META).clear();
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    });
  } catch {
    return false;
  }
}

export const loadTranscript = (key: string) => loadValue<Transcript>(key);
export const saveTranscript = (key: string, transcript: Transcript) => saveValue(key, transcript);

// ---------- Nettoyage ----------

export interface CacheEntry {
  key: string;
  /** Date d'enregistrement (null : valeur gardée avant l'ajout des dates). */
  savedAt: number | null;
}

/** Version du moteur inscrite dans la clé d'un montage (`montage|v15|…`), ou null si ce n'est pas un montage. */
function montageVersion(key: string): number | null {
  const m = /^montage\|v(\d+)\|/.exec(key);
  return m ? Number(m[1]) : null;
}

/** Résultat d'une recherche IA (`ai-search|v1|…`, voir lib/ai/smart-search.ts). */
const isSearch = (key: string) => key.startsWith("ai-search|");

/**
 * Ce qu'il faut retirer du cache (logique pure, testée dans tests/storage.test.ts) :
 * montages d'une autre version du moteur, valeurs trop anciennes, puis les plus anciennes
 * au-delà de `maxEntries` (montages d'abord, car ils se recalculent gratuitement ; puis les
 * recherches IA, petites et moins coûteuses à refaire qu'une transcription).
 * `stamp` : valeurs sans date (gardées avant ce nettoyage) : datées d'aujourd'hui, elles
 * expireront normalement.
 */
export function cachePlan(
  entries: readonly CacheEntry[],
  now: number,
  engine = MONTAGE_ENGINE,
  rules: { montageMaxAge: number; valueMaxAge: number; searchMaxAge?: number; maxEntries: number } = CACHE_RULES,
): { remove: string[]; stamp: string[] } {
  const remove: string[] = [];
  const stampKeys: string[] = [];
  /** rank : ordre de départ au-delà du maximum (2 : montage, 1 : recherche IA, 0 : le reste). */
  const kept: { key: string; at: number; rank: number }[] = [];
  for (const e of entries) {
    const version = montageVersion(e.key);
    const montage = version !== null;
    const search = !montage && isSearch(e.key);
    const rank = montage ? 2 : search ? 1 : 0;
    if (montage && version !== engine) {
      remove.push(e.key);
      continue;
    }
    if (e.savedAt === null) {
      stampKeys.push(e.key);
      kept.push({ key: e.key, at: now, rank });
      continue;
    }
    const maxAge = montage ? rules.montageMaxAge : search ? (rules.searchMaxAge ?? rules.valueMaxAge) : rules.valueMaxAge;
    if (now - e.savedAt > maxAge) {
      remove.push(e.key);
      continue;
    }
    kept.push({ key: e.key, at: e.savedAt, rank });
  }
  if (kept.length > rules.maxEntries) {
    // Montages en premier, puis recherches IA, puis du plus ancien au plus récent.
    const order = [...kept].sort((a, b) => b.rank - a.rank || a.at - b.at);
    const extra = new Set(order.slice(0, kept.length - rules.maxEntries).map((k) => k.key));
    for (const k of extra) remove.push(k);
    return { remove, stamp: stampKeys.filter((k) => !extra.has(k)) };
  }
  return { remove, stamp: stampKeys };
}

let pruned: Promise<number> | null = null;

/**
 * Nettoie le cache (une fois par visite). Ne lit que les clés et les dates, jamais les valeurs
 * (une transcription peut peser plusieurs Mo). Renvoie le nombre d'entrées retirées.
 */
export function pruneCache(now = Date.now()): Promise<number> {
  pruned ??= (async () => {
    try {
      const db = await openDb();
      const [keys, metas] = await new Promise<[IDBValidKey[], Map<string, number>]>((resolve, reject) => {
        const tx = db.transaction([STORE, META], "readonly");
        const k = tx.objectStore(STORE).getAllKeys();
        const metaMap = new Map<string, number>();
        const cursor = tx.objectStore(META).openCursor();
        cursor.onsuccess = () => {
          const c = cursor.result;
          if (!c) return;
          const savedAt = (c.value as Meta | undefined)?.savedAt;
          if (typeof savedAt === "number") metaMap.set(String(c.key), savedAt);
          c.continue();
        };
        tx.oncomplete = () => resolve([k.result, metaMap]);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
      const entries = keys.map((k) => ({ key: String(k), savedAt: metas.get(String(k)) ?? null }));
      // Dates restées sans valeur (valeur retirée autrement) : retirées aussi.
      const known = new Set(keys.map(String));
      const orphans = [...metas.keys()].filter((k) => !known.has(k));
      const plan = cachePlan(entries, now);
      if (plan.remove.length || orphans.length) {
        await new Promise<void>((resolve) => {
          const tx = db.transaction([STORE, META], "readwrite");
          for (const k of plan.remove) {
            tx.objectStore(STORE).delete(k);
            tx.objectStore(META).delete(k);
          }
          for (const k of orphans) tx.objectStore(META).delete(k);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
          tx.onabort = () => resolve();
        });
      }
      await stamp(db, plan.stamp, now);
      return plan.remove.length;
    } catch {
      return 0; // stockage indisponible : rien à nettoyer
    }
  })();
  return pruned;
}
