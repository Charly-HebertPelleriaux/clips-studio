/**
 * Transcriptions et meilleurs moments gardés dans ce navigateur (IndexedDB), pour ne pas
 * refaire le même travail : économise les quotas et rend les résultats immédiats au retour.
 * Une vidéo est reconnue par son nom, sa taille et sa durée (elle n'est jamais stockée).
 */
import type { Transcript } from "../ai/transcript";

const DB_NAME = "clips-studio";
const STORE = "transcripts";

export function transcriptKey(file: { name: string; size: number }, duration: number): string {
  return `${file.name}|${file.size}|${Math.round(duration)}`;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Lit une valeur enregistrée (transcription, meilleurs moments…) ; null si absente ou illisible. */
export async function loadValue<T>(key: string): Promise<T | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const req = db.transaction(STORE, "readonly").objectStore(STORE).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null; // stockage indisponible (navigation privée…) : on refera le travail
  }
}

export async function saveValue<T>(key: string, value: T): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    /* sans conséquence : le résultat reste utilisable pendant la visite */
  }
}

export const loadTranscript = (key: string) => loadValue<Transcript>(key);
export const saveTranscript = (key: string, transcript: Transcript) => saveValue(key, transcript);
