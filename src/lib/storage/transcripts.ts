/**
 * Transcriptions gardées dans ce navigateur (IndexedDB), pour ne pas retranscrire
 * la même vidéo : économise le quota et rend les sous-titres immédiats au retour.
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

export async function loadTranscript(key: string): Promise<Transcript | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const req = db.transaction(STORE, "readonly").objectStore(STORE).get(key);
      req.onsuccess = () => resolve((req.result as Transcript | undefined) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null; // stockage indisponible (navigation privée…) : on retranscrira
  }
}

export async function saveTranscript(key: string, transcript: Transcript): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(transcript, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    /* sans conséquence : la transcription reste utilisable pendant la visite */
  }
}
