/**
 * Accès aux vidéos de l'ordinateur pour reprendre un montage sans les réimporter.
 *
 * La vidéo n'est jamais copiée : on garde seulement un « accès au fichier » (File System
 * Access API, Chrome et Edge) dans ce navigateur. Au retour, le navigateur peut redemander
 * l'autorisation de lire le fichier ; s'il a été déplacé ou supprimé, on le dit et on propose
 * de le sélectionner à nouveau. Les autres navigateurs n'ont pas cet accès : on y redemande
 * le fichier (même résultat, un clic de plus).
 */

type Handle = FileSystemFileHandle;

const DB_NAME = "clips-studio-files";
const STORE = "handles";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Clé d'une vidéo : nom et taille (comme l'historique des projets). */
export const handleKey = (file: { name: string; size: number }) => `${file.name}|${file.size}`;

async function put(key: string, handle: Handle): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(handle, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getHandle(file: { name: string; size: number }): Promise<Handle | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const req = db.transaction(STORE, "readonly").objectStore(STORE).get(handleKey(file));
      req.onsuccess = () => resolve((req.result as Handle | undefined) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

/** Retient l'accès à un fichier importé (sans rien copier). */
export function rememberHandle(file: File, handle: Handle) {
  put(handleKey(file), handle).catch((e) => console.error("Accès au fichier non enregistré", e));
}

export type ReopenResult =
  | { file: File }
  | { error: "permission" | "missing" | "changed" | "unsupported"; message: string };

/**
 * Rouvre un fichier retenu. Doit être appelé juste après un clic (le navigateur peut demander
 * l'autorisation de le relire).
 */
export async function reopenFile(handle: Handle, expected: { name: string; size: number }): Promise<ReopenResult> {
  try {
    const h = handle as Handle & {
      queryPermission?: (d: { mode: "read" }) => Promise<PermissionState>;
      requestPermission?: (d: { mode: "read" }) => Promise<PermissionState>;
    };
    let permission = (await h.queryPermission?.({ mode: "read" })) ?? "granted";
    if (permission === "prompt") permission = (await h.requestPermission?.({ mode: "read" })) ?? "denied";
    if (permission !== "granted") {
      return {
        error: "permission",
        message: `L'accès à « ${expected.name} » n'a pas été autorisé. Autorisez-le, ou sélectionnez la vidéo à nouveau.`,
      };
    }
    const file = await handle.getFile();
    if (file.size !== expected.size) {
      return {
        error: "changed",
        message: `« ${expected.name} » a été modifiée depuis : sélectionnez la vidéo d'origine pour retrouver le montage.`,
      };
    }
    return { file };
  } catch (e) {
    const name = (e as { name?: string })?.name;
    if (name === "NotFoundError" || name === "NotReadableError") {
      return {
        error: "missing",
        message: `« ${expected.name} » est introuvable à son emplacement d'origine (déplacée, renommée ou supprimée). Sélectionnez-la à nouveau.`,
      };
    }
    console.error(e);
    return { error: "unsupported", message: `Impossible de rouvrir « ${expected.name} » : sélectionnez-la à nouveau.` };
  }
}

// ---------- Sélection de fichiers avec accès retenu (Chrome, Edge) ----------

type PickerWindow = Window & {
  showOpenFilePicker?: (options: unknown) => Promise<Handle[]>;
  showDirectoryPicker?: (options?: unknown) => Promise<FileSystemDirectoryHandle>;
};

const VIDEO_TYPES = [
  { description: "Vidéos", accept: { "video/*": [".mp4", ".mov", ".m4v", ".webm", ".mkv"] } },
];

export const canPickFiles = () => typeof window !== "undefined" && "showOpenFilePicker" in window;
export const canPickDirectory = () => typeof window !== "undefined" && "showDirectoryPicker" in window;

const cancelled = (e: unknown) => (e as { name?: string })?.name === "AbortError";

/** Sélecteur de vidéos du système ; null si l'utilisateur annule. */
export async function pickVideoFiles(multiple: boolean): Promise<File[] | null> {
  try {
    const handles = await (window as PickerWindow).showOpenFilePicker!({ multiple, types: VIDEO_TYPES, id: "videos" });
    const files: File[] = [];
    for (const h of handles) {
      const f = await h.getFile();
      rememberHandle(f, h);
      files.push(f);
    }
    return files;
  } catch (e) {
    if (cancelled(e)) return null;
    throw e;
  }
}

const VIDEO_EXT = /\.(mp4|mov|m4v|webm|mkv)$/i;

/** Dossier entier (sous-dossiers compris, 3 niveaux) ; null si l'utilisateur annule. */
export async function pickVideoFolder(): Promise<File[] | null> {
  try {
    const dir = await (window as PickerWindow).showDirectoryPicker!({ id: "videos", mode: "read" });
    const files: File[] = [];
    const walk = async (d: FileSystemDirectoryHandle, depth: number) => {
      for await (const entry of (d as FileSystemDirectoryHandle & { values(): AsyncIterable<FileSystemHandle> }).values()) {
        if (entry.kind === "file" && VIDEO_EXT.test(entry.name)) {
          const h = entry as Handle;
          const f = await h.getFile();
          rememberHandle(f, h);
          files.push(f);
        } else if (entry.kind === "directory" && depth < 3) {
          await walk(entry as FileSystemDirectoryHandle, depth + 1);
        }
      }
    };
    await walk(dir, 0);
    return files;
  } catch (e) {
    if (cancelled(e)) return null;
    throw e;
  }
}

/**
 * Glisser-déposer : récupère l'accès aux fichiers déposés. À appeler PENDANT l'événement
 * « drop » (avant toute attente), sinon le navigateur ne le fournit plus.
 */
export function handlesFromDrop(items: DataTransferItemList | null): Promise<Handle[]> {
  const pending = Array.from(items ?? [])
    .filter((i) => i.kind === "file")
    .map((i) => (i as DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> }).getAsFileSystemHandle?.());
  return Promise.all(pending.map((p) => (p ?? Promise.resolve(null)).catch(() => null))).then((list) =>
    list.filter((h): h is Handle => h?.kind === "file"),
  );
}

/** Retient l'accès aux fichiers déposés (le fichier lu sert à connaître sa taille). */
export async function rememberDroppedHandles(pending: Promise<Handle[]>): Promise<void> {
  try {
    for (const h of await pending) rememberHandle(await h.getFile(), h);
  } catch (e) {
    console.error("Accès aux fichiers déposés non retenu", e);
  }
}
